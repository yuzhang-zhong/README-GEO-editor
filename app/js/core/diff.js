// Myers diff, plus a line-then-word comparison used by both views.
// Pure ES module: runs in the browser and in Node tests.

export function diffSeq(a, b, eq = (x, y) => x === y) {
  const n = a.length, m = b.length, max = n + m;
  if (max === 0) return [];
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]))
        ? v[off + k + 1]
        : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && eq(a[x], b[y])) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = true; break; }
    }
  }
  // Walk back through the trace to recover the edit script.
  const ops = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d];
    const k = x - y;
    const prevK = (k === -d || (k !== d && vv[off + k - 1] < vv[off + k + 1])) ? k + 1 : k - 1;
    const prevX = vv[off + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push({ t: 'eq', a: x - 1, b: y - 1 }); x--; y--; }
    if (d > 0) {
      if (x === prevX) ops.push({ t: 'ins', b: y - 1 }); else ops.push({ t: 'del', a: x - 1 });
      x = prevX; y = prevY;
    }
  }
  return ops.reverse();
}

const WORD = /\s+|[\p{L}\p{N}_'’-]+|[^\s\p{L}\p{N}_]/gu;
export const tokenize = (s) => s.match(WORD) || [];

/**
 * Word-level segments for one changed line pair.
 * Each segment: { text, mark: null|'del'|'ins', pos, side } where pos is the offset in its own line.
 * `inline` interleaves both sides in reading order for the track-changes view.
 * Short unchanged islands inside a rewrite ("is a", "the") are folded into the change,
 * so a rewritten clause reads as one block instead of confetti.
 */
export function diffWords(before, after) {
  const a = tokenize(before), b = tokenize(after);
  const runs = [];
  for (const op of diffSeq(a, b)) {
    const t = op.t === 'eq' ? 'eq' : 'chg';
    let run = runs[runs.length - 1];
    if (!run || run.t !== t) runs.push((run = { t, a: [], b: [] }));
    if (op.t !== 'ins') run.a.push(a[op.a]);
    if (op.t !== 'del') run.b.push(b[op.b]);
  }
  // Fold small equal islands between two changes.
  for (let i = 1; i < runs.length - 1; i++) {
    const r = runs[i];
    if (r.t !== 'eq' || runs[i - 1].t !== 'chg' || runs[i + 1].t !== 'chg') continue;
    const words = r.a.filter((x) => /\S/.test(x)).length;
    if (words <= 1 && r.a.join('').length <= 5) {
      const prev = runs[i - 1], next = runs[i + 1];
      prev.a.push(...r.a, ...next.a); prev.b.push(...r.b, ...next.b);
      runs.splice(i, 2); i--;
    }
  }
  const left = [], right = [], inline = [];
  let pa = 0, pb = 0;
  for (const r of runs) {
    const ta = r.a.join(''), tb = r.b.join('');
    if (r.t === 'eq') {
      left.push({ text: ta, mark: null, pos: pa, side: 'a' });
      right.push({ text: tb, mark: null, pos: pb, side: 'b' });
      inline.push({ text: tb, mark: null, pos: pb, side: 'b' });
    } else {
      // Keep edge whitespace out of the marks. Inline shows only the deleted words.
      const [lead, core] = edges(ta);
      if (ta) pushTrimmed(left, ta, 'del', pa, 'a');
      if (tb) pushTrimmed(right, tb, 'ins', pb, 'b');
      if (core) inline.push({ text: core, mark: 'del', pos: pa + lead, side: 'a' });
      if (tb) pushTrimmed(inline, tb, 'ins', pb, 'b');
    }
    pa += ta.length; pb += tb.length;
  }
  return { left: merge(left), right: merge(right), inline: merge(inline) };
}

function edges(t) {
  const lead = t.length - t.trimStart().length;
  return [lead, t.trim()];
}

function pushTrimmed(arr, text, mark, pos, side) {
  const lead = text.length - text.trimStart().length;
  const core = text.trim();
  const tail = text.length - lead - core.length;
  if (lead) arr.push({ text: text.slice(0, lead), mark: null, pos, side });
  if (core) arr.push({ text: core, mark, pos: pos + lead, side });
  if (tail) arr.push({ text: text.slice(lead + core.length), mark: null, pos: pos + lead + core.length, side });
}

function merge(segs) {
  const out = [];
  for (const s of segs) {
    if (!s.text) continue;
    const last = out[out.length - 1];
    if (last && last.mark === s.mark && last.side === s.side && last.pos + last.text.length === s.pos) last.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

/** Split text into lines while keeping each line's start offset in the source. */
export function lines(text) {
  const out = [];
  let start = 0;
  for (const part of text.split('\n')) { out.push({ text: part, start }); start += part.length + 1; }
  return out;
}

/**
 * Align original and revised text into rows for side-by-side and inline views.
 * Row: { kind: 'same'|'changed'|'added'|'removed', left, right }
 *   left/right: { text, start, segs: [{ text, mark }] } or null
 */
export function alignDocs(original, revised) {
  return alignUnits(lines(original), lines(revised));
}

/** Align two lists of `{ text, start }` units (lines or Markdown blocks) the same way. */
export function alignUnits(A, B) {
  const ops = diffSeq(A.map((l) => l.text), B.map((l) => l.text));
  const rows = [];
  let dels = [], inss = [];
  const flush = () => {
    const pairs = Math.min(dels.length, inss.length);
    // Pair a removed line with an added one only when they still share words.
    for (let i = 0; i < pairs; i++) {
      const l = dels[i], r = inss[i];
      if (similar(l.text, r.text)) {
        const { left, right, inline } = diffWords(l.text, r.text);
        rows.push({ kind: 'changed', left: { ...l, segs: left }, right: { ...r, segs: right }, inline });
      } else {
        rows.push({ kind: 'removed', left: { ...l, segs: [{ text: l.text, mark: 'del', pos: 0, side: 'a' }] }, right: null });
        rows.push({ kind: 'added', left: null, right: { ...r, segs: [{ text: r.text, mark: 'ins', pos: 0, side: 'b' }] } });
      }
    }
    for (const l of dels.slice(pairs)) rows.push({ kind: 'removed', left: { ...l, segs: [{ text: l.text, mark: 'del', pos: 0, side: 'a' }] }, right: null });
    for (const r of inss.slice(pairs)) rows.push({ kind: 'added', left: null, right: { ...r, segs: [{ text: r.text, mark: 'ins', pos: 0, side: 'b' }] } });
    dels = []; inss = [];
  };
  for (const op of ops) {
    if (op.t === 'eq') {
      flush();
      const l = A[op.a], r = B[op.b];
      rows.push({ kind: 'same', left: { ...l, segs: [{ text: l.text, mark: null, pos: 0, side: 'a' }] }, right: { ...r, segs: [{ text: r.text, mark: null, pos: 0, side: 'b' }] } });
    } else if (op.t === 'del') dels.push(A[op.a]);
    else inss.push(B[op.b]);
  }
  flush();
  return rows;
}

function similar(a, b) {
  if (!a.trim() || !b.trim()) return false;
  const wa = new Set(tokenize(a.toLowerCase()).filter((w) => /\p{L}|\p{N}/u.test(w)));
  const wb = tokenize(b.toLowerCase()).filter((w) => /\p{L}|\p{N}/u.test(w));
  if (!wa.size || !wb.length) return false;
  const shared = wb.filter((w) => wa.has(w)).length;
  return shared / Math.max(wa.size, wb.length) >= 0.3;
}

/** Count changed rows, for the one-line summary. */
export function changeCount(rows) {
  let n = 0, inRun = false;
  for (const r of rows) {
    const changed = r.kind !== 'same';
    if (changed && !inRun) n++;
    inRun = changed;
  }
  return n;
}

/** Paragraph-level blocks with offsets; a fenced code block stays one block. */
export function paragraphs(text) {
  const out = [];
  const re = /(?:^|\n)(```[\s\S]*?\n```[^\n]*|(?:(?!```)[^\n]+(?:\n|$))+)/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[1].replace(/\n+$/, '');
    if (!raw.trim()) continue;
    out.push({ text: raw, start: m.index + (m[0].length - m[1].length) });
  }
  return out;
}

/** Where the revised README differs from the original, as before/after pairs in reading order. */
export function differences(original, revised) {
  const rows = alignUnits(paragraphs(original), paragraphs(revised));
  const out = [];
  let cur = null, prev = '';
  for (const r of rows) {
    if (r.kind === 'same') { cur = null; prev = r.right.text; continue; }
    if (!cur) out.push((cur = { before: [], after: [], prev }));
    if (r.left) cur.before.push(r.left.text);
    if (r.right) { cur.after.push(r.right.text); prev = r.right.text; }
  }
  // `prev` is the revised paragraph just above, where text the rewrite dropped would go back.
  return out.map((d) => ({ before: d.before.join('\n\n'), after: d.after.join('\n\n'), prev: d.prev }));
}
