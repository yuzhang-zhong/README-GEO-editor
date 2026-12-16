// Pull the replacement out of whatever a CLI printed.

export function parseSuggestion(output) {
  const raw = String(output ?? '').replace(/\r\n/g, '\n');
  const pick = (tag) => {
    const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(raw);
    return m ? m[1] : null;
  };
  let suggestion = pick('suggestion');
  const why = (pick('why') || '').trim().replace(/\s+/g, ' ');
  if (suggestion == null) {
    // No tags: take the text, minus a wrapping code fence or quotes.
    suggestion = raw.replace(/<why>[\s\S]*?<\/why>/i, '');
  }
  suggestion = suggestion
    .replace(/^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/i, '$1')
    .replace(/^\n+|\n+$/g, '')
    .replace(/^"""\n?|\n?"""$/g, '');
  if (!suggestion.trim()) throw new Error('The backend returned no suggestion.');
  return { suggestion, why };
}
