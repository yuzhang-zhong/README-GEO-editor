import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFile } from '../src/local-file.js';
import { createBridge } from '../src/server.js';

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'rge-repo-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  writeFileSync(join(dir, 'README.md'), '# demo\n\nA small queue.\n');
  git('add', '.');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  writeFileSync(join(dir, 'README.md'), '# demo\n\nA robust, seamless queue.\n');
  return join(dir, 'README.md');
}

async function start(opts) {
  const server = createBridge(opts);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, body, headers = {}) => {
    const r = await fetch(base + path, body === undefined ? { headers } : { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: r.status, headers: r.headers, data: await r.json().catch(() => null) };
  };
  return { server, base, call };
}

test('original is the committed README, current is the file on disk', async () => {
  const path = repo();
  const { server, call } = await start({ file: new LocalFile(path) });
  try {
    const { data } = await call('/api/file');
    assert.equal(data.original, '# demo\n\nA small queue.\n');
    assert.equal(data.current, '# demo\n\nA robust, seamless queue.\n');
    assert.equal(data.originalLabel, 'HEAD');
  } finally { server.closeAllConnections(); server.close(); }
});

test('apply writes only the checked range, undo restores it', async () => {
  const path = repo();
  const { server, call } = await start({ file: new LocalFile(path) });
  try {
    const text = readFileSync(path, 'utf8');
    const start = text.indexOf('A robust'), end = text.indexOf('.\n', start);
    const stale = await call('/api/apply', { start, end, expected: 'something else', replacement: 'x' });
    assert.equal(stale.status, 409);
    const ok = await call('/api/apply', { start, end, expected: text.slice(start, end), replacement: 'A small job queue' });
    assert.equal(ok.status, 200);
    assert.equal(readFileSync(path, 'utf8'), '# demo\n\nA small job queue.\n');
    assert.equal(ok.data.canUndo, true);
    const undone = await call('/api/undo', {});
    assert.equal(undone.status, 200);
    assert.equal(readFileSync(path, 'utf8'), text);
    assert.equal((await call('/api/undo', {})).status, 400);
  } finally { server.closeAllConnections(); server.close(); }
});

test('undo refuses when the file was edited elsewhere', async () => {
  const path = repo();
  const file = new LocalFile(path);
  const text = file.read();
  file.apply({ start: 0, end: 6, expected: '# demo', replacement: '# Demo' });
  writeFileSync(path, 'someone else\n');
  assert.throws(() => file.undo(), /edited elsewhere/);
});

test('only the hosted editor and localhost may call the bridge', async () => {
  const { server, call } = await start({ suggestFn: async (b) => ({ suggestion: b.selection.toUpperCase(), why: '' }) });
  try {
    const body = { selection: 'hi', backend: 'mock' };
    assert.equal((await call('/api/suggest', body, { Origin: 'https://evil.example' })).status, 403);
    const ok = await call('/api/suggest', body, { Origin: 'https://yuzhang-zhong.github.io' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.suggestion, 'HI');
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://yuzhang-zhong.github.io');
    assert.equal(ok.headers.get('access-control-allow-private-network'), 'true');
    assert.equal((await call('/api/file')).status, 404);
  } finally { server.closeAllConnections(); server.close(); }
});

test('the bridge serves the editor itself', async () => {
  const { server, base } = await start({});
  try {
    const r = await fetch(`${base}/`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /README GEO editor/);
    assert.equal((await fetch(`${base}/../package.json`)).status, 404);
  } finally { server.closeAllConnections(); server.close(); }
});

test('assets: only images inside the README folder', async () => {
  const path = repo();
  const dir = path.slice(0, -'README.md'.length);
  writeFileSync(join(dir, 'logo.png'), 'PNG');
  const { server, base } = await start({ file: new LocalFile(path) });
  try {
    const ok = await fetch(`${base}/api/asset?path=logo.png`);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'image/png');
    assert.match(ok.headers.get('content-security-policy'), /sandbox/);
    assert.equal(await ok.text(), 'PNG');
    for (const bad of ['README.md', '../../etc/passwd', '/etc/hosts', 'missing.png']) {
      assert.equal((await fetch(`${base}/api/asset?path=${encodeURIComponent(bad)}`)).status, 404, bad);
    }
  } finally { server.close(); }
});
