// Renders aligned rows as reading text and maps DOM selections back to file offsets.

export function classify(text) {
  const out = new Map();
  let start = 0, fence = null;
  for (const line of text.split('\n')) {
    let cls = 'p', prefix = 0, m;
    if (fence) {
      if (new RegExp(`^\\s*${fence}`).test(line)) { cls = 'fence'; fence = null; } else cls = 'code';
    } else if ((m = /^\s*(```+|~~~+)/.exec(line))) { cls = 'fence'; fence = m[1][0] === '`' ? '```' : '~~~'; }
    else if (!line.trim()) cls = 'blank';
    else if ((m = /^(#{1,6})\s+/.exec(line))) { cls = `h${m[1].length}`; prefix = m[0].length; }
    else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) cls = 'hr';
    else if ((m = /^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/.exec(line))) { cls = 'li'; prefix = m[0].length; }
    else if ((m = /^\s*>\s?/.exec(line))) { cls = 'quote-line'; prefix = m[0].length; }
    else if (/^\s*\|/.test(line)) cls = 'table';
    else if (/^\s*</.test(line)) cls = 'html';
    out.set(start, { cls, prefix });
    start += line.length + 1;
  }
  return out;
}

function lineEl(info) {
  const el = document.createElement('div');
  el.className = `line ${info.cls}`;
  return el;
}

/** Append segments to a line, splitting off the Markdown prefix so it can be dimmed. */
function fill(el, segs, lineStart, prefix, mapped) {
  for (const seg of segs) {
    let { text, pos } = seg;
    while (text) {
      const inPrefix = pos < prefix;
      const take = inPrefix ? Math.min(text.length, prefix - pos) : text.length;
      const piece = text.slice(0, take);
      const tag = seg.mark === 'del' ? 'del' : seg.mark === 'ins' ? 'ins' : 'span';
      const span = document.createElement(tag);
      span.textContent = piece;
      if (inPrefix) span.classList.add('mk');
      if (mapped && seg.side === 'b') span.dataset.off = String(lineStart + pos);
      el.append(span);
      text = text.slice(take);
      pos += take;
    }
  }
  if (!segs.length || segs.every((s) => !s.text)) el.append(document.createTextNode(''));
}

export function renderRows(container, rows, mode, leftInfo, rightInfo) {
  const frag = document.createDocumentFragment();
  rows.forEach((row, i) => {
    if (mode === 'clean' && !row.right) return;
    const r = document.createElement('div');
    r.className = `row ${mode === 'clean' ? 'same' : row.kind}`;
    r.dataset.row = String(i);

    if (mode === 'split') {
      const left = document.createElement('div');
      left.className = 'cell left';
      if (row.left) {
        const info = leftInfo.get(row.left.start) || { cls: 'p', prefix: 0 };
        const el = lineEl(info);
        fill(el, info.cls === 'blank' ? [] : row.left.segs, row.left.start, info.prefix, false);
        left.append(el);
      }
      r.append(left);
    }

    const right = document.createElement('div');
    right.className = 'cell right';
    const side = row.right || row.left;
    const info = (row.right ? rightInfo.get(row.right.start) : leftInfo.get(row.left.start)) || { cls: 'p', prefix: 0 };
    const el = lineEl(info);
    if (row.right) el.dataset.start = String(row.right.start);
    let segs;
    if (mode === 'split') segs = row.right ? row.right.segs : [];
    else if (mode === 'clean') segs = row.right.segs.map((s) => ({ ...s, mark: null }));
    else segs = row.inline || side.segs;
    if (mode === 'split' && !row.right) { /* nothing on the right */ }
    else {
      el.classList.add('inline-line');
      fill(el, info.cls === 'blank' ? [] : segs, side.start, info.prefix, !!row.right || mode === 'inline');
      right.append(el);
    }
    r.append(right);
    frag.append(r);
  });
  container.replaceChildren(frag);
}

// ---- Selection <-> offsets -------------------------------------------------

function textNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out = [];
  while (walker.nextNode()) out.push(walker.currentNode);
  return out;
}

/** Offset in the revised file for a DOM point, or null when outside the revised text. */
function pointOffset(node, offset, isEnd) {
  if (node.nodeType !== Node.TEXT_NODE) {
    const child = node.childNodes[offset];
    const nodes = textNodes(child || node);
    if (child && nodes.length) { node = nodes[0]; offset = 0; }
    else if (nodes.length) { node = nodes[nodes.length - 1]; offset = node.length; }
    else return null;
  }
  const span = node.parentElement;
  if (span?.dataset.off != null) return Number(span.dataset.off) + offset;
  // Inside a deletion or a dimmed prefix: snap to the nearest mapped text.
  const line = span?.closest('.line');
  if (!line) return null;
  const mapped = [...line.querySelectorAll('[data-off]')];
  if (!mapped.length) return line.dataset.start != null ? Number(line.dataset.start) : null;
  const after = mapped.find((m) => span.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (!isEnd && after) return Number(after.dataset.off);
  const before = mapped.reverse().find((m) => span.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_PRECEDING);
  if (before) return Number(before.dataset.off) + before.textContent.length;
  return Number((after || mapped[0]).dataset.off);
}

export function selectionRange(root) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  // Ignore selections made in the original column.
  const startCell = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement).closest('.cell');
  if (startCell?.classList.contains('left')) return null;
  const start = pointOffset(range.startContainer, range.startOffset, false);
  const end = pointOffset(range.endContainer, range.endOffset, true);
  if (start == null || end == null || end <= start) return null;
  return { start, end, rect: range.getBoundingClientRect() };
}

/** A DOM Range covering [start, end) of the revised text, for highlighting. */
export function domRange(root, start, end) {
  const spans = [...root.querySelectorAll('[data-off]')];
  const find = (off, isEnd) => {
    for (const s of spans) {
      const a = Number(s.dataset.off), b = a + s.textContent.length;
      if (off >= a && (isEnd ? off <= b : off < b)) return [s.firstChild, off - a];
    }
    return null;
  };
  const a = find(start, false), b = find(end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a[0], a[1]);
  r.setEnd(b[0], b[1]);
  return r;
}

/** The row element holding a file offset in the revised text. */
export function rowAt(root, offset) {
  let best = null;
  for (const line of root.querySelectorAll('.cell.right .line[data-start]')) {
    if (Number(line.dataset.start) <= offset) best = line; else break;
  }
  return best?.closest('.row') || null;
}
