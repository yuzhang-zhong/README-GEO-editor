// Small helpers shared by the browser app and Node.

export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Trim a selection to word edges so a stray space never gets rewritten. */
export function trimRange(text, start, end) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return [start, end];
}

// Letters of scripts that put spaces between words. Chinese and Japanese text is left as selected.
const WORD = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}_'’-]/u;

/** Widen a selection that starts or ends inside a word to the whole word. */
export function snapToWords(text, start, end) {
  [start, end] = trimRange(text, start, end);
  if (end <= start) return [start, end];
  while (start > 0 && WORD.test(text[start - 1]) && WORD.test(text[start])) start--;
  while (end < text.length && WORD.test(text[end]) && WORD.test(text[end - 1])) end++;
  return [start, end];
}

/** Context sent with a request: the lines around the selection and the heading path. */
export function contextFor(text, start, end) {
  const before = text.slice(0, start);
  const paraStart = Math.max(before.lastIndexOf('\n\n') + 2, 0);
  let paraEnd = text.indexOf('\n\n', end);
  if (paraEnd < 0) paraEnd = text.length;
  const headings = [];
  let inFence = false;
  for (const line of before.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) { headings.length = m[1].length - 1; headings[m[1].length - 1] = m[2].trim(); }
  }
  const titleMatch = /^#\s+(.+)$/m.exec(text);
  return {
    title: titleMatch ? titleMatch[1].trim() : '',
    heading: headings.filter(Boolean).join(' › '),
    paragraph: text.slice(paraStart, paraEnd).trim(),
  };
}
