import { alignDocs, changeCount, diffWords } from './core/diff.js';
import { contextFor, trimRange } from './core/text.js';
import { classify, domRange, renderRows, rowAt, selectionRange } from './view.js';
import { DemoSource, GitHubSource, LocalSource } from './sources.js';
import { discoverEngines } from './engines.js';

const $ = (id) => document.getElementById(id);
const els = {
  bar: document.querySelector('.bar'), doc: $('doc'), rows: $('rows'), start: $('start'),
  docName: $('docName'), next: $('nextChange'), views: $('views'), engine: $('engine'),
  undo: $('undo'), pr: $('pr'), commentBtn: $('commentBtn'), status: $('status'),
  leftLabel: $('leftLabel'), rightLabel: $('rightLabel'),
};
const NARROW = window.matchMedia('(max-width: 900px)');
const state = { source: null, doc: null, rows: [], mode: 'split', engines: [], note: null };

// ---- Start ----------------------------------------------------------------

async function boot() {
  const local = await fetch('api/health', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // Served by `readme-geo-editor` itself: use that process as the bridge.
  state.bridge = local ? '' : undefined;
  if (local?.file) return open(new LocalSource(''));
  route();
}

function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === 'demo') return open(new DemoSource());
  const gh = /^gh\/([\w.-]+\/[\w.-]+)$/.exec(hash);
  const token = localStorage.getItem('rge.token');
  if (gh && token) return open(new GitHubSource(gh[1], token));
  showStart(gh?.[1]);
}

function showStart(repo = '') {
  els.bar.hidden = true; els.doc.hidden = true; els.start.hidden = false;
  $('repo').value = repo || localStorage.getItem('rge.repo') || '';
  $('token').value = localStorage.getItem('rge.token') || '';
}

$('openForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const repo = $('repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  const token = $('token').value.trim();
  localStorage.setItem('rge.token', token);
  localStorage.setItem('rge.repo', repo);
  $('openError').hidden = true;
  if (location.hash !== `#gh/${repo}`) location.hash = `gh/${repo}`; else route();
});
window.addEventListener('hashchange', () => { if (state.source?.kind !== 'local') route(); });

async function open(source) {
  try {
    const doc = await source.load();
    state.source = source; state.doc = doc;
  } catch (e) {
    showStart(source.repo);
    $('openError').textContent = e.message; $('openError').hidden = false;
    return;
  }
  els.start.hidden = true; els.bar.hidden = false; els.doc.hidden = false;
  const s = state.source;
  els.docName.innerHTML = '';
  els.docName.append(s.title, Object.assign(document.createElement('span'), { textContent: s.kind === 'demo' || s.title === s.file ? '' : ` / ${s.file}` }));
  els.docName.href = s.kind === 'github' ? `https://github.com/${s.repo}/blob/${s.revisedLabel}/${s.file}` : '#';
  document.title = `${s.title} · README GEO editor`;
  setMode(localStorage.getItem('rge.mode') || 'split', false);
  render();
  state.engines = await discoverEngines(s, state.bridge);
  fillEngines();
}

// ---- Rendering ------------------------------------------------------------

function setMode(mode, save = true) {
  if (NARROW.matches && mode === 'split') mode = 'inline';
  state.mode = mode;
  if (save) localStorage.setItem('rge.mode', mode);
  for (const b of els.views.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === mode));
  els.doc.className = `doc ${mode}`;
  if (state.doc) render();
}
els.views.addEventListener('click', (e) => { const v = e.target.closest('button')?.dataset.view; if (v) setMode(v); });
NARROW.addEventListener('change', () => setMode(localStorage.getItem('rge.mode') || 'split', false));

function render() {
  const { original, current, canUndo } = state.doc;
  const s = state.source;
  state.rows = alignDocs(original, current);
  renderRows(els.rows, state.rows, state.mode, classify(original), classify(current));
  const n = changeCount(state.rows);
  els.next.textContent = n ? `${n} change${n > 1 ? 's' : ''}` : 'No changes yet';
  els.next.disabled = !n;
  els.leftLabel.innerHTML = `Original <b>${esc(s.originalLabel)}</b>`;
  els.rightLabel.innerHTML = state.mode === 'inline' ? `Changes against <b>${esc(s.originalLabel)}</b>` : `Revised <b>${esc(s.revisedLabel)}</b>`;
  els.undo.hidden = !canUndo;
  els.pr.hidden = !(s.kind === 'github' && s.branchExists && original !== current);
  if (s.prUrl) els.pr.href = s.prUrl;
  if (state.note) placeNote();
}

