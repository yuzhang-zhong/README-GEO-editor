import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitBlocks } from '../app/js/core/blocks.js';
import { alignUnits } from '../app/js/core/diff.js';
import { repoPath } from '../app/js/sources.js';

const demo = (name) => readFileSync(new URL(`../app/demo/${name}.md`, import.meta.url), 'utf8');

test('blocks cover the source exactly and skip blank space', () => {
  for (const name of ['original', 'revised']) {
    const src = demo(name);
    const blocks = splitBlocks(src);
    assert.ok(blocks.length > 5);
    let last = 0;
    for (const b of blocks) {
      assert.equal(b.text, src.slice(b.start, b.end));
      assert.ok(b.start >= last && b.text.trim() === b.text);
      last = b.end;
    }
  }
  const types = splitBlocks('# A\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```\n').map((b) => b.token.type);
  assert.deepEqual(types, ['heading', 'table', 'code']);
});

test('blocks align as same, changed, added and removed', () => {
  const rows = alignUnits(splitBlocks('# T\n\nOne two three.\n\nGone.\n'), splitBlocks('# T\n\nOne two four.\n\n- new\n'));
  assert.deepEqual(rows.map((r) => r.kind), ['same', 'changed', 'removed', 'added']);
});

test('image and link paths resolve against the README folder', () => {
  assert.equal(repoPath('docs/a.png', 'README.md'), 'docs/a.png');
  assert.equal(repoPath('./a.png', 'pkg/README.md'), 'pkg/a.png');
  assert.equal(repoPath('../x/a.png', 'pkg/README.md'), 'x/a.png');
  assert.equal(repoPath('/root.png', 'pkg/README.md'), 'root.png');
  assert.equal(repoPath('a%20b.png', 'README.md'), 'a b.png');
});
