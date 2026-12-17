// Pull the answer out of whatever a CLI printed.

const tag = (raw, name) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(raw);
  return m ? m[1] : null;
};
const clean = (s) => s.replace(/^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/i, '$1').replace(/^\n+|\n+$/g, '').replace(/^"""\n?|\n?"""$/g, '');

export function parseSuggestion(output) {
  const raw = String(output ?? '').replace(/\r\n/g, '\n');
  let suggestion = tag(raw, 'suggestion');
  const why = (tag(raw, 'why') || '').trim().replace(/\s+/g, ' ');
  // No tags: take the text, minus a wrapping code fence or quotes.
  if (suggestion == null) suggestion = raw.replace(/<why>[\s\S]*?<\/why>/i, '');
  suggestion = clean(suggestion);
  if (!suggestion.trim()) throw new Error('The backend returned no suggestion.');
  return { suggestion, why };
}

/** A chat answer: a short reply and any number of find/replace edits. */
export function parseChat(output) {
  const raw = String(output ?? '').replace(/\r\n/g, '\n');
  const edits = [];
  for (const m of raw.matchAll(/<edit>([\s\S]*?)<\/edit>/gi)) {
    const find = tag(m[1], 'find'), replace = tag(m[1], 'replace');
    if (find == null || replace == null || !find.trim()) continue;
    edits.push({ find: find.replace(/^\n+|\n+$/g, ''), replace: replace.replace(/^\n+|\n+$/g, '') });
  }
  let reply = tag(raw, 'reply');
  if (reply == null) reply = edits.length ? '' : raw.replace(/<edit>[\s\S]*?<\/edit>/gi, '');
  reply = reply.trim();
  if (!reply && !edits.length) throw new Error('The backend returned nothing.');
  return { reply, edits };
}