function fillEngines() {
  const saved = localStorage.getItem('rge.engine');
  els.engine.replaceChildren();
  const groups = new Map();
  for (const e of state.engines) {
    if (!groups.has(e.where)) {
      const g = document.createElement('optgroup');
      g.label = e.where === 'no AI' ? 'Demo' : `On ${e.where}`;
      groups.set(e.where, g); els.engine.append(g);
    }
    groups.get(e.where).append(new Option(e.where === 'no AI' ? 'Demo (no AI)' : e.label, e.id));
  }
  const pick = state.engines.find((e) => e.id === saved) || state.engines.find((e) => e.id !== 'demo') || state.engines[0];
  els.engine.value = pick.id;
}
els.engine.addEventListener('change', () => localStorage.setItem('rge.engine', els.engine.value));
const engine = () => state.engines.find((e) => e.id === els.engine.value);
const engineName = (e) => (e.where === 'no AI' ? 'Demo, no AI' : `${e.label} on ${e.where}`);

// ---- Selecting text -------------------------------------------------------

let selTimer;
document.addEventListener('selectionchange', () => { clearTimeout(selTimer); selTimer = setTimeout(updateCommentButton, 120); });

function updateCommentButton() {
  const busy = state.note && state.note.stage !== 'ask';
  const sel = !els.doc.hidden && !busy && selectionRange(els.rows);
  if (!sel) { els.commentBtn.hidden = true; return; }
  state.pendingSel = sel;
  els.commentBtn.hidden = false;
  const top = window.scrollY + sel.rect.bottom + 8;
  const left = Math.min(window.scrollX + sel.rect.right - 40, window.scrollX + document.documentElement.clientWidth - 110);
  els.commentBtn.style.top = `${top}px`;
  els.commentBtn.style.left = `${Math.max(12, left)}px`;
}

els.commentBtn.addEventListener('mousedown', (e) => e.preventDefault());
els.commentBtn.addEventListener('click', () => {
  const sel = state.pendingSel;
  els.commentBtn.hidden = true;
  if (sel) openNote(sel.start, sel.end);
});

// ---- The comment: ask, wait, review, apply --------------------------------

function openNote(start, end) {
  closeNote();
  const text = state.doc.current;
  [start, end] = trimRange(text, start, end);
  if (end <= start) return;
  const el = $('noteTpl').content.firstElementChild.cloneNode(true);
  const note = { start, end, expected: text.slice(start, end), el, stage: 'ask' };
  state.note = note;
  const q = (c) => el.querySelector(c);
  q('.quote').textContent = clip(note.expected, 220);
  el.querySelectorAll('.who').forEach((w) => { w.textContent = engineName(engine()); });
  el.querySelectorAll('.cancel').forEach((b) => b.addEventListener('click', closeNote));
  q('.ask-go').addEventListener('click', () => ask());
  q('.again').addEventListener('click', () => ask());
  q('.apply').addEventListener('click', () => apply());
  for (const ta of el.querySelectorAll('textarea')) {
    ta.addEventListener('input', () => grow(ta));
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ta.classList.contains('ask') ? ask() : apply(); }
      if (e.key === 'Escape') closeNote();
    });
  }
  q('.suggestion').addEventListener('input', () => showPreview());
  placeNote();
  highlight();
  window.getSelection().removeAllRanges();
  q('.ask').focus();
}

function placeNote() {
  const note = state.note;
  const row = rowAt(els.rows, note.end - 1) || els.rows.lastElementChild;
  const holder = document.createElement('div');
  holder.className = 'row note-row';
  if (state.mode === 'split') holder.append(Object.assign(document.createElement('div'), { className: 'cell left' }));
  const cell = Object.assign(document.createElement('div'), { className: 'cell right' });
  cell.append(note.el);
  holder.append(cell);
  // Skip past a following blank line so the note sits under the paragraph.
  row.after(holder);
  note.holder?.remove();
  note.holder = holder;
  highlight();
}

function highlight() {
  if (!window.CSS?.highlights || !state.note) return;
  const r = domRange(els.rows, state.note.start, state.note.end);
  if (r) CSS.highlights.set('pending', new Highlight(r)); else CSS.highlights.delete('pending');
}

function closeNote() {
  const note = state.note;
  if (!note) return;
  note.controller?.abort();
  note.holder?.remove();
  state.note = null;
  if (window.CSS?.highlights) CSS.highlights.delete('pending');
}

function stage(name) {
  const { el } = state.note;
  state.note.stage = name;
  el.querySelector('.ask-part').hidden = name !== 'ask';
  el.querySelector('.wait-part').hidden = name !== 'wait';
  el.querySelector('.result-part').hidden = name !== 'result';
  // Once there is a suggestion, the diff above it already shows the selected text.
  el.querySelector('.quote').hidden = name === 'result';
  el.querySelector('.error').hidden = true;
}

