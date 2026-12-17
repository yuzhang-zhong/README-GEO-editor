// Where the README comes from and where applied edits go.
import { base64ToUtf8, utf8ToBase64 } from './core/text.js';

export const WORK_BRANCH = 'readme-geo';
export const SUGGESTION_BRANCH = 'readme-geo-suggestions';
export const WORKFLOW = 'readme-geo-suggest.yml';

const ABSOLUTE = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

/** A path relative to the README's folder, resolved like GitHub does ("./a.png", "../docs/b.md", "/c.svg"). */
export function repoPath(url, file) {
  const dir = file.includes('/') ? file.replace(/[^/]*$/, '') : '';
  const u = new URL(url, `https://x/${dir}`);
  return decodeURIComponent(u.pathname.slice(1)) + u.search + u.hash;
}

const splice = (text, { start, end, expected, replacement }) => {
  if (text.slice(start, end) !== expected) {
    throw new Error('The README changed since you selected this text. Select it again.');
  }
  return text.slice(0, start) + replacement + text.slice(end);
};

/** The demo: two files bundled with the page, edits kept in memory. */
export class DemoSource {
  kind = 'demo';
  title = 'Demo';
  file = 'README.md';
  originalLabel = 'original';
  revisedLabel = 'GEO rewrite';
  history = [];
  // Kept for this tab, so a reload does not lose what you changed.
  static KEY = 'rge.demo';
  async load() {
    if (this.current == null) {
      const [o, r] = await Promise.all(['demo/original.md', 'demo/revised.md'].map((p) => fetch(p).then((x) => x.text())));
      this.original = o; this.current = r;
      try {
        const saved = JSON.parse(sessionStorage.getItem(DemoSource.KEY) || 'null');
        if (saved && saved.original === o) { this.current = saved.current; this.history = saved.history || []; }
      } catch { /* Start fresh. */ }
    }
    return this.state();
  }
  save() {
    try { sessionStorage.setItem(DemoSource.KEY, JSON.stringify({ original: this.original, current: this.current, history: this.history.slice(-50) })); } catch { /* Storage full or off. */ }
  }
  state() { return { original: this.original, current: this.current, canUndo: this.history.length > 0 }; }
  async apply(edit) {
    const after = splice(this.current, edit);
    this.history.push(this.current);
    this.current = after;
    this.save();
    return this.state();
  }
  async undo() { this.current = this.history.pop(); this.save(); return this.state(); }
  resolve(url) { return ABSOLUTE.test(url) ? url : `demo/${repoPath(url, '')}`; }
}

/** A README on this computer, served by `npx readme-geo-editor README.md`. */
export class LocalSource {
  kind = 'local';
  revisedLabel = 'on disk';
  constructor(base = '') { this.base = base; }
  async call(path, body) {
    const r = await fetch(this.base + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `Request failed (${r.status}).`);
    this.title = data.name; this.file = data.name;
    this.originalLabel = data.originalLabel === 'HEAD' ? 'last commit' : data.originalLabel;
    return data;
  }
  load() { return this.call('/api/file'); }
  apply(edit) { return this.call('/api/apply', edit); }
  undo() { return this.call('/api/undo', {}); }
  resolve(url) { return ABSOLUTE.test(url) ? url : `${this.base}/api/asset?path=${encodeURIComponent(repoPath(url, ''))}`; }
}

/**
 * A README in a GitHub repository. The original is the default branch;
 * every apply is a commit on the `readme-geo` branch, ready for a pull request.
 */
export class GitHubSource {
  kind = 'github';
  constructor(repo, token) {
    this.repo = repo; this.token = token; this.title = repo;
    this.revisedLabel = WORK_BRANCH;
    this.historyKey = `rge.history.${repo}`;
  }

  async gh(path, { method = 'GET', body, ok = [200, 201] } = {}) {
    const r = await fetch(`https://api.github.com/repos/${this.repo}${path}`, {
      method, cache: 'no-store',
      headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = r.status === 204 ? null : await r.json().catch(() => null);
    if (!ok.includes(r.status)) {
      const err = new Error(ghMessage(r.status, data, this.repo));
      err.status = r.status;
      throw err;
    }
    return { status: r.status, data };
  }

  async load() {
    if (!this.defaultBranch) {
      const { data } = await this.gh('');
      this.defaultBranch = data.default_branch;
      this.private = data.private;
      this.originalLabel = this.defaultBranch;
    }
    const { data: readme } = await this.gh(`/readme?ref=${encodeURIComponent(this.defaultBranch)}`);
    this.path = readme.path; this.file = readme.path;
    this.original = base64ToUtf8(readme.content);
    const work = await this.gh(`/contents/${encodePath(this.path)}?ref=${WORK_BRANCH}`, { ok: [200, 404] });
    this.branchExists = work.status === 200 || (await this.gh(`/git/ref/heads/${WORK_BRANCH}`, { ok: [200, 404] })).status === 200;
    if (work.status === 200) { this.current = base64ToUtf8(work.data.content); this.sha = work.data.sha; }
    else { this.current = this.original; this.sha = readme.sha; }
    return this.state();
  }

  state() { return { original: this.original, current: this.current, canUndo: this.history().length > 0 }; }

  /** Images and links in the README, as they resolve on github.com. */
  resolve(url, side, link) {
    if (ABSOLUTE.test(url)) return url;
    const ref = side === 'revised' && this.branchExists ? WORK_BRANCH : this.defaultBranch;
    const path = repoPath(url, this.path);
    return link ? `https://github.com/${this.repo}/blob/${ref}/${path}` : `https://raw.githubusercontent.com/${this.repo}/${ref}/${path}`;
  }

  /** Images in a private repository need the token, so fetch them through the API. */
  async privateImage(src) {
    const prefix = `https://raw.githubusercontent.com/${this.repo}/`;
    if (!this.private || !src.startsWith(prefix)) return null;
    this.images ??= new Map();
    if (!this.images.has(src)) {
      const [ref, ...rest] = src.slice(prefix.length).split('/');
      this.images.set(src, fetch(`https://api.github.com/repos/${this.repo}/contents/${rest.join('/')}?ref=${ref}`, {
        headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/vnd.github.raw+json' },
      }).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? URL.createObjectURL(b) : null)).catch(() => null));
    }
    return this.images.get(src);
  }

