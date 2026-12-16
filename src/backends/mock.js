// Offline backend for tests and dry runs: strips common filler, no model involved.
const FILLER = [
  [/\bIn today's [^,]+,\s*/gi, ''],
  [/\bseamlessly\s+/gi, ''],
  [/\b(robust|cutting-edge|powerful|innovative|state-of-the-art|comprehensive)\s+/gi, ''],
  [/\bleverag(e|es|ing)\b/gi, (m) => m.replace(/leverag/i, 'us')],
  [/\bunlock(s|ing)? the (full )?(power|potential) of\b/gi, 'use'],
  [/\s+—\s+/g, ', '],
];

export function tidyText(s) {
  let out = s;
  for (const [re, to] of FILLER) out = out.replace(re, to);
  return out.replace(/\s{2,}/g, ' ').replace(/^\s*([a-z])/, (m, c) => m.replace(c, c.toUpperCase()));
}

export default {
  id: 'mock',
  label: 'Mock (no AI)',
  available() { return true; },
  async complete(prompt) {
    const sel = /Selection:\n"""\n([\s\S]*?)\n"""/.exec(prompt)?.[1] ?? '';
    return `<suggestion>${tidyText(sel)}</suggestion>\n<why>Removed filler words.</why>`;
  },
};
