// Who writes the suggestion. Every engine has the same shape:
//   { id, label, where, ask(request, { signal }) -> { suggestion, why } }
import { sleep } from './sources.js';

const BACKENDS = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'copilot', label: 'Copilot' },
];
export const BRIDGE = 'http://127.0.0.1:4317';
export const BRIDGE_COMMAND = 'npx github:yuzhang-zhong/README-GEO-editor bridge';

/** Where the bridge is: the page's own server when it served the editor, else the saved or default address. */
export function bridgeAddress(served) {
  if (served !== undefined) return served;
  return localStorage.getItem('rge.bridge') || BRIDGE;
}

/** A model name picked in Settings for one engine, sent with each request. */
export const modelFor = (id) => localStorage.getItem(`rge.model.${id}`) || '';

async function bridgeHealth(base) {
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/**
 * Every engine this page can use right now, plus what the bridge on this computer reported,
 * so Settings can show what is installed, what is missing and how to start it.
 */
export async function discoverEngines(source, served) {
  const engines = [];
  const base = bridgeAddress(served);
  const health = await bridgeHealth(base);
  const bridge = { base, served: served !== undefined, connected: !!health, backends: health?.backends || [] };
  for (const b of bridge.backends) {
    if (!b.available) continue;
    engines.push({
      id: `bridge:${b.id}`, label: b.label, where: 'this computer', backend: b,
      async ask(request, { signal }) {
        const model = modelFor(`bridge:${b.id}`);
        let r;
        try {
          r = await fetch(`${base}/api/suggest`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, backend: b.id, ...(model && { model }) }) });
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          throw Object.assign(new Error(`Cannot reach the bridge at ${base}. Is it still running?`), { settings: true });
        }
        const data = await r.json();
        if (!r.ok) throw Object.assign(new Error(data.error || `The bridge answered ${r.status}.`), { settings: true });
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
  return { engines, bridge };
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
