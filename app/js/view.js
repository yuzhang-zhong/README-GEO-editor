// Renders the README the way GitHub shows it, block by block, with the changes marked
// in place, and maps selections in that rendering back to offsets in the Markdown file.
import { Lexer, Parser } from '../vendor/marked.esm.js';
import DOMPurify from '../vendor/purify.es.js';
import { diffSeq, diffWords } from './core/diff.js';

// GitHub's "book" octicon (MIT), as on the README box of a repository page.
const BOOK = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M0 1.75A.75.75 0 0 1 .75 1h4.253c1.227 0 2.317.59 3 1.501A3.743 3.743 0 0 1 11.006 1h4.245a.75.75 0 0 1 .75.75v10.5a.75.75 0 0 1-.75.75h-4.507a2.25 2.25 0 0 0-1.591.659l-.622.621a.75.75 0 0 1-1.06 0l-.622-.621A2.25 2.25 0 0 0 5.258 13H.75a.75.75 0 0 1-.75-.75Zm7.251 10.324.004-5.073-.002-2.253A2.25 2.25 0 0 0 5.003 2.5H1.5v9h3.757a3.75 3.75 0 0 1 1.994.574ZM8.755 4.75l-.004 7.322a3.752 3.752 0 0 1 1.992-.572H14.5v-9h-3.495a2.25 2.25 0 0 0-2.25 2.25Z"/></svg>';

export const FRAME_WIDTH = 896; // The README box on a repository page at desktop width.

// ---- Rendering one block ----------------------------------------------------

const htmlCache = new Map();
const sanitize = (raw) => DOMPurify.sanitize(raw, { FORBID_TAGS: ['style', 'form'], FORBID_ATTR: ['style'] });
function blockHTML(block, links) {
  const key = block.text;
  if (!htmlCache.has(key)) {
    const tokens = [block.token];
    tokens.links = links || {};
    htmlCache.set(key, sanitize(new Parser({ gfm: true }).parse(tokens)));
    if (htmlCache.size > 2000) htmlCache.delete(htmlCache.keys().next().value);
  }
  return htmlCache.get(key);
}

/** Point images and links at the repository, keeping the Markdown's own URLs for editing. */
function resolveIn(el, resolve) {
  for (const img of el.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src');
    img.dataset.mdSrc = src;
    img.src = resolve(src, false);
  }
  for (const a of el.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    a.dataset.mdHref = href;
    if (href.startsWith('#')) continue;
    a.href = resolve(href, true);
    a.target = '_blank'; a.rel = 'noopener noreferrer';
  }
  for (const input of el.querySelectorAll('input')) input.disabled = true;
}

function blockEl(unit, links, resolve) {
  const el = document.createElement('div');
  el.className = 'blk markdown-body';
  el.innerHTML = blockHTML(unit.block, links);
  el._src = unit.text;
  el._unit = unit;
  el._ctx = { links, resolve };
  resolveIn(el, resolve);
  // GitHub collapses margins between blocks. Blocks here are separate boxes, so the gap is added back.
  const first = el.firstElementChild?.tagName || '', last = el.lastElementChild?.tagName || '';
  if (/^(H[1-6]|HR)$/.test(first)) el.classList.add('gap-top');
  if (last === 'HR') el.classList.add('gap-bottom');
  return el;
}

const empty = () => Object.assign(document.createElement('div'), { className: 'blk empty' });

// ---- Text index: rendered characters <-> Markdown characters -----------------

function textNodes(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest('.x-del') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  let R = '';
  while (walker.nextNode()) { nodes.push({ node: walker.currentNode, start: R.length }); R += walker.currentNode.data; }
  return { nodes, R };
}

function align(R, S) {
  const r2s = new Int32Array(R.length).fill(-1), s2r = new Int32Array(S.length).fill(-1);
  if (R.length + S.length <= 12000) {
    for (const op of diffSeq(R.split(''), S.split(''))) if (op.t === 'eq') { r2s[op.a] = op.b; s2r[op.b] = op.a; }
  } else {
    // Very large blocks: the rendered text is close to a subsequence of the source.
    let j = 0;
    for (let i = 0; i < R.length; i++) {
      const k = S.indexOf(R[i], j);
      if (k >= 0 && k - j < 400) { r2s[i] = k; s2r[k] = i; j = k + 1; }
    }
  }
  return { r2s, s2r };
}

