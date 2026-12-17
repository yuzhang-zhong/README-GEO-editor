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
    const block = (label) => new RegExp(`${label}:\\n"""\\n([\\s\\S]*?)\\n"""`).exec(prompt)?.[1] ?? '';
    if (prompt.includes('The editor talks to you about the whole README')) return mockChat(block('REVISED') || block('The README'));
    const sel = block('Selection'), removed = block('Dropped text from the earlier version');
    if (removed) return `<suggestion>${[sel, removed].filter(Boolean).join(' ')}</suggestion>\n<why>Put the dropped text back as it was.</why>`;
    return `<suggestion>${tidyText(sel)}</suggestion>\n<why>Removed filler words.</why>`;
  },
};

function mockChat(doc) {
  const edits = doc.split(/\n{2,}/).filter((p) => !/^\s*(#|```|\||<|!\[)/.test(p))
    .map((p) => ({ find: p, replace: tidyText(p) })).filter((e) => e.replace !== e.find.trim()).slice(0, 8);
  const reply = edits.length ? `Removed filler words in ${edits.length} place${edits.length > 1 ? 's' : ''}.` : 'I found no filler words to remove.';
  return `<reply>${reply}</reply>\n${edits.map((e) => `<edit><find>${e.find}</find><replace>${e.replace}</replace></edit>`).join('\n')}`;
}
