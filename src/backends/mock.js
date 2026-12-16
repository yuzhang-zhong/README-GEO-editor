// Offline backend for tests and dry runs: strips common filler, no model involved.
const FILLER = [
  [/\bIn today's [^,]+,\s*/gi, ''],
  [/\bseamlessly(\s+|$)/gi, ''],
  [/\b(robust|cutting-edge|powerful|innovative|state-of-the-art|comprehensive)(\s+|$)/gi, ''],
  [/\bleverag(e|es|ing)\b/gi, (m) => m.replace(/leverag/i, 'us')],
  [/\bunlock(s|ing)? the (full )?(power|potential) of\b/gi, 'use'],
  [/\s+—\s+/g, ', '],
];

export function tidyText(s) {
  let out = s;
  for (const [re, to] of FILLER) out = out.replace(re, to);
  out = out.replace(/\s{2,}/g, ' ').trim();
  // Keep a sentence start capitalised, but leave a mid-sentence selection in lower case.
  return /^\s*[A-Z]/.test(s) ? out.replace(/^[a-z]/, (c) => c.toUpperCase()) : out;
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
