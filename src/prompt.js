// The one prompt every backend receives. Plain text, so any CLI can take it.
// Three kinds of request:
//   rewrite  { selection, note, paragraph }            rewrite the selected text
//   restore  { selection, removed, note, paragraph }   the editor picked text the old version had
//            and the new one dropped; selection is the current block it belonged to ('' when the
//            whole block was dropped and the answer is inserted after `paragraph`)
//   chat     { mode: 'chat', document, message, history }   talk about the whole README

const STYLE = `- Keep every fact, number, name, link and code identifier unless the note says otherwise.
- Keep or sharpen the concrete words people search for: the project's name, what it does, who it is for. Prefer specific nouns and verbs over adjectives.
- Remove filler and AI-sounding phrasing: hype adjectives, "seamlessly", "leverage", "robust", "unlock", "In today's ...", lists of three for rhythm, dashes used for drama.
- Keep the README's Markdown and voice. Add no emoji or claims that the README does not already support.`;

const quote = (s) => `"""\n${s}\n"""`;

export function buildPrompt(request) {
  if (request?.mode === 'chat') return buildChatPrompt(request);
  const { selection = '', removed = '', note, paragraph = '', heading = '', title = '' } = request;
  const insert = !selection.trim();
  if (insert && !removed.trim()) throw new Error('Nothing selected.');
  const defaultNote = removed ? 'Bring this back where it fits, in the current wording.' : 'Tighten this and remove AI-sounding phrasing.';
  const task = removed
    ? insert
      ? `The editor picked text that an earlier version of the README had and the current one dropped. Write the text to insert after the paragraph below, following the editor's note. Usually that means bringing the dropped text back, fitted to the current README.`
      : `The editor picked text that an earlier version of the README had and the current one dropped. Rewrite ONLY the selected text, which is where it used to be, following the editor's note. Usually that means working the dropped text back in.`
    : 'Rewrite ONLY the selected text, following the editor\'s note.';
  return `You are editing a GitHub README so that search engines and AI answer engines (GEO) describe the project accurately, while it still reads like a person wrote it.

${task}

Rules:
${STYLE}
- ${insert ? 'The result must read correctly as its own block after the paragraph below. It may be a heading, a paragraph or a list, as the dropped text was.' : 'The result must read correctly in place of the selection inside the paragraph below. Add no headings.'}

Answer in exactly this form, with nothing before or after:
<suggestion>the ${insert ? 'text to insert' : 'replacement text'}</suggestion>
<why>one short sentence on what you changed</why>

Do not use any tools.

Project: ${title || '(untitled)'}
Section: ${heading || '(top)'}

${insert ? 'Insert after this paragraph' : 'Paragraph'}:
${quote(paragraph || selection || '(start of the README)')}
${insert ? '' : `\nSelection:\n${quote(selection)}\n`}${removed ? `\nDropped text from the earlier version:\n${quote(removed)}\n` : ''}
Editor's note:
${quote((note || defaultNote).trim())}
`;
}

function buildChatPrompt({ document = '', message = '', history = [] }) {
  if (!message.trim()) throw new Error('Nothing asked.');
  if (!document.trim()) throw new Error('The README is empty.');
  const past = history.slice(-8).map((h) => `${h.role === 'user' ? 'Editor' : 'You'}: ${h.text}`).join('\n');
  return `You are helping an editor improve a GitHub README so that search engines and AI answer engines (GEO) describe the project accurately, while it still reads like a person wrote it. The editor talks to you about the whole README.

Answer the editor's message. When it asks for changes, propose them as edits to the README. When it only asks a question, answer it and propose no edits.

Rules for edits:
${STYLE}
- Each edit replaces one passage. <find> must be copied exactly from the README below, character for character, and must appear in it only once. Keep each passage as short as it can be while still being unique, usually one sentence or one paragraph.
- To add new text, find the passage it should follow and put that passage plus the new text in <replace>.
- Propose at most 8 edits.

Answer in exactly this form, with nothing before or after:
<reply>one to three plain sentences to the editor</reply>
<edit><find>exact passage from the README</find><replace>new text</replace></edit>
(more <edit> blocks, or none)

Do not use any tools.
${past ? `\nConversation so far:\n${past}\n` : ''}
The README:
${quote(document)}

Editor's message:
${quote(message.trim())}
`;
}
