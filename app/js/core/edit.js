// Direct editing of one rendered block.
// The edited block is written back as Markdown in two steps: the block's DOM is serialised
// before and after the edit, and only the difference between those two is carried over to
// the block's real Markdown. Untouched text keeps its exact source formatting.
// Pure ES module: runs in the browser and in Node tests.
import { diffSeq } from './diff.js';

const LIMIT = 20000; // Above this many characters, fall back to a prefix/suffix comparison.

/** Character alignment of `a` to `b`: m[i] is the index in b matched with a[i], or -1. */
function matchChars(a, b) {
  const m = new Int32Array(a.length).fill(-1);
  if (a.length + b.length <= LIMIT) {
    for (const op of diffSeq(a.split(''), b.split(''))) if (op.t === 'eq') m[op.a] = op.b;
    return m;
  }
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) { m[p] = p; p++; }
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) { m[a.length - 1 - s] = b.length - 1 - s; s++; }
  return m;
}

/** Edits turning `a` into `b`, as [start, end, text] on `a`, in order. */
export function hunks(a, b) {
  const out = [];
  if (a.length + b.length > LIMIT) {
    let p = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    let s = 0;
    while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    if (p < a.length - s || p < b.length - s) out.push([p, a.length - s, b.slice(p, b.length - s)]);
    return out;
  }
  let cur = null, x = 0;
  for (const op of diffSeq(a.split(''), b.split(''))) {
    if (op.t === 'eq') { if (cur) { out.push(cur); cur = null; } x = op.a + 1; continue; }
    if (!cur) cur = [x, x, ''];
    if (op.t === 'del') { cur[1] = op.a + 1; x = op.a + 1; } else cur[2] += b[op.b];
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Carry the change from `before` to `after` (two serialisations of the same block) over to
 * `source`, the block's Markdown. Returns the new Markdown.
 */
export function transport(before, after, source) {
  if (before === after) return source;
  if (before === source) return after;
  const m = matchChars(before, source);
  const lastBefore = (i) => { for (let k = i - 1; k >= 0; k--) if (m[k] >= 0) return m[k] + 1; return 0; };
  const firstFrom = (i) => { for (let k = i; k < m.length; k++) if (m[k] >= 0) return m[k]; return source.length; };
  const edits = hunks(before, after).map(([a, b, text]) => {
    let s, e;
    if (a === b) {
      s = e = a > 0 && m[a - 1] >= 0 ? m[a - 1] + 1 : a < m.length && m[a] >= 0 ? m[a] : lastBefore(a);
    } else {
      s = m[a] >= 0 ? m[a] : lastBefore(a);
      e = m[b - 1] >= 0 ? m[b - 1] + 1 : firstFrom(b);
      if (e < s) e = s;
    }
    return [s, e, text];
  });
  let out = source;
  for (const [s, e, text] of edits.reverse()) out = out.slice(0, s) + text + out.slice(e);
  return out;
}

// ---- DOM -> Markdown ------------------------------------------------------------
// Covers what GitHub renders from paragraphs, headings, lists and quotes, plus what a
// browser's contenteditable adds (div, br, b, i). Tables, code blocks and raw HTML are
// edited as Markdown instead.

const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|HR|TABLE)$/;

function escapeText(s) {
  return s.replace(/\u00a0/g, ' ').replace(/([\\`*[\]<])/g, '\\$1').replace(/(^|\W)_|_(?=\W|$)/g, (m) => m.replace('_', '\\_'));
}

function inline(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { out += escapeText(n.data); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.nodeName;
    const inner = () => inline(n);
    if (tag === 'STRONG' || tag === 'B') out += wrapMark('**', inner());
    else if (tag === 'EM' || tag === 'I') out += wrapMark('*', inner());
    else if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') out += n.classList?.contains('x-del') ? '' : wrapMark('~~', inner());
    else if (tag === 'CODE') { const t = n.textContent.replace(/\u00a0/g, ' '); const f = t.includes('`') ? '``' : '`'; out += t ? `${f}${t}${f}` : ''; }
    else if (tag === 'A') { const t = inner(); out += t ? `[${t}](${n.getAttribute('data-md-href') || n.getAttribute('href') || ''})` : ''; }
    else if (tag === 'IMG') out += `![${n.getAttribute('alt') || ''}](${n.getAttribute('data-md-src') || n.getAttribute('src') || ''})`;
    else if (tag === 'BR') out += n.nextSibling ? '  \n' : '';
    else if (tag === 'INPUT') continue;
    else if (BLOCK.test(tag)) out += inline(n);
    else out += inner();
  }
  return out;
}

// Keep spaces outside the markers, or `** word**` would not render as bold.
function wrapMark(mark, text) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : text;
}

function list(node, indent) {
  const ordered = node.nodeName === 'OL';
  let n = Number(node.getAttribute('start') || 1);
  const items = [];
  for (const li of node.children) {
    if (li.nodeName !== 'LI') continue;
    const marker = ordered ? `${n++}. ` : '- ';
    const pad = ' '.repeat(marker.length);
    const box = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
    const parts = [];
    let run = null;
    for (const c of li.childNodes) {
      if (c.nodeType === 1 && (c.nodeName === 'UL' || c.nodeName === 'OL')) { run = null; parts.push({ nested: list(c, '') }); continue; }
      if (c.nodeType === 1 && BLOCK.test(c.nodeName)) { run = null; parts.push({ text: inline(c) }); continue; }
      if (!run) { run = { text: '' }; parts.push(run); }
      const holder = { childNodes: [c] };
      run.text += inline(holder);
    }
    const texts = parts.filter((p) => p.text !== undefined && p.text.trim());
    let first = (texts[0]?.text || '').trim();
    if (box) first = `[${box.checked || box.hasAttribute('checked') ? 'x' : ' '}] ${first}`;
    let item = marker + first;
    for (const p of parts) {
      if (p === texts[0]) continue;
      if (p.nested) item += `\n${p.nested.split('\n').map((l) => (l ? pad + l : l)).join('\n')}`;
      else if (p.text.trim()) item += `\n\n${pad}${p.text.trim()}`;
    }
    items.push(item);
  }
  return items.map((i) => indent + i).join('\n');
}

function block(node) {
  const tag = node.nodeName;
  if (/^H[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${inline(node).trim()}`;
  if (tag === 'UL' || tag === 'OL') return list(node, '');
  if (tag === 'BLOCKQUOTE') return blocks(node).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
  if (tag === 'HR') return '---';
  if (tag === 'PRE') return `\`\`\`\n${node.textContent.replace(/\n$/, '')}\n\`\`\``;
  return inline(node).replace(/^[ \t]+|[ \t]+$/g, '');
}

/** Markdown for the children of a rendered block. */
export function blocks(root) {
  const out = [];
  let run = null;
  for (const n of root.childNodes) {
    if (n.nodeType === 1 && BLOCK.test(n.nodeName)) { run = null; const t = block(n); if (t.trim()) out.push(t); continue; }
    if (n.nodeType === 3 && !n.data.trim() && !run) continue;
    if (!run) { run = { childNodes: [] }; out.push(run); }
    run.childNodes.push(n);
  }
  return out.map((p) => (typeof p === 'string' ? p : inline(p).trim())).filter(Boolean).join('\n\n');
}

/** Block types that can be edited in place; the rest open as Markdown. */
export const RICH = new Set(['paragraph', 'heading', 'list', 'blockquote']);