function indexOf(el) {
  if (!el._idx) { const { nodes, R } = textNodes(el); el._idx = { nodes, R, ...align(R, el._src) }; }
  return el._idx;
}

/** Source range [s, e) of a block to a rendered range [a, b), or null if it renders to nothing. */
function toRendered(idx, s, e) {
  let a = -1, b = -1;
  for (let j = s; j < e; j++) if (idx.s2r[j] >= 0) { a = idx.s2r[j]; break; }
  for (let j = e - 1; j >= s; j--) if (idx.s2r[j] >= 0) { b = idx.s2r[j] + 1; break; }
  return a >= 0 && b > a ? [a, b] : null;
}

function renderedAt(idx, p) {
  for (let j = p; j < idx.s2r.length; j++) if (idx.s2r[j] >= 0) return idx.s2r[j];
  return idx.R.length;
}

function domPoint(idx, r, preferNext) {
  for (const { node, start } of idx.nodes) {
    const end = start + node.data.length;
    if (r < end || (r === end && !preferNext)) return [node, r - start];
  }
  const last = idx.nodes[idx.nodes.length - 1];
  return last ? [last.node, last.node.data.length] : null;
}

/** Wrap rendered ranges in `tag`, from the end so earlier offsets stay valid. */
function wrap(idx, ranges, tag) {
  for (const [a, b] of [...ranges].sort((x, y) => y[0] - x[0])) {
    for (let i = idx.nodes.length - 1; i >= 0; i--) {
      const { node, start } = idx.nodes[i];
      const x = Math.max(a, start), y = Math.min(b, start + node.data.length);
      if (x >= y || !node.data.slice(x - start, y - start).trim()) continue;
      let target = node;
      if (y - start < node.data.length) target.splitText(y - start);
      if (x - start > 0) target = target.splitText(x - start);
      const w = document.createElement(tag);
      target.replaceWith(w);
      w.append(target);
    }
  }
}

function markSide(el, segs, mark) {
  const idx = indexOf(el);
  wrap(idx, segs.filter((s) => s.mark === mark).map((s) => toRendered(idx, s.pos, s.pos + s.text.length)).filter(Boolean), mark);
  el._idx = null;
}

/** Track changes in one block: insertions highlighted, deleted words shown where they were. */
function markInline(el, oldEl, row) {
  const { inline } = diffWords(row.left.text, row.right.text);
  markSide(el, inline, 'ins');
  const oldIdx = indexOf(oldEl), idx = indexOf(el);
  const inserts = [];
  inline.forEach((seg, i) => {
    if (seg.mark !== 'del') return;
    const range = toRendered(oldIdx, seg.pos, seg.pos + seg.text.length);
    const text = range && oldIdx.R.slice(range[0], range[1]).replace(/\s+/g, ' ').trim();
    if (!text) return;
    const next = inline.slice(i + 1).find((s) => s.side === 'b');
    inserts.push({ at: renderedAt(idx, next ? next.pos : row.right.text.length), text });
  });
  for (const { at, text } of inserts.sort((x, y) => y.at - x.at)) {
    const point = domPoint(idx, at, true);
    if (!point) continue;
    const [node, off] = point;
    // Real spaces around the dropped words, so a double-click picks them and not the next word.
    const del = Object.assign(document.createElement('span'), { className: 'x-del' });
    del.append(' ', Object.assign(document.createElement('del'), { textContent: text }), ' ');
    if (off === 0) node.before(del);
    else if (off >= node.data.length) node.after(del);
    else node.splitText(off).before(del);
  }
  el._idx = null;
}

// ---- Editing a block in place ------------------------------------------------

