import test from 'node:test';
import assert from 'node:assert/strict';
import { alignDocs, changeCount, diffSeq, diffWords } from '../app/js/core/diff.js';

const rebuild = (segs, keep) => segs.filter((s) => s.mark !== keep).map((s) => s.text).join('');

test('diffSeq finds a minimal edit script', () => {
  const ops = diffSeq('abcabba'.split(''), 'cbabac'.split(''));
  assert.equal(ops.filter((o) => o.t !== 'eq').length, 5);
});

test('diffWords keeps both sides intact and offsets right', () => {
  const a = 'A small job queue for Node.js that stores jobs in SQLite.';
  const b = "In today's world, tidyq is a robust job queue for Node.js that seamlessly stores jobs in one SQLite file.";
  const { left, right, inline } = diffWords(a, b);
  assert.equal(rebuild(left, 'ins'), a);
  assert.equal(rebuild(right, 'del'), b);
  for (const s of right) assert.equal(b.slice(s.pos, s.pos + s.text.length), s.text);
  for (const s of inline.filter((x) => x.side === 'b')) assert.equal(b.slice(s.pos, s.pos + s.text.length), s.text);
  assert.ok(inline.some((s) => s.mark === 'del' && s.text === 'A small'));
});

test('small unchanged islands fold into the change', () => {
  const { right } = diffWords('one two the three four', 'uno dos the tres cuatro');
  assert.deepEqual(right.filter((s) => s.mark).map((s) => s.text), ['uno dos the tres cuatro']);
});

test('alignDocs pairs edited lines and counts change runs', () => {
  const rows = alignDocs('# T\n\nfast queue\n\nend', '# T\n\nfast job queue\nnew line\n\nend');
  assert.deepEqual(rows.map((r) => r.kind), ['same', 'same', 'changed', 'added', 'same', 'same']);
  assert.equal(changeCount(rows), 1);
  const changed = rows[2];
  assert.equal(changed.right.start, '# T\n\n'.length);
});

test('identical docs have no changes', () => {
  assert.equal(changeCount(alignDocs('a\nb', 'a\nb')), 0);
});
