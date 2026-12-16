import test from 'node:test';
import assert from 'node:assert/strict';
import { publishResult, SUGGESTION_BRANCH } from '../src/publish.js';

// A tiny stand-in for the GitHub REST API.
function fakeGitHub({ branch = false, conflicts = 0 } = {}) {
  const calls = [];
  const files = {};
  const fetchFn = async (url, { method, body }) => {
    const path = new URL(url).pathname.replace('/repos/o/r', '');
    calls.push(`${method} ${path}`);
    const data = body ? JSON.parse(body) : null;
    const reply = (status, json) => ({ status, json: async () => json });
    if (path === `/git/ref/heads/${SUGGESTION_BRANCH}`) return branch ? reply(200, {}) : reply(404, {});
    if (path === '/git/blobs') return reply(201, { sha: 'b1' });
    if (path === '/git/trees') return reply(201, { sha: 't1' });
    if (path === '/git/commits') { assert.deepEqual(data.parents, []); return reply(201, { sha: 'c1' }); }
    if (path === '/git/refs') { branch = true; return reply(201, {}); }
    if (path.startsWith('/contents/')) {
      if (conflicts-- > 0) return reply(409, {});
      assert.equal(data.branch, SUGGESTION_BRANCH);
      files[path] = JSON.parse(Buffer.from(data.content, 'base64').toString());
      return reply(201, { ok: true });
    }
    return reply(500, {});
  };
  return { fetchFn, calls, files };
}

test('creates an orphan branch the first time, then stores the answer', async () => {
  const gh = fakeGitHub();
  await publishResult({ repo: 'o/r', token: 't', requestId: 'abc123-x', result: { suggestion: 'Hi', why: '' }, fetchFn: gh.fetchFn });
  assert.deepEqual(gh.calls.slice(0, 5), [`GET /git/ref/heads/${SUGGESTION_BRANCH}`, 'POST /git/blobs', 'POST /git/trees', 'POST /git/commits', 'POST /git/refs']);
  assert.equal(gh.files['/contents/abc123-x.json'].suggestion, 'Hi');
});

test('retries a write conflict and rejects bad ids', async () => {
  const gh = fakeGitHub({ branch: true, conflicts: 1 });
  await publishResult({ repo: 'o/r', token: 't', requestId: 'abc123-y', result: { error: 'no key' }, fetchFn: gh.fetchFn });
  assert.equal(gh.files['/contents/abc123-y.json'].error, 'no key');
  await assert.rejects(publishResult({ repo: 'o/r', token: 't', requestId: '../x', result: {}, fetchFn: gh.fetchFn }), /Bad request id/);
});
