import { run, which } from './run.js';

// GitHub Copilot CLI in prompt mode. No tool is allowed, so it can only answer.
export default {
  id: 'copilot',
  label: 'Copilot',
  bin: (env) => env.READMEGEO_COPILOT_BIN || 'copilot',
  npm: '@github/copilot',
  modelEnv: 'READMEGEO_COPILOT_MODEL',
  auth: 'Signed-in `copilot` locally; COPILOT_GITHUB_TOKEN (a token with Copilot Requests) in Actions.',
  available(env = process.env) { return !!which(this.bin(env), env); },
  args(env, prompt) {
    const a = ['-p', prompt, '-s', '--no-custom-instructions', '--no-color'];
    if (env.READMEGEO_COPILOT_MODEL) a.push('--model', env.READMEGEO_COPILOT_MODEL);
    return a;
  },
  async complete(prompt, { env = process.env, timeoutMs } = {}) {
    const { stdout } = await run(this.bin(env), this.args(env, prompt), { env, timeoutMs });
    return stdout;
  },
};
