import claudeCode from './claude-code.js';
import codex from './codex.js';
import copilot from './copilot.js';
import command from './command.js';
import mock from './mock.js';
import { buildPrompt } from '../prompt.js';
import { parseSuggestion } from '../parse.js';

export const backends = { 'claude-code': claudeCode, codex, copilot, command, mock };

/** Backends a user can pick on this machine. Mock only shows up when asked for. */
export function listBackends(env = process.env) {
  return Object.values(backends)
    .filter((b) => b.id !== 'mock' || env.READMEGEO_MOCK === '1')
    .map((b) => ({ id: b.id, label: b.label, available: b.available(env) }));
}

/** The whole contract: a request in, `{ suggestion, why, backend }` out. */
export async function suggest(request, { backend = 'claude-code', env = process.env, timeoutMs } = {}) {
  const b = backends[backend];
  if (!b) throw new Error(`Unknown backend "${backend}". Use one of: ${Object.keys(backends).join(', ')}.`);
  const output = await b.complete(buildPrompt(request), { env, timeoutMs });
  return { ...parseSuggestion(output), backend: b.id };
}
