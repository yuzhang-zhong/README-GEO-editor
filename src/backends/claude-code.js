import { run, which } from './run.js';

// Claude Code in print mode, with every built-in tool turned off.
export default {
  id: 'claude-code',
  label: 'Claude Code',
  bin: (env) => env.READMEGEO_CLAUDE_BIN || 'claude',
  npm: '@anthropic-ai/claude-code',
  modelEnv: 'READMEGEO_CLAUDE_MODEL',
  auth: 'Signed-in `claude` locally; ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN in Actions.',
  available(env = process.env) { return !!which(this.bin(env), env); },
  args(env) {
    const a = ['-p', '--output-format', 'text', '--tools', '', '--no-session-persistence'];
    if (env.READMEGEO_CLAUDE_MODEL) a.push('--model', env.READMEGEO_CLAUDE_MODEL);
    return a;
  },
  async complete(prompt, { env = process.env, timeoutMs } = {}) {
    const { stdout } = await run(this.bin(env), this.args(env), { input: prompt, env, timeoutMs });
    return stdout;
  },
};
