import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, which } from './run.js';

// Codex CLI non-interactive mode. Read-only sandbox, no session saved,
// and the final message written to a file so progress logs never leak in.
export default {
  id: 'codex',
  label: 'Codex',
  bin: (env) => env.READMEGEO_CODEX_BIN || 'codex',
  npm: '@openai/codex',
  modelEnv: 'READMEGEO_CODEX_MODEL',
  auth: 'Signed-in `codex` locally; CODEX_API_KEY (an OpenAI API key) in Actions.',
  available(env = process.env) { return !!which(this.bin(env), env); },
  args(env, outFile) {
    const a = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--ephemeral', '--color', 'never', '-o', outFile];
    if (env.READMEGEO_CODEX_MODEL) a.push('-m', env.READMEGEO_CODEX_MODEL);
    a.push('-');
    return a;
  },
  async complete(prompt, { env = process.env, timeoutMs } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'readme-geo-codex-'));
    const outFile = join(dir, 'last-message.txt');
    try {
      const { stdout } = await run(this.bin(env), this.args(env, outFile), { input: prompt, env, timeoutMs, cwd: dir });
      try { return readFileSync(outFile, 'utf8'); } catch { return stdout; }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};
