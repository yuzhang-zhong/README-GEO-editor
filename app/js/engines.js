// Who writes the suggestion. Every engine has the same shape:
//   { id, label, where, ask(request, { signal }) -> { suggestion, why } }
import { sleep } from './sources.js';
import { differences } from './core/diff.js';

const BACKENDS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'copilot', label: 'Copilot' },
];
export const BRIDGE = 'http://127.0.0.1:4317';
export const BRIDGE_COMMAND = 'npx github:yuzhang-zhong/README-GEO-editor bridge';

/** Where the bridge is: the page's own server when it served the editor, else the saved or default address. */
export function bridgeAddress(served) {
  if (served !== undefined) return served;
  return localStorage.getItem('rge.bridge') || BRIDGE;
}

/** A model name picked in Settings for one engine, sent with each request. */
export const modelFor = (id) => localStorage.getItem(`rge.model.${id}`) || '';

async function bridgeHealth(base) {
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/**
 * Every engine this page can use right now, plus what the bridge on this computer reported,
 * so Settings can show what is installed, what is missing and how to start it.
 */
export async function discoverEngines(source, served) {
  const engines = [];
  const base = bridgeAddress(served);
  const health = await bridgeHealth(base);
  const bridge = { base, served: served !== undefined, connected: !!health, backends: health?.backends || [] };
  for (const b of bridge.backends) {
    if (!b.available) continue;
    engines.push({
      id: `bridge:${b.id}`, label: b.label, where: 'this computer', backend: b,
      async ask(request, { signal }) {
        const model = modelFor(`bridge:${b.id}`);
        let r;
        try {
          r = await fetch(`${base}/api/suggest`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, backend: b.id, ...(model && { model }) }) });
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          throw Object.assign(new Error(`Cannot reach the bridge at ${base}. Is it still running?`), { settings: true });
        }
        const data = await r.json();
        if (!r.ok) throw Object.assign(new Error(data.error || `The bridge answered ${r.status}.`), { settings: true });
        return data;
      },
    });
  }
  if (source.kind === 'github') {
    for (const b of BACKENDS) {
      engines.push({
        id: `actions:${b.id}`, label: b.label, where: 'GitHub Actions',
        ask: (request, { signal }) => source.requestSuggestion(b.id, request, { signal }),
      });
    }
  }
  engines.push({ id: 'demo', label: 'Demo', where: 'no AI', ask: demoAsk });
  return { engines, bridge };
}

// The demo engine only removes common filler, so the page works with nothing installed.
const FILLER = [
  [/\bIn today's [^,]+,\s*/gi, ''],
  [/\bseamlessly(\s+|$)/gi, ''],
  [/\b(robust|cutting-edge|powerful|innovative|state-of-the-art|comprehensive|blazing-fast)(\s+|$)/gi, ''],
  [/\bleverag(e|es|ing)\b/gi, (m) => m.replace(/leverag/i, 'us')],
  [/\bunlock(s|ing)? the (full )?(power|potential) of\b/gi, 'use'],
  [/\s+—\s+/g, ', '],
  [/,? and (much|so much) more\b/gi, ''],
];
function tidy(text) {
  let out = text;
  for (const [re, to] of FILLER) out = out.replace(re, to);
  out = out.replace(/ {2,}/g, ' ').trim();
  // Keep a sentence start capitalised, but leave a mid-sentence selection in lower case.
  return /^\s*[A-Z]/.test(text) ? out.replace(/^[a-z]/, (c) => c.toUpperCase()) : out;
}

async function demoAsk(request, { signal }) {
  await sleep(900, signal);
  if (request.mode === 'chat') return demoChat(request);
  const { selection, removed, original, paragraph = '' } = request;
  // Asked to go back to the author's wording for a whole block: the demo can do that much.
  if (typeof original === 'string' && RESTORE.test(request.note || '') && selection.trim() === paragraph.trim()) {
    return { suggestion: original, why: 'The author\'s original wording.' };
  }
  if (removed) return { suggestion: [selection, removed].filter(Boolean).join(' '), why: 'Put the dropped text back as it was. The demo does not use AI.' };
  const out = tidy(selection);
  return { suggestion: out, why: out === selection ? 'The demo found no filler here. Pick Claude Code, Codex or Copilot for a real rewrite.' : 'Removed filler words. The demo does not use AI.' };
}

const RESTORE = /\b(restore|revert|original|left|put back|bring back|go back)\b|复原|恢复|还原|原版|原来|左边/i;
const STOP = new Set(['the', 'and', 'restore', 'revert', 'original', 'left', 'side', 'back', 'put', 'bring', 'please', 'section', 'version', 'from', 'this', 'that', 'part']);

/** The demo compares the two versions too: asked to restore, it offers the original wording back. */
function demoRestore({ document, original, message }) {
  let diffs = differences(original, document);
  const words = (message.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).filter((w) => !STOP.has(w));
  const named = diffs.filter((d) => words.some((w) => `${d.before}\n${d.after}`.toLowerCase().includes(w)));
  if (named.length) diffs = named;
  const once = (s) => s && document.indexOf(s) >= 0 && document.indexOf(s) === document.lastIndexOf(s);
  const edits = [];
  for (const d of diffs) {
    if (d.after && once(d.after)) edits.push({ find: d.after, replace: d.before });
    else if (!d.after && once(d.prev)) edits.push({ find: d.prev, replace: `${d.prev}\n\n${d.before}` });
  }
  const n = edits.length;
  const reply = n
    ? `Compared with the original, ${n} passage${n > 1 ? 's' : ''} ${n > 1 ? 'differ' : 'differs'}${named.length ? ' where you pointed' : ''}. Each edit below puts the author's wording back.`
    : 'The two versions match there, so there is nothing to restore.';
  return { reply, edits: edits.slice(0, 12) };
}

// In chat the demo offers the same filler cleanup, one edit per paragraph.
function demoChat({ document, original, message = '' }) {
  if (original && original !== document && RESTORE.test(message)) return demoRestore({ document, original, message });
  const edits = document.split(/\n{2,}/).filter((p) => !/^\s*(#|```|\||<|!\[|\[!)/.test(p))
    .map((p) => ({ find: p, replace: tidy(p) })).filter((e) => e.replace !== e.find.trim()).slice(0, 8);
  const reply = edits.length
    ? `The demo can only remove filler words, and found some in ${edits.length} place${edits.length > 1 ? 's' : ''}. Pick Claude Code, Codex or Copilot in Settings for real answers.`
    : 'The demo can only remove filler words and found none. Pick Claude Code, Codex or Copilot in Settings for real answers.';
  return { reply, edits };
}
