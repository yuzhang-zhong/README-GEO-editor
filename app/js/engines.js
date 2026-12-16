// Who writes the suggestion. Every engine has the same shape:
//   { id, label, where, ask(request, { signal }) -> { suggestion, why } }
import { sleep } from './sources.js';

const BACKENDS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'copilot', label: 'Copilot' },
];
export const BRIDGE = 'http://127.0.0.1:4317';

async function bridgeHealth(base) {
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(900) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export async function discoverEngines(source, bridgeBase) {
  const engines = [];
  const base = bridgeBase ?? BRIDGE;
  const health = await bridgeHealth(base);
  for (const b of health?.backends || []) {
    if (!b.available) continue;
    engines.push({
      id: `bridge:${b.id}`, label: b.label, where: 'this computer',
      async ask(request, { signal }) {
        const r = await fetch(`${base}/api/suggest`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, backend: b.id }) });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || `The bridge answered ${r.status}.`);
        return data;
      },
    });
  }
  if (source.kind === 'github') {
    for (const b of BACKENDS) {
      engines.push({
        id: `actions:${b.id}`, label: b.label, where: 'GitHub Actions',
        ask: (request, { signal }) => source.requestSuggestion(b.id, request, { signal }),
      });
    }
  }
  engines.push({ id: 'demo', label: 'Demo', where: 'no AI', ask: demoAsk });
  return engines;
}

// The demo engine only removes common filler, so the page works with nothing installed.
const FILLER = [
  [/\bIn today's [^,]+,\s*/gi, ''],
  [/\bseamlessly(\s+|$)/gi, ''],
  [/\b(robust|cutting-edge|powerful|innovative|state-of-the-art|comprehensive|blazing-fast)(\s+|$)/gi, ''],
  [/\bleverag(e|es|ing)\b/gi, (m) => m.replace(/leverag/i, 'us')],
  [/\bunlock(s|ing)? the (full )?(power|potential) of\b/gi, 'use'],
  [/\s+—\s+/g, ', '],
  [/,? and (much|so much) more\b/gi, ''],
];
async function demoAsk({ selection }, { signal }) {
  await sleep(1400, signal);
  let out = selection;
  for (const [re, to] of FILLER) out = out.replace(re, to);
  out = out.replace(/ {2,}/g, ' ').trim();
  // Keep a sentence start capitalised, but leave a mid-sentence selection in lower case.
  if (/^\s*[A-Z]/.test(selection)) out = out.replace(/^[a-z]/, (c) => c.toUpperCase());
  return { suggestion: out, why: out === selection ? 'The demo found no filler here. Pick Claude Code, Codex or Copilot for a real rewrite.' : 'Removed filler words. The demo does not use AI.' };
}