/** The rendered-text offset (marks and shown deletions left out) at a point in a block. */
export function caretOffset(blk, x, y) {
  let node = null, off = 0;
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; off = p.offset; } }
  else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; off = r.startOffset; } }
  if (!node || !blk.contains(node)) return null;
  const idx = indexOf(blk);
  const hit = idx.nodes.find((n) => n.node === node);
  if (hit) return hit.start + off;
  const probe = document.createRange();
  probe.setStart(node, off);
  const after = idx.nodes.find((n) => probe.comparePoint(n.node, 0) >= 0);
  return after ? after.start : idx.R.length;
}

/** Show a block without change marks, ready to edit. */
export function cleanBlock(blk) {
  blk.innerHTML = blockHTML(blk._unit.block, blk._ctx.links);
  resolveIn(blk, blk._ctx.resolve);
  for (const input of blk.querySelectorAll('input')) input.disabled = false;
  blk._idx = null;
}

/** Render any Markdown into a block (used when switching back from the Markdown editor). */
export function renderInto(blk, md) {
  const tokens = Lexer.lex(md, { gfm: true });
  tokens.links = { ...(blk._ctx.links || {}), ...tokens.links };
  blk.innerHTML = sanitize(new Parser({ gfm: true }).parse(tokens));
  resolveIn(blk, blk._ctx.resolve);
  for (const input of blk.querySelectorAll('input')) input.disabled = false;
  blk._idx = null;
}

export function setCaret(blk, r) {
  blk._idx = null;
  const idx = indexOf(blk);
  const sel = window.getSelection();
  const range = document.createRange();
  const point = r == null ? null : domPoint(idx, Math.min(r, idx.R.length), false);
  if (point) range.setStart(...point); else { range.selectNodeContents(blk); range.collapse(false); }
  range.collapse(true);
  sel.removeAllRanges(); sel.addRange(range);
  blk._idx = null;
}

// ---- Frames ------------------------------------------------------------------

function frame(side, label) {
  const f = document.createElement('section');
  f.className = `frame ${side}`;
  f.innerHTML = `<header class="frame-head">${BOOK}<span class="frame-title">README</span><span class="frame-label"></span></header><div class="frame-body"></div>`;
  f.querySelector('.frame-label').textContent = label;
  return f;
}

/**
 * Render aligned block rows into `root`.
 * mode: 'split' (original next to revised), 'inline' (one README, track changes), 'clean' (revised only).
 */
export function renderDoc(root, { rows, mode, links, labels, resolve }) {
  // Labels only matter when two READMEs stand side by side.
  const right = frame('right', mode === 'split' ? labels.revised : '');
  const left = mode === 'split' ? frame('left', labels.original) : null;
  const rb = right.querySelector('.frame-body'), lb = left?.querySelector('.frame-body');
  const resA = (u, link) => resolve(u, 'original', link), resB = (u, link) => resolve(u, 'revised', link);

  rows.forEach((row, i) => {
    if (mode === 'clean' && !row.right) return;
    const kind = mode === 'clean' ? 'same' : row.kind;
    let r;
    if (row.right) {
      r = blockEl(row.right, links.revised, resB);
      r.dataset.start = String(row.right.start);
      r.dataset.end = String(row.right.start + row.right.text.length);
    } else r = mode === 'inline' ? blockEl(row.left, links.original, resA) : empty();
    r.classList.add(kind);
    r.dataset.row = String(i);
    rb.append(r);
    if (left) {
      const l = row.left ? blockEl(row.left, links.original, resA) : empty();
      l.classList.add(kind);
      l.dataset.row = String(i);
      lb.append(l);
      if (kind === 'changed') { markSide(l, row.left.segs, 'del'); markSide(r, row.right.segs, 'ins'); }
    } else if (kind === 'changed') {
      markInline(r, blockEl(row.left, links.original, resA), row);
    }
  });
  root.replaceChildren(...(left ? [left, right] : [right]));
  root.className = `frames ${mode}`;
  for (const img of root.querySelectorAll('img')) img.addEventListener('load', () => layout(root), { once: true });
  layout(root);
}