async function ask() {
  const note = state.note;
  if (!note) return;
  const e = engine();
  const q = (c) => note.el.querySelector(c);
  const askText = q('.ask').value.trim();
  note.ask = askText;
  q('.asked').textContent = askText || 'Tighten this and remove AI-sounding phrasing.';
  q('.waiting').textContent = `Waiting for ${e.label}${e.where === 'GitHub Actions' ? ' on GitHub Actions, usually under a minute' : ''}…`;
  note.el.querySelectorAll('.who').forEach((w) => { w.textContent = engineName(e); });
  stage('wait');
  note.controller = new AbortController();
  const request = { selection: note.expected, note: askText, ...contextFor(state.doc.current, note.start, note.end) };
  try {
    const result = await e.ask(request, { signal: note.controller.signal });
    if (state.note !== note) return;
    stage('result');
    q('.asked-again').textContent = askText ? `You asked: ${askText}` : '';
    q('.asked-again').hidden = !askText;
    const ta = q('.suggestion');
    ta.value = result.suggestion;
    q('.why').textContent = result.why || '';
    q('.why').hidden = !result.why;
    showPreview();
    requestAnimationFrame(() => { grow(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
  } catch (err) {
    if (err.name === 'AbortError' || state.note !== note) return;
    stage('ask');
    showError(err);
  }
}

function showPreview() {
  const note = state.note;
  const value = note.el.querySelector('.suggestion').value;
  const p = note.el.querySelector('.preview');
  p.replaceChildren();
  for (const seg of diffWords(note.expected, value).inline) {
    const tag = seg.mark === 'del' ? 'del' : seg.mark === 'ins' ? 'ins' : 'span';
    p.append(Object.assign(document.createElement(tag), { textContent: seg.text }));
  }
  note.el.querySelector('.apply').disabled = value === note.expected;
}

async function apply() {
  const note = state.note;
  if (!note || note.stage !== 'result') return;
  const replacement = note.el.querySelector('.suggestion').value;
  const btn = note.el.querySelector('.apply');
  btn.disabled = true; btn.textContent = 'Applying…';
  try {
    state.doc = await state.source.apply({ start: note.start, end: note.end, expected: note.expected, replacement, note: note.ask });
    const at = note.start;
    closeNote();
    render();
    flash(at);
    toast(state.source.kind === 'github' ? `Committed to ${state.source.revisedLabel}.` : 'Applied.', true);
  } catch (err) {
    btn.disabled = false; btn.textContent = 'Apply';
    showError(err);
  }
}

function showError(err) {
  const box = state.note.el.querySelector('.error');
  box.replaceChildren(err.message);
  if (err.setup) {
    box.append(' ', Object.assign(document.createElement('a'), { href: 'https://github.com/yuzhang-zhong/README-GEO-editor#run-suggestions-on-github-actions', target: '_blank', textContent: 'Add it in two minutes' }), '.');
  }
  if (err.url) box.append(' ', Object.assign(document.createElement('a'), { href: err.url, target: '_blank', textContent: 'See the run' }), '.');
  box.hidden = false;
}

// ---- Undo, navigation, small things ---------------------------------------

els.undo.addEventListener('click', async () => {
  try { state.doc = await state.source.undo(); closeNote(); render(); toast('Undone.'); }
  catch (e) { toast(e.message); }
});

els.next.addEventListener('click', nextChange);
function nextChange() {
  const changed = [...els.rows.querySelectorAll('.row.changed, .row.added, .row.removed')]
    .filter((r) => !r.previousElementSibling?.matches('.row.changed, .row.added, .row.removed'));
  if (!changed.length) return;
  const y = 120;
  const next = changed.find((r) => r.getBoundingClientRect().top > y + 4) || changed[0];
  window.scrollTo({ top: window.scrollY + next.getBoundingClientRect().top - y, behavior: 'smooth' });
  next.classList.add('flash'); setTimeout(() => next.classList.remove('flash'), 900);
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'j' && state.doc) nextChange();
  if (e.key === 'Escape') closeNote();
});

function flash(offset) {
  const row = rowAt(els.rows, offset);
  if (!row) return;
  row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1200);
}

let toastTimer;
function toast(text, withUndo = false) {
  els.status.replaceChildren(text);
  if (withUndo) {
    const b = Object.assign(document.createElement('button'), { textContent: 'Undo' });
    b.addEventListener('click', () => els.undo.click());
    els.status.append(b);
  }
  els.status.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.status.hidden = true; }, 5000);
}

function grow(ta) { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight + 2}px`; }
function clip(s, n) { const t = s.replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n - 1)}…` : t; }
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

boot();
