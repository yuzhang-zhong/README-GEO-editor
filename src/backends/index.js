import claudeCode from './claude-code.js';
import codex from './codex.js';
import copilot from './copilot.js';
import command from './command.js';
import mock from './mock.js';
import { buildPrompt } from '../prompt.js';
import { parseChat, parseSuggestion } from '../parse.js';

export const backends = { 'claude-code': claudeCode, codex, copilot, command, mock };

/** Backends a user can pick on this machine. Mock only shows up when asked for. */
export function listBackends(env = process.env) {
  return Object.values(backends)
    .filter((b) => b.id !== 'mock' || env.READMEGEO_MOCK === '1')
    .map((b) => ({
      id: b.id, label: b.label, available: b.available(env),
      ...(b.npm && { install: `npm install -g ${b.npm}` }),
      ...(b.modelEnv && { model: true, defaultModel: env[b.modelEnv] || '' }),
    }));
}

// A model name goes on a command line, so it may only hold the characters model names use.
const MODEL = /^[A-Za-z0-9][\w.:/-]{0,79}$/;

/** `model` from the editor overrides the backend's READMEGEO_*_MODEL for one request. */
export function envFor(backend, model, env = process.env) {
  if (!model) return env;
  const b = backends[backend];
  if (!b?.modelEnv) throw Object.assign(new Error(`${b?.label || backend} does not take a model name.`), { status: 400 });
  if (!MODEL.test(model)) throw Object.assign(new Error(`“${model}” is not a model name.`), { status: 400 });
  return { ...env, [b.modelEnv]: model };
}

/** The whole contract: a request in, `{ suggestion, why, backend }` out (`{ reply, edits, backend }` for chat). */
export async function suggest(request, { backend = 'claude-code', env = process.env, timeoutMs } = {}) {
  const b = backends[backend];
  if (!b) throw new Error(`Unknown backend "${backend}". Use one of: ${Object.keys(backends).join(', ')}.`);
  const output = await b.complete(buildPrompt(request), { env, timeoutMs });
  const parsed = request?.mode === 'chat' ? parseChat(output) : parseSuggestion(output);
  return { ...parsed, backend: b.id };
}
