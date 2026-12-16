import test from 'node:test';
import assert from 'node:assert/strict';
import { hunks, transport } from '../app/js/core/edit.js';

test('hunks describe the change from one string to another', () => {
  assert.deepEqual(hunks('a quick fox', 'a fox'), [[2, 8, '']]);
  assert.deepEqual(hunks('abc', 'abXc'), [[2, 2, 'X']]);
  assert.deepEqual(hunks('same', 'same'), []);
});

test('a text edit keeps the source formatting around it', () => {
  // The serialiser writes *em* and **bold**; the README uses _em_ and __bold__.
  const src = 'A __robust__ queue for _Node.js_ apps.';
  const before = 'A **robust** queue for *Node.js* apps.';
  assert.equal(transport(before, 'A **robust** job queue for *Node.js* apps.', src), 'A __robust__ job queue for _Node.js_ apps.');
  assert.equal(transport(before, 'A queue for *Node.js* apps.', src), 'A queue for _Node.js_ apps.');
  assert.equal(transport(before, 'A **robust** queue for *Node.js* and Bun.', src), 'A __robust__ queue for _Node.js_ and Bun.');
});

test('links, reference links and line breaks in the source survive', () => {
  const src = 'See [the docs][docs] for\nmore, seamlessly.';
  const before = 'See [the docs](https://x.dev/docs) for\nmore, seamlessly.';
  assert.equal(transport(before, 'See [the docs](https://x.dev/docs) for\nmore.', src), 'See [the docs][docs] for\nmore.');
});

test('list items and headings', () => {
  const src = '* one\n* two seamlessly\n* three';
  const before = '- one\n- two seamlessly\n- three';
  assert.equal(transport(before, '- one\n- two\n- three\n- four', src), '* one\n* two\n* three\n- four');
  assert.equal(transport('## Why use it', '## Why tidyq', '## Why use it'), '## Why tidyq');
});

test('when the serialisation matches the source exactly, the result is the new text', () => {
  assert.equal(transport('a b', 'a c', 'a b'), 'a c');
  assert.equal(transport('x', 'x', 'anything'), 'anything');
});
