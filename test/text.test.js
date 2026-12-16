import test from 'node:test';
import assert from 'node:assert/strict';
import { snapToWords, base64ToUtf8, contextFor, trimRange, utf8ToBase64 } from '../app/js/core/text.js';

test('base64 round-trips UTF-8', () => {
  const s = 'README — 中文 ✓ emoji 🚀';
  assert.equal(base64ToUtf8(utf8ToBase64(s)), s);
  assert.equal(utf8ToBase64('hé'), Buffer.from('hé').toString('base64'));
});

test('trimRange drops edge whitespace', () => {
  assert.deepEqual(trimRange('  hi there ', 0, 11), [2, 10]);
});

test('contextFor finds title, heading path and paragraph', () => {
  const doc = '# tidyq\n\nIntro.\n\n## Usage\n\n```\n# not a heading\n```\n\nJobs survive restarts. Retries too.\n\n## License';
  const start = doc.indexOf('Retries');
  const ctx = contextFor(doc, start, start + 7);
  assert.equal(ctx.title, 'tidyq');
  assert.equal(ctx.heading, 'tidyq › Usage');
  assert.equal(ctx.paragraph, 'Jobs survive restarts. Retries too.');
});

test('snapToWords widens a cut word and leaves Chinese alone', () => {
  const t = 'In a fast-paced development landscape.';
  const i = t.indexOf('development');
  assert.deepEqual(snapToWords(t, i + 2, i + 7), [i, i + 'development'.length]);
  assert.equal(t.slice(...snapToWords(t, 0, 7)), 'In a fast-paced');
  assert.deepEqual(snapToWords('这是一个很长的句子', 2, 4), [2, 4]);
});
