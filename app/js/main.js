import { alignUnits, diffWords } from './core/diff.js';
import { splitBlocks } from './core/blocks.js';
import { contextFor, snapToWords } from './core/text.js';
import { blockAt, caretOffset, cleanBlock, domRange, insertAfter, layout, mirrorRange, removedSelection, renderDoc, renderInto, selectionRange, setCaret } from './view.js';
import { blocks as toMarkdown, RICH, transport } from './core/edit.js';
import { DemoSource, GitHubSource, LocalSource } from './sources.js';
import { discoverEngines } from './engines.js';
import { renderSettings } from './settings.js';
import { createChat } from './chat.js';

const $ = (id) => document.getElementById(id);
const els = {
  bar: document.querySelector('.bar'), doc: $('doc'), frames: $('frames'), start: $('start'),
  docName: $('docName'), next: $('nextChange'), views: $('views'), engineBtn: $('engineBtn'), engineName: $('engineName'), settings: $('settings'),
  undo: $('undo'), pr: $('pr'), status: $('status'), chatBtn: $('chatBtn'), chat: $('chat'),
};
const NARROW = window.matchMedia('(max-width: 900px)');
const state = { source: null, doc: null, rows: [], mode: 'inline', engines: [], bridgeInfo: null, engineId: null, note: null, edit: null };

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

// Coming back to the tab picks up commits made elsewhere (another tab, a push from a terminal),
// unless something is being written here right now.
let lastLoad = 0;
async function refresh() {
  const s = state.source;
  if (!s || s.kind === 'demo' || state.note || state.edit || Date.now() - lastLoad < 4000) return;
  lastLoad = Date.now();
  try {
    const doc = await s.load();
    if (state.source !== s || state.note || state.edit) return;
    if (doc.current === state.doc.current && doc.original === state.doc.original) return;
    state.doc = doc;
    render();
    toast('Updated to the latest version.');
  } catch { /* Keep what is on screen; the next apply reports any real problem. */ }
}
window.addEventListener('focus', refresh);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });

async function open(source) {
  try {
    const doc = await source.load();
    state.source = source; state.doc = doc;
    lastLoad = Date.now();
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
  setMode(localStorage.getItem('rge.mode') || 'inline', false);
  render();
  if (localStorage.getItem('rge.chat') && !NARROW.matches) toggleChat(true);
  await findEngines();
}

// ---- Rendering ------------------------------------------------------------

function setMode(mode, save = true) {
  if (NARROW.matches && mode === 'split') mode = 'inline';
  state.mode = mode;
  if (save) localStorage.setItem('rge.mode', mode);
  for (const b of els.views.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === mode));
  els.doc.className = `doc ${mode}`;
  if (state.doc) { if (state.edit) saveEdit(); else render(); }
}
els.views.addEventListener('click', (e) => { const v = e.target.closest('button')?.dataset.view; if (v) setMode(v); });
NARROW.addEventListener('change', () => setMode(localStorage.getItem('rge.mode') || 'inline', false));
new ResizeObserver(() => layout(els.frames)).observe(els.doc);

function render() {
  const { original, current, canUndo } = state.doc;
  const s = state.source;
  const A = splitBlocks(original), B = splitBlocks(current);
  const unit = (block) => ({ text: block.text, start: block.start, block });
  state.rows = alignUnits(A.map(unit), B.map(unit));
  renderDoc(els.frames, {
    rows: state.rows, mode: state.mode,
    links: { original: A.links, revised: B.links },
    labels: { original: s.originalLabel, revised: s.revisedLabel },
    resolve: (url, side, link) => (s.resolve ? s.resolve(url, side, link) : url),
  });
  if (s.privateImage) {
    for (const img of els.frames.querySelectorAll('img')) s.privateImage(img.src).then((u) => { if (u) img.src = u; });
  }
  const n = state.rows.filter((r) => r.kind !== 'same').length;
  els.next.textContent = n ? `${n} change${n > 1 ? 's' : ''}` : 'No changes yet';
  els.next.disabled = !n;
  els.undo.hidden = !canUndo;
  els.pr.hidden = !(s.kind === 'github' && s.branchExists && original !== current);
  if (s.prUrl) els.pr.href = s.prUrl;
  if (state.note) placeNote();
}

