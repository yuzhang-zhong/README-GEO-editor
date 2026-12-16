import { run, which } from './run.js';

// Any other CLI: READMEGEO_COMMAND="llm -m some-model" gets the prompt on stdin
// and must print the answer on stdout.
function split(cmd) {
  return (cmd.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((s) => s.replace(/^["']|["']$/g, ''));
}

export default {
  id: 'command',
  label: 'Custom command',
  available(env = process.env) {
    const [bin] = split(env.READMEGEO_COMMAND || '');
    return !!(bin && which(bin, env));
  },
  async complete(prompt, { env = process.env, timeoutMs } = {}) {
    const [bin, ...args] = split(env.READMEGEO_COMMAND || '');
    if (!bin) throw new Error('Set READMEGEO_COMMAND to use the custom backend.');
    const { stdout } = await run(bin, args, { input: prompt, env, timeoutMs });
    return stdout;
  },
};
