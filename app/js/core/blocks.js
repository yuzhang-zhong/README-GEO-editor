// Split Markdown into top-level blocks (paragraphs, headings, lists, code, tables, HTML)
// with their offsets in the file, using the same lexer that renders them.
import { Lexer } from '../../vendor/marked.esm.js';

export function splitBlocks(src) {
  const tokens = Lexer.lex(src, { gfm: true });
  const out = [];
  let pos = 0;
  for (const token of tokens) {
    const at = src.indexOf(token.raw, pos);
    const start = at < 0 ? pos : at;
    const end = start + token.raw.length;
    pos = end;
    if (token.type === 'space' || token.type === 'def') continue;
    let e = end;
    while (e > start && /\s/.test(src[e - 1])) e--;
    out.push({ start, end: e, text: src.slice(start, e), token });
  }
  out.links = tokens.links;
  return out;
}