// ---- Who writes suggestions ------------------------------------------------

async function findEngines() {
  const { engines, bridge } = await discoverEngines(state.source, state.bridge);
  state.engines = engines; state.bridgeInfo = bridge;
  const saved = localStorage.getItem('rge.engine');
  const pick = engines.find((e) => e.id === saved) || engines.find((e) => e.id !== 'demo') || engines[0];
  state.engineId = pick.id;
  showEngine();
}
const engine = () => state.engines.find((e) => e.id === state.engineId);
const engineName = (e) => (e.where === 'no AI' ? 'Demo, no AI' : `${e.label} on ${e.where}`);

function showEngine() {
  const e = engine();
  els.engineName.textContent = e.where === 'no AI' ? 'Demo' : `${e.label} · ${e.where === 'this computer' ? 'this computer' : 'Actions'}`;
  els.engineBtn.title = `Suggestions come from ${engineName(e)}. Click to change.`;
  chat.setEngine(e);
  if (!els.settings.hidden) drawSettings();
}

function drawSettings() {
  renderSettings(els.settings, {
    engines: state.engines, bridge: state.bridgeInfo, source: state.source, current: state.engineId,
    onPick: (id) => { state.engineId = id; localStorage.setItem('rge.engine', id); showEngine(); },
    onRecheck: () => findEngines(),
  });
}

function toggleSettings(open = els.settings.hidden) {
  els.settings.hidden = !open;
  els.engineBtn.setAttribute('aria-expanded', String(open));
  if (open) { drawSettings(); findEngines(); }
}
els.engineBtn.addEventListener('click', () => toggleSettings());
document.addEventListener('pointerdown', (e) => {
  if (!els.settings.hidden && !els.settings.contains(e.target) && !els.engineBtn.contains(e.target)) toggleSettings(false);
});

// ---- Selecting text -------------------------------------------------------
// Selecting text opens the comment box under it straight away. That works in the revised
// README, on words shown struck through, on dropped blocks, and in the original frame.

// A box nobody has typed in closes when you click elsewhere, but only once the pointer is up,
// so the text under the pointer does not move while a new selection starts.
let selTimer, upTimer, pointerDown = false, leaving = null, lastUp = 0;
document.addEventListener('pointerdown', (e) => {
  const note = state.note;
  leaving = note && note.stage === 'ask' && !note.el.contains(e.target) && !e.target.closest('.bar, .settings, .chat') ? note : null;
  pointerDown = els.frames.contains(e.target) || !!leaving;
});
document.addEventListener('pointerup', () => {
  if (!pointerDown) return;
  pointerDown = false;
  lastUp = Date.now();
  clearTimeout(selTimer); clearTimeout(upTimer);
  // Keep what was selected when the button came up; a double-click can lose it a moment later.
  const sel = window.getSelection();
  const kept = sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : null;
  upTimer = setTimeout(() => {
    if (kept && window.getSelection().isCollapsed && !state.edit) { window.getSelection().removeAllRanges(); window.getSelection().addRange(kept); }
    onSelect();
    const note = leaving;
    leaving = null;
    if (note && state.note === note && note.stage === 'ask' && !note.el.querySelector('.ask').value.trim()) closeNote();
  }, 20);
});
// Keyboard selections (Shift and the arrows) settle a moment after the last key.
document.addEventListener('selectionchange', () => {
  if (pointerDown || Date.now() - lastUp < 300) return;
  clearTimeout(selTimer); selTimer = setTimeout(onSelect, 500);
});

function onSelect() {
  const note = state.note;
  const typed = note && (note.stage !== 'ask' || note.el.querySelector('.ask').value.trim());
  if (els.doc.hidden || state.edit || typed) return;
  const picked = removedSelection(els.frames);
  if (picked?.empty) return;
  if (picked) {
    const same = picked.side === 'left' && mirrorRange(els.frames, picked.range);
    return same ? openNote(same) : openRemoved(picked);
  }
  const sel = selectionRange(els.frames);
  if (sel) openNote({ start: sel.start, end: sel.end });
}