/** Side by side: scale both frames to fit at GitHub's width, and line up each pair of blocks. */
export function layout(root) {
  if (!root.classList.contains('split')) { root.style.zoom = ''; root.style.removeProperty('--z'); return; }
  const z = Math.min(1, root.parentElement.clientWidth / (FRAME_WIDTH * 2 + 24));
  root.style.zoom = String(z);
  root.style.setProperty('--z', String(z));
  const all = [...root.querySelectorAll('.frame-body > *')];
  for (const el of all) el.style.minHeight = '';
  const heights = new Map();
  // Measured after zoom, so divide it back out; fractional heights keep long documents lined up.
  for (const el of all) heights.set(el.dataset.row, Math.max(heights.get(el.dataset.row) || 0, el.getBoundingClientRect().height / z));
  for (const el of all) el.style.minHeight = `${heights.get(el.dataset.row)}px`;
}

// ---- Selection <-> file offsets ------------------------------------------------

const revisedBlocks = (root) => [...root.querySelectorAll('.frame.right .blk[data-start]')];
const hostOf = (n) => (n.nodeType === 1 ? n : n.parentElement);

function pointToSource(root, container, offset, isEnd) {
  const probe = document.createRange();
  probe.setStart(container, offset);
  const blk = hostOf(container).closest('.frame.right .blk[data-start]');
  if (!blk) {
    // Between blocks, or on a block that only exists in the original.
    const blocks = revisedBlocks(root);
    if (isEnd) {
      const before = [...blocks].reverse().find((b) => probe.comparePoint(b, b.childNodes.length) <= 0);
      return before ? Number(before.dataset.end) : null;
    }
    const after = blocks.find((b) => probe.comparePoint(b, 0) >= 0);
    return after ? Number(after.dataset.start) : null;
  }
  const idx = indexOf(blk);
  let r = idx.R.length;
  for (const { node, start } of idx.nodes) {
    if (node === container) { r = start + offset; break; }
    if (probe.comparePoint(node, 0) > 0) { r = start; break; }
  }
  const base = Number(blk.dataset.start);
  if (isEnd) {
    for (let k = r - 1; k >= 0; k--) if (idx.r2s[k] >= 0) return base + idx.r2s[k] + 1;
    return base;
  }
  for (let k = r; k < idx.R.length; k++) if (idx.r2s[k] >= 0) return base + idx.r2s[k];
  return Number(blk.dataset.end);
}

export function selectionRange(root) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  if (hostOf(range.startContainer).closest('.frame.left, .frame-head, .note-holder')) return null;
  const start = pointToSource(root, range.startContainer, range.startOffset, false);
  const end = pointToSource(root, range.endContainer, range.endOffset, true);
  if (start == null || end == null || end <= start) return null;
  return { start, end, rect: range.getBoundingClientRect() };
}

/**
 * A selection that takes in text the revised README no longer has: words shown struck through,
 * a block that was dropped, or anything in the original frame. Returns the rows it spans and
 * the selected text, or null for an ordinary selection of the revised README.
 */
export function removedSelection(root) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const a = hostOf(range.startContainer), b = hostOf(range.endContainer);
  if (a.closest('.frame-head, .note-holder') || b.closest('.frame-head, .note-holder')) return null;
  const old = (el) => el.closest('.frame.left, .x-del, .frame.right .blk.removed');
  const touchesDel = [...root.querySelectorAll('.frame.right .x-del, .frame.right .blk.removed')].some((d) => range.intersectsNode(d));
  if (!old(a) && !old(b) && !touchesDel) return null;
  const rowOf = (el) => el.closest('.frame-body > [data-row]');
  const ra = rowOf(a), rb = rowOf(b);
  if (!ra || !rb || ra.dataset.row === 'note' || rb.dataset.row === 'note') return null;
  // Both ends must be in the same frame.
  if (ra.closest('.frame') !== rb.closest('.frame')) return null;
  // In a changed block of the revised README, only the struck-through words are gone.
  const inDropped = a.closest('.frame.left, .frame.right .blk.removed');
  const parts = inDropped ? [range.toString()]
    : [...root.querySelectorAll('.frame.right .x-del')].filter((d) => range.intersectsNode(d)).map((d) => {
      const r = document.createRange();
      r.selectNodeContents(d);
      if (range.compareBoundaryPoints(Range.START_TO_START, r) > 0) r.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, r) < 0) r.setEnd(range.endContainer, range.endOffset);
      return r.toString();
    });
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  // Only the space next to dropped words: nothing to ask about, and not a revised selection either.
  if (!text) return { empty: true };
  return { from: Number(ra.dataset.row), to: Number(rb.dataset.row), text, side: ra.closest('.frame.left') ? 'left' : 'right', range: range.cloneRange() };
}

