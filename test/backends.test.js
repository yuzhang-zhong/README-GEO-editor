import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPrompt, differences } from '../src/prompt.js';
import { parseSuggestion } from '../src/parse.js';
import { listBackends, suggest } from '../src/backends/index.js';

// Fake CLIs that record how they were called and answer like the real ones.
function fakeBin() {
  const dir = mkdtempSync(join(tmpdir(), 'rge-bin-'));
  const log = join(dir, 'calls.log');
  const node = process.execPath;
  const script = (body) => `#!${node}\nconst fs=require('fs');let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{${body}});\n`;
  const write = (name, body) => { const p = join(dir, name); writeFileSync(p, script(body)); chmodSync(p, 0o755); };
  write('claude', `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({bin:'claude',argv:process.argv.slice(2),input})+'\\n'); process.stdout.write('<suggestion>From Claude.</suggestion>\\n<why>Shorter.</why>');`);
  write('codex', `const a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({bin:'codex',argv:a,input})+'\\n'); fs.writeFileSync(a[a.indexOf('-o')+1], '<suggestion>From Codex.</suggestion>'); process.stdout.write('progress noise');`);
  write('copilot', `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({bin:'copilot',argv:process.argv.slice(2),input})+'\\n'); process.stdout.write('\\x60\\x60\\x60\\nFrom Copilot.\\n\\x60\\x60\\x60\\n');`);
  write('broken', `process.stderr.write('not signed in'); process.exit(3);`);
  return { env: { ...process.env, PATH: dir }, log, dir };
}

const request = { selection: 'A robust, seamless queue.', note: 'less salesy', paragraph: 'A robust, seamless queue. More.', heading: 'tidyq', title: 'tidyq' };

test('prompt carries the selection, note and context', () => {
  const p = buildPrompt(request);
  for (const part of ['A robust, seamless queue.', 'less salesy', 'Section: tidyq', '<suggestion>']) assert.ok(p.includes(part), part);
  assert.throws(() => buildPrompt({ selection: ' ' }));
});

test('parser handles tags, fences and empty output', () => {
  assert.deepEqual(parseSuggestion('x <suggestion>\nHi.\n</suggestion> <why> ok </why>'), { suggestion: 'Hi.', why: 'ok' });
  assert.equal(parseSuggestion('```md\nPlain.\n```').suggestion, 'Plain.');
  assert.throws(() => parseSuggestion('   '));
});

test('each backend runs its CLI with safe flags and the prompt', async () => {
  const { env, log } = fakeBin();
  assert.deepEqual(listBackends(env).filter((b) => b.available).map((b) => b.id), ['claude-code', 'codex', 'copilot']);

  assert.deepEqual(await suggest(request, { backend: 'claude-code', env }), { suggestion: 'From Claude.', why: 'Shorter.', backend: 'claude-code' });
  assert.equal((await suggest(request, { backend: 'codex', env })).suggestion, 'From Codex.');
  assert.equal((await suggest(request, { backend: 'copilot', env })).suggestion, 'From Copilot.');

  const calls = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const claude = calls.find((c) => c.bin === 'claude');
  assert.deepEqual(claude.argv.slice(0, 5), ['-p', '--output-format', 'text', '--tools', '']);
  assert.ok(claude.input.includes('less salesy'));
  const codex = calls.find((c) => c.bin === 'codex');
  assert.equal(codex.argv[0], 'exec');
  assert.ok(codex.argv.includes('read-only') && codex.argv.at(-1) === '-');
  assert.ok(codex.input.includes('A robust, seamless queue.'));
  const copilot = calls.find((c) => c.bin === 'copilot');
  assert.equal(copilot.argv[0], '-p');
  assert.ok(copilot.argv[1].includes('less salesy'));
  assert.ok(!copilot.argv.some((a) => a.startsWith('--allow')));
});

test('a failing CLI surfaces its error', async () => {
  const { env } = fakeBin();
  await assert.rejects(suggest(request, { backend: 'claude-code', env: { ...env, READMEGEO_CLAUDE_BIN: 'broken' } }), /not signed in/);
  await assert.rejects(suggest(request, { backend: 'nope', env }), /Unknown backend/);
});

test('custom command backend reads stdin and prints the answer', async () => {
  const { env } = fakeBin();
  const r = await suggest(request, { backend: 'command', env: { ...env, READMEGEO_COMMAND: 'claude --whatever' } });
  assert.equal(r.suggestion, 'From Claude.');
});

test('mock backend strips filler', async () => {
  const r = await suggest({ selection: "In today's world, a robust queue that seamlessly runs jobs." }, { backend: 'mock' });
  assert.equal(r.suggestion, 'A queue that runs jobs.');
});

test('a model picked in the editor overrides the backend default for one request', async () => {
  const { envFor } = await import('../src/backends/index.js');
  const env = { PATH: '/bin', READMEGEO_CLAUDE_MODEL: 'a' };
  assert.equal(envFor('claude-code', '', env), env);
  assert.equal(envFor('claude-code', 'claude-sonnet-4-5', env).READMEGEO_CLAUDE_MODEL, 'claude-sonnet-4-5');
  assert.equal(envFor('codex', 'gpt-5.1-codex', env).READMEGEO_CODEX_MODEL, 'gpt-5.1-codex');
  assert.throws(() => envFor('claude-code', '--dangerously-skip-permissions', env), /not a model name/);
  assert.throws(() => envFor('claude-code', 'a; rm -rf /', env), /not a model name/);
  assert.throws(() => envFor('command', 'x', env), /does not take a model/);
});