/** Text the revised README dropped: ask about the block it belonged to, or about the gap it left. */
function openRemoved({ from, to, text, range }) {
  const rows = state.rows;
  const rights = rows.slice(from, to + 1).map((r) => r.right).filter(Boolean);
  if (rights.length) {
    const last = rights[rights.length - 1];
    return openNote({ start: rights[0].start, end: last.start + last.text.length, removed: text, range });
  }
  const prev = rows.slice(0, from).reverse().find((r) => r.right);
  if (prev) {
    const at = prev.right.start + prev.right.text.length;
    return openNote({ start: at, end: at, removed: text, insert: 'after', range });
  }
  const next = rows.slice(to + 1).find((r) => r.right);
  const at = next ? next.right.start : state.doc.current.length;
  openNote({ start: at, end: at, removed: text, insert: 'before', range });
}

// ---- The comment: ask, wait, review, apply --------------------------------

const DEFAULT_ASK = 'Tighten this and remove AI-sounding phrasing.';
const DEFAULT_RESTORE = 'Bring this back where it fits, in the current wording.';

function openNote({ start, end, removed = '', insert = null, range = null }) {
  const text = state.doc.current;
  if (!removed) {
    [start, end] = snapToWords(text, start, end);
    if (end <= start) return;
  }
  const open = state.note;
  if (open && open.start === start && open.end === end && open.removed === removed) return;
  closeNote();
  const el = $('noteTpl').content.firstElementChild.cloneNode(true);
  const note = { start, end, expected: text.slice(start, end), removed, insert, range, el, stage: 'ask' };
  state.note = note;
  const q = (c) => el.querySelector(c);
  if (removed) {
    q('.quote').replaceChildren(Object.assign(document.createElement('del'), { textContent: clip(removed, 220) }));
    q('.ask').placeholder = 'Bring it back, shorter…';
  } else q('.quote').textContent = clip(note.expected, 220);
  el.querySelectorAll('.cancel').forEach((b) => b.addEventListener('click', closeNote));
  q('.ask-go').addEventListener('click', () => ask());
  q('.again').addEventListener('click', () => ask());
  q('.apply').addEventListener('click', () => apply());
  for (const ta of el.querySelectorAll('textarea')) {
    ta.addEventListener('input', () => grow(ta));
    ta.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const isAsk = ta.classList.contains('ask');
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (isAsk && !e.shiftKey))) { e.preventDefault(); isAsk ? ask() : apply(); }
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
  note.remove?.();
  const blk = blockAt(els.frames, note.end - 1);
  note.remove = blk ? insertAfter(els.frames, blk, note.el) : null;
  highlight();
}

function highlight() {
  if (!window.CSS?.highlights || !state.note) return;
  const { range } = state.note;
  const r = range && range.startContainer.isConnected ? range : state.note.removed ? null : domRange(els.frames, state.note.start, state.note.end);
  if (r) CSS.highlights.set('pending', new Highlight(r)); else CSS.highlights.delete('pending');
}