function renderedOffset(blk, container, offset) {
  const idx = indexOf(blk);
  const probe = document.createRange();
  probe.setStart(container, offset);
  for (const { node, start } of idx.nodes) {
    if (node === container) return start + offset;
    if (probe.comparePoint(node, 0) > 0) return start;
  }
  return idx.R.length;
}

/** Text picked in an unchanged block of the original frame, as the same words in the revised file. */
export function mirrorRange(root, range) {
  const la = hostOf(range.startContainer).closest('.frame.left .blk'), lb = hostOf(range.endContainer).closest('.frame.left .blk');
  if (!la || la !== lb || !la.classList.contains('same')) return null;
  const rb = root.querySelector(`.frame.right .frame-body > .blk[data-row="${la.dataset.row}"][data-start]`);
  if (!rb) return null;
  const x = renderedOffset(la, range.startContainer, range.startOffset), y = renderedOffset(la, range.endContainer, range.endOffset);
  const px = domPoint(indexOf(rb), x, true), py = domPoint(indexOf(rb), y, false);
  if (!px || !py) return null;
  const start = pointToSource(root, px[0], px[1], false), end = pointToSource(root, py[0], py[1], true);
  return start != null && end != null && end > start ? { start, end } : null;
}

function blockFor(root, offset, isEnd) {
  const blocks = revisedBlocks(root);
  const inside = (b) => {
    const s = Number(b.dataset.start), e = Number(b.dataset.end);
    return isEnd ? offset > s && offset <= e : offset >= s && offset < e;
  };
  return blocks.find(inside)
    || (isEnd ? [...blocks].reverse().find((b) => Number(b.dataset.end) <= offset) : blocks.find((b) => Number(b.dataset.start) >= offset));
}

/** A DOM Range over [start, end) of the revised file, for highlighting. */
export function domRange(root, start, end) {
  const a = blockFor(root, start, false), b = blockFor(root, end, true);
  if (!a || !b) return null;
  const ia = indexOf(a), ib = indexOf(b);
  const ra = renderedAt(ia, Math.max(0, start - Number(a.dataset.start)));
  const local = Math.min(end - Number(b.dataset.start), ib.s2r.length);
  let rb = -1;
  for (let j = local - 1; j >= 0; j--) if (ib.s2r[j] >= 0) { rb = ib.s2r[j] + 1; break; }
  const pa = domPoint(ia, ra, true), pb = rb >= 0 ? domPoint(ib, rb, false) : null;
  if (!pa || !pb) return null;
  const r = document.createRange();
  r.setStart(...pa); r.setEnd(...pb);
  return r.collapsed ? null : r;
}

/** The rendered block in the revised README that holds a file offset. */
export function blockAt(root, offset) {
  let best = null;
  for (const b of revisedBlocks(root)) { if (Number(b.dataset.start) <= offset) best = b; else break; }
  return best || revisedBlocks(root)[0] || null;
}

/** Put a comment right under a block, keeping the two frames lined up. Returns a remover. */
export function insertAfter(root, blk, el) {
  const holder = Object.assign(document.createElement('div'), { className: 'note-holder' });
  holder.dataset.row = 'note';
  holder.append(el);
  blk.after(holder);
  const twin = root.querySelector(`.frame.left .frame-body > [data-row="${blk.dataset.row}"]`);
  let spacer = null;
  if (twin) {
    spacer = Object.assign(document.createElement('div'), { className: 'note-holder spacer' });
    spacer.dataset.row = 'note';
    twin.after(spacer);
  }
  layout(root);
  return () => { holder.remove(); spacer?.remove(); layout(root); };
}