  history() { try { return JSON.parse(localStorage.getItem(this.historyKey)) || []; } catch { return []; } }
  saveHistory(h) { localStorage.setItem(this.historyKey, JSON.stringify(h.slice(-30))); }

  get prUrl() { return `https://github.com/${this.repo}/compare/${encodeURIComponent(this.defaultBranch)}...${WORK_BRANCH}?expand=1`; }

  async ensureBranch() {
    if (this.branchExists) return;
    const { data } = await this.gh(`/git/ref/heads/${encodeURIComponent(this.defaultBranch)}`);
    await this.gh('/git/refs', { method: 'POST', body: { ref: `refs/heads/${WORK_BRANCH}`, sha: data.object.sha }, ok: [201, 422] });
    this.branchExists = true;
  }

  async commit(text, message) {
    await this.ensureBranch();
    const { data } = await this.gh(`/contents/${encodePath(this.path)}`, {
      method: 'PUT', body: { message, content: utf8ToBase64(text), sha: this.sha, branch: WORK_BRANCH },
    }).catch((e) => {
      if (e.status === 409) throw new Error('The README on GitHub changed since it was loaded. Reload the page and try again.');
      throw e;
    });
    this.sha = data.content.sha;
    this.current = text;
    return data.commit.sha;
  }

  async apply(edit) {
    const before = this.current;
    const after = splice(before, edit);
    const note = (edit.note || '').trim().split('\n')[0].slice(0, 60);
    await this.commit(after, `README: ${note || 'GEO edit'}`);
    const h = this.history(); h.push({ before, after }); this.saveHistory(h);
    return this.state();
  }

  async undo() {
    const h = this.history();
    const last = h.pop();
    if (!last) return this.state();
    if (last.after !== this.current) { this.saveHistory([]); throw new Error('The README changed on GitHub after your last apply, so undo is off.'); }
    await this.commit(last.before, 'README: undo last GEO edit');
    this.saveHistory(h);
    return this.state();
  }

  // ---- Suggestions through GitHub Actions ----

  async requestSuggestion(backend, request, { signal, timeoutMs = 8 * 60_000 } = {}) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // A workflow input holds at most 65,535 characters. Past that, send the README without the original.
    if (JSON.stringify(request).length > 60000 && request.original) request = { ...request, original: undefined };
    try {
      await this.gh(`/actions/workflows/${WORKFLOW}/dispatches`, {
        method: 'POST', ok: [204],
        body: { ref: this.defaultBranch, inputs: { request_id: id, backend, payload: JSON.stringify(request) } },
      });
    } catch (e) {
      if (e.status === 404) throw Object.assign(new Error(`This repository has no ${WORKFLOW} workflow yet.`), { setup: true, settings: true });
      if (e.status === 403) throw Object.assign(new Error(`The token cannot start workflows on ${this.repo}. Give it Actions: read and write, or use a CLI on this computer.`), { setup: true, settings: true });
      throw e;
    }
    const started = Date.now();
    for (let tick = 0; ; tick++) {
      await sleep(tick < 5 ? 3000 : 5000, signal);
      const res = await this.gh(`/contents/${id}.json?ref=${SUGGESTION_BRANCH}`, { ok: [200, 404] });
      if (res.status === 200) {
        const result = JSON.parse(base64ToUtf8(res.data.content));
        this.gh(`/contents/${id}.json`, { method: 'DELETE', body: { message: `Read suggestion ${id}`, sha: res.data.sha, branch: SUGGESTION_BRANCH }, ok: [200, 404, 409, 422] }).catch(() => {});
        if (result.error) throw new Error(result.error);
        return result;
      }
      if (tick % 3 === 2) {
        const { data } = await this.gh(`/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=10`);
        const run = data.workflow_runs.find((x) => (x.display_title || '').includes(id));
        if (run && run.status === 'completed' && run.conclusion !== 'success') {
          throw Object.assign(new Error(`The workflow run ended with “${run.conclusion}”.`), { url: run.html_url });
        }
      }
      if (Date.now() - started > timeoutMs) throw new Error('No answer from GitHub Actions after 8 minutes.');
    }
  }
}

function encodePath(p) { return p.split('/').map(encodeURIComponent).join('/'); }

function ghMessage(status, data, repo) {
  if (status === 401) return 'GitHub did not accept the token.';
  if (status === 403) return `The token cannot do this on ${repo}. ${data?.message || ''}`.trim();
  if (status === 404) return `Not found on ${repo}. Check the name and that the token can see it.`;
  return data?.message || `GitHub answered ${status}.`;
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Cancelled', 'AbortError')); }, { once: true });
  });
}