function closeNote() {
  const note = state.note;
  if (!note) return;
  note.controller?.abort();
  note.remove?.();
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
  q('.asked').textContent = askText || (note.removed ? DEFAULT_RESTORE : DEFAULT_ASK);
  q('.waiting').textContent = `${e.label}${e.where === 'GitHub Actions' ? ' on GitHub Actions' : ''}…`;
  stage('wait');
  note.controller = new AbortController();
  const request = { selection: note.expected, note: askText, ...contextFor(state.doc.current, note.start, note.end) };
  if (note.removed) request.removed = note.removed;
  else { const orig = originalFor(note.start, note.end); if (orig !== undefined) request.original = orig; }
  if (note.insert === 'before') request.paragraph = '';
  try {
    const result = await e.ask(request, { signal: note.controller.signal });
    if (state.note !== note) return;
    stage('result');
    const ta = q('.suggestion');
    ta.value = result.suggestion;
    showPreview();
    requestAnimationFrame(() => { grow(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
  } catch (err) {
    if (err.name === 'AbortError' || state.note !== note) return;
    stage('ask');
    showError(err);
  }
}

/**
 * The author's wording for the revised passage start..end, so the answer can compare the two.
 * undefined when that passage is unchanged; '' when the rewrite added it.
 */
function originalFor(start, end) {
  const rows = state.rows;
  const hits = rows.map((r, i) => (r.right && r.right.start < Math.max(end, start + 1) && r.right.start + r.right.text.length > start ? i : -1)).filter((i) => i >= 0);
  if (!hits.length) return undefined;
  let from = hits[0], to = hits[hits.length - 1];
  if (rows.slice(from, to + 1).every((r) => r.kind === 'same')) return undefined;
  // A rewritten block can show as removed + added rows, so take the whole run of changes around it.
  while (from > 0 && rows[from - 1].kind !== 'same') from--;
  while (to < rows.length - 1 && rows[to + 1].kind !== 'same') to++;
  return rows.slice(from, to + 1).map((r) => r.left?.text).filter(Boolean).join('\n\n');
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
  note.el.querySelector('.apply').disabled = value === note.expected || (note.insert && !value.trim());
}

async function apply() {
  const note = state.note;
  if (!note || note.stage !== 'result') return;
  let replacement = note.el.querySelector('.suggestion').value;
  if (note.insert) {
    // A dropped block comes back as a block of its own.
    replacement = replacement.trim();
    if (!replacement) return;
    replacement = note.insert === 'after' ? `\n\n${replacement}` : `${replacement}\n\n`;
  } else {
    // A rewrite that ends a sentence right before the file's own full stop would leave "..".
    const after = state.doc.current[note.end];
    if (after && /[.!?。！？]/.test(after) && replacement.trimEnd().endsWith(after)) replacement = replacement.trimEnd().slice(0, -1);
  }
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
  if (err.settings) {
    const b = Object.assign(document.createElement('button'), { className: 'link', textContent: 'Choose another in Settings' });
    b.addEventListener('click', () => toggleSettings(true));
    box.append(' ', b, '.');
  }
  box.hidden = false;
}

// ---- Editing the revised README directly ------------------------------------
// Click into any block of the revised README to edit it as it renders on GitHub.
// Tables, code blocks and raw HTML open as Markdown. Save writes that one block back.

// One click opens the block for editing. A double or triple click selects words to comment
// on instead, so the edit waits a moment to see whether another click follows.
let clickTimer;
els.frames.addEventListener('click', (e) => {
  clearTimeout(clickTimer);
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const blk = e.target.closest('.frame.right .frame-body > .blk[data-start]');
  if (!blk || blk === state.edit?.blk) return;
  e.preventDefault(); // Links open with Cmd or Ctrl-click.
  if (e.detail > 1 || !window.getSelection().isCollapsed) return; // Selecting text to comment on.
  const { clientX: x, clientY: y } = e;
  clickTimer = setTimeout(async () => {
    if (!window.getSelection().isCollapsed || !blk.isConnected) return;
    if (state.note) {
      const empty = state.note.stage === 'ask' && !state.note.el.querySelector('.ask').value.trim();
      if (!empty) { toast('Apply or close the comment first.'); return; }
      closeNote();
    }
    let start = Number(blk.dataset.start);
    if (state.edit) {
      const saved = await saveEdit();
      if (!saved) return;
      if (start >= saved.at) start += saved.delta;
    }
    // Saving re-renders the README, so find the block again by where it starts.
    const target = blk.isConnected ? blk : els.frames.querySelector(`.frame.right .frame-body > .blk[data-start="${start}"]`);
    if (target && !state.edit) startEdit(target, x, y);
  }, 260);
});

// Clicking anywhere outside the open edit finishes it, so the page never feels stuck:
// an unchanged block just closes, a changed one is saved. Text selected elsewhere stays
// selected, so it can be commented on straight away.
document.addEventListener('click', async (e) => {
  const edit = state.edit;
  if (!edit || edit.saving || e.button !== 0) return;
  if (!e.target.isConnected || edit.blk.contains(e.target) || edit.bar.contains(e.target)) return;
  if (e.target.closest('.bar, .settings, .chat, #status')) return;
  const sel = window.getSelection();
  const onBlock = e.target.closest('.frame.right .frame-body > .blk[data-start]');
  if (onBlock && sel.isCollapsed) return; // The frames handler opens that block instead.
  const range = sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
  const elsewhere = range && !range.intersectsNode(edit.blk);
  const dropped = elsewhere ? removedSelection(els.frames) : null;
  const picked = elsewhere && !dropped ? selectionRange(els.frames) : null;
  const saved = await saveEdit();
  if (!saved) return;
  // Saving redraws the README, so a pick of dropped text is opened from its rows instead.
  if (dropped && !dropped.empty && saved.delta === 0) { leaving = null; openRemoved({ ...dropped, range: null }); return; }
  if (!picked) return;
  const shift = (n) => (n >= saved.at ? n + saved.delta : n);
  const r = domRange(els.frames, shift(picked.start), shift(picked.end));
  if (!r) return;
  sel.removeAllRanges(); sel.addRange(r);
  onSelect();
});

function startEdit(blk, x, y) {
  const at = caretOffset(blk, x, y);
  const src = blk._src;
  const edit = { blk, start: Number(blk.dataset.start), end: Number(blk.dataset.end), src, base: src, mode: 'rich' };
  state.edit = edit;
  const bar = $('editTpl').content.firstElementChild.cloneNode(true);
  edit.bar = bar;
  bar.querySelector('.save').addEventListener('click', () => saveEdit());
  bar.querySelector('.cancel').addEventListener('click', () => cancelEdit());
  bar.querySelector('.as-md').addEventListener('click', () => toggleMarkdown());
  blk.classList.add('editing');
  edit.remove = insertAfter(els.frames, blk, bar);
  if (RICH.has(blk._unit.block.token.type)) richMode(at);
  else markdownMode(src);
}

function richMode(at) {
  const edit = state.edit, blk = edit.blk;
  if (edit.mode === 'md') { edit.base = edit.ta.value; renderInto(blk, edit.base); }
  else cleanBlock(blk);
  edit.mode = 'rich';
  edit.before = toMarkdown(blk);
  blk.contentEditable = 'true';
  blk.spellcheck = true;
  document.execCommand('defaultParagraphSeparator', false, 'p');
  edit.bar.querySelector('.as-md').textContent = 'Markdown';
  blk.focus({ preventScroll: true });
  setCaret(blk, at);
  layout(els.frames);
}

function markdownMode(md) {
  const edit = state.edit, blk = edit.blk;
  blk.contentEditable = 'false';
  edit.mode = 'md';
  const ta = Object.assign(document.createElement('textarea'), { className: 'md-src', value: md, spellcheck: false });
  ta.setAttribute('aria-label', 'Markdown of this block');
  ta.addEventListener('input', () => { grow(ta); layout(els.frames); });
  edit.ta = ta;
  blk.replaceChildren(ta);
  edit.bar.querySelector('.as-md').textContent = 'Preview';
  requestAnimationFrame(() => { grow(ta); layout(els.frames); ta.focus({ preventScroll: true }); });
}

function toggleMarkdown() {
  const edit = state.edit;
  if (!edit) return;
  if (edit.mode === 'rich') markdownMode(currentMarkdown());
  else richMode(null);
}

/** The block's Markdown as it stands in the editor. */
function currentMarkdown() {
  const edit = state.edit;
  if (edit.mode === 'md') return edit.ta.value;
  return transport(edit.before, toMarkdown(edit.blk), edit.base);
}

/** Save the open edit. Resolves to the change in length, or null if it could not be saved. */
function saveEdit() {
  const edit = state.edit;
  if (!edit) return Promise.resolve({ at: Infinity, delta: 0 });
  if (edit.saving) return edit.saving;
  const md = currentMarkdown().replace(/\s+$/, '').replace(/^\n+/, '');
  if (md === edit.src) { cancelEdit(); return Promise.resolve({ at: Infinity, delta: 0 }); }
  const btn = edit.bar.querySelector('.save');
  btn.disabled = true; btn.textContent = 'Saving…';
  edit.saving = state.source.apply({ start: edit.start, end: edit.end, expected: edit.src, replacement: md, note: 'Edit by hand' })
    .then((doc) => {
      state.doc = doc;
      endEdit();
      render();
      flash(edit.start);
      toast(state.source.kind === 'github' ? `Committed to ${state.source.revisedLabel}.` : 'Saved.', true);
      return { at: edit.end, delta: md.length - edit.src.length };
    })
    .catch((err) => {
      edit.saving = null; btn.disabled = false; btn.textContent = 'Save';
      toast(err.message);
      return null;
    });
  return edit.saving;
}

function cancelEdit() {
  if (!state.edit) return;
  endEdit();
  render();
}

function endEdit() {
  const edit = state.edit;
  if (!edit) return;
  state.edit = null;
  edit.remove?.();
  edit.blk.contentEditable = 'false';
  edit.blk.classList.remove('editing');
}

// Plain text only, so pasted styles never reach the README.
els.frames.addEventListener('paste', (e) => {
  if (!state.edit || state.edit.mode !== 'rich' || !state.edit.blk.contains(e.target)) return;
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
let layoutFrame;
els.frames.addEventListener('input', () => { cancelAnimationFrame(layoutFrame); layoutFrame = requestAnimationFrame(() => layout(els.frames)); });

// ---- Chat about the whole README ----------------------------------------------

const chat = createChat(els.chat, {
  doc: () => state.doc.current,
  original: () => state.doc.original,
  engine,
  engineName,
  settings: () => toggleSettings(true),
  async apply(edit) {
    if (state.edit) { const saved = await saveEdit(); if (!saved) throw new Error('Save or cancel the block you are editing first.'); }
    state.doc = await state.source.apply(edit);
    // Keep an open comment on the same words; drop it if the edit rewrote them.
    const note = state.note, delta = edit.replacement.length - (edit.end - edit.start);
    if (note) {
      if (note.start >= edit.end) { note.start += delta; note.end += delta; note.range = null; }
      else if (note.end > edit.start) closeNote();
    }
    render();
    flash(edit.start);
    toast(state.source.kind === 'github' ? `Committed to ${state.source.revisedLabel}.` : 'Applied.', true);
  },
  show(start, end, scroll) {
    const r = domRange(els.frames, start, end);
    if (window.CSS?.highlights) { if (r) CSS.highlights.set('chat', new Highlight(r)); else CSS.highlights.delete('chat'); }
    if (scroll) {
      const blk = blockAt(els.frames, start);
      const top = (r || blk)?.getBoundingClientRect().top;
      if (top != null) window.scrollTo({ top: window.scrollY + top - 140, behavior: 'smooth' });
    }
  },
  unshow() { if (window.CSS?.highlights) CSS.highlights.delete('chat'); },
});

let chatTimer;
function toggleChat(open = !document.body.classList.contains('chat-open')) {
  // Slide in and out; the panel leaves the page only once it is out of view.
  clearTimeout(chatTimer);
  if (open) { els.chat.hidden = false; void els.chat.offsetWidth; }
  else chatTimer = setTimeout(() => { els.chat.hidden = true; }, 200);
  document.body.classList.toggle('chat-open', open);
  els.chatBtn.setAttribute('aria-expanded', String(open));
  localStorage.setItem('rge.chat', open ? '1' : '');
  layout(els.frames);
  if (open) chat.focus();
}
els.chatBtn.addEventListener('click', () => toggleChat());
els.chat.querySelector('.close').addEventListener('click', () => toggleChat(false));

// ---- Undo, navigation, small things ---------------------------------------

els.undo.addEventListener('click', async () => {
  try { state.doc = await state.source.undo(); closeNote(); endEdit(); render(); toast('Undone.'); }
  catch (e) { toast(e.message); }
});

els.next.addEventListener('click', nextChange);
function nextChange() {
  const sel = '.blk.changed, .blk.added, .blk.removed';
  const changed = [...els.frames.querySelectorAll(`.frame.right .frame-body > :is(${sel})`)];
  if (!changed.length) return;
  const y = 120;
  const next = changed.find((r) => r.getBoundingClientRect().top > y + 4) || changed[0];
  window.scrollTo({ top: window.scrollY + next.getBoundingClientRect().top - y, behavior: 'smooth' });
  next.classList.add('flash'); setTimeout(() => next.classList.remove('flash'), 900);
}

document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return; // Keys that finish an IME word are not commands.
  if (!els.settings.hidden) {
    if (e.key === 'Escape') { e.preventDefault(); toggleSettings(false); els.engineBtn.focus(); }
    return;
  }
  if (state.edit) {
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveEdit(); }
    return;
  }
  if (e.target.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'j' && state.doc) nextChange();
  if (e.key === 'Escape') closeNote();
});

function flash(offset) {
  const row = blockAt(els.frames, offset);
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

boot();