test('the bridge lists install commands for missing CLIs', async () => {
  const { listBackends } = await import('../src/backends/index.js');
  const list = listBackends({ PATH: '' });
  const claude = list.find((b) => b.id === 'claude-code');
  assert.equal(claude.available, false);
  assert.equal(claude.install, 'npm install -g @anthropic-ai/claude-code');
  assert.equal(claude.model, true);
});

test('restore prompt carries the dropped text, and insert mode needs no selection', async () => {
  const { buildPrompt } = await import('../src/prompt.js');
  const p = buildPrompt({ selection: 'Fast queue.', removed: 'Backed by SQLite.', paragraph: 'Fast queue.' });
  assert.ok(p.includes('Dropped text from the earlier version:\n"""\nBacked by SQLite.\n"""'));
  assert.ok(p.includes('Bring this back where it fits'));
  const ins = buildPrompt({ selection: '', removed: '## FAQ', paragraph: 'Last paragraph.' });
  assert.ok(ins.includes('Insert after this paragraph'));
  assert.ok(!ins.includes('Selection:'));
  assert.throws(() => buildPrompt({ selection: '' }), /Nothing selected/);
});

test('chat prompt and parser', async () => {
  const { buildPrompt } = await import('../src/prompt.js');
  const { parseChat } = await import('../src/parse.js');
  const p = buildPrompt({ mode: 'chat', document: '# x\n\nHi.', message: 'shorter', history: [{ role: 'user', text: 'hello' }] });
  assert.ok(p.includes('Editor: hello') && p.includes('"""\nshorter\n"""') && p.includes('<edit><find>'));
  const r = parseChat('ok\n<reply>Two edits.</reply>\n<edit><find>Hi.</find><replace>Hello.</replace></edit>\n<edit><find></find><replace>x</replace></edit>');
  assert.deepEqual(r, { reply: 'Two edits.', edits: [{ find: 'Hi.', replace: 'Hello.' }] });
  assert.deepEqual(parseChat('Just an answer.'), { reply: 'Just an answer.', edits: [] });
  assert.throws(() => parseChat('  '), /nothing/);
});

test('mock backend answers restore and chat', async () => {
  const r = await suggest({ selection: 'Fast queue.', removed: 'Backed by SQLite.' }, { backend: 'mock' });
  assert.equal(r.suggestion, 'Fast queue. Backed by SQLite.');
  const c = await suggest({ mode: 'chat', document: "# q\n\nIn today's world, a robust queue.\n\nPlain.", message: 'tidy' }, { backend: 'mock' });
  assert.equal(c.edits.length, 1);
  assert.equal(c.edits[0].find, "In today's world, a robust queue.");
  assert.equal(c.edits[0].replace, 'A queue.');
});

test('chat prompt compares the original with the revision', () => {
  const original = '# T\n\nA small queue.\n\n## Why\n\nRedis is overkill.\n\nMIT';
  const document = '# T\n\nA robust queue.\n\nMIT';
  const p = buildPrompt({ mode: 'chat', document, original, message: 'restore the Why section on the left' });
  assert.match(p, /ORIGINAL is what the project's author wrote/);
  assert.match(p, /What changed from ORIGINAL to REVISED/);
  assert.ok(p.indexOf('ORIGINAL:\n"""\n# T\n\nA small queue.') > 0);
  assert.ok(p.indexOf('REVISED:\n"""\n# T\n\nA robust queue.') > 0);
  // Without an original, the prompt stays a single-README prompt.
  assert.doesNotMatch(buildPrompt({ mode: 'chat', document, message: 'hi' }), /ORIGINAL/);
});

test('differences pairs each changed run and remembers where dropped text goes', () => {
  const d = differences('# T\n\nA.\n\n## Why\n\nB.\n\nMIT', '# T\n\nA, rewritten.\n\nMIT');
  assert.equal(d.length, 1);
  assert.equal(d[0].before, 'A.\n\n## Why\n\nB.');
  assert.equal(d[0].after, 'A, rewritten.');
  const dropped = differences('# T\n\nA.\n\n## Why\n\nB.\n\nMIT', '# T\n\nA.\n\nMIT');
  assert.deepEqual(dropped, [{ before: '## Why\n\nB.', after: '', prev: 'A.' }]);
});

test('a rewrite request carries the author\'s wording for that passage', () => {
  const p = buildPrompt({ selection: 'A robust queue.', paragraph: 'A robust queue.', original: 'A small queue.', note: 'use the original' });
  assert.match(p, /author's original version of this passage/);
  assert.match(p, /Compare with the author's original/);
  const added = buildPrompt({ selection: 'New line.', paragraph: 'New line.', original: '' });
  assert.match(added, /original had no such passage/);
});

test('the mock answers chat about the revised README when an original is sent', async () => {
  const r = await suggest({ mode: 'chat', document: '# q\n\ntidyq is a robust queue.', original: '# q\n\ntidyq is a queue.', message: 'tidy' }, { backend: 'mock' });
  assert.equal(r.edits[0].find, 'tidyq is a robust queue.');
});
