// The one prompt every backend receives. Plain text, so any CLI can take it.

export function buildPrompt({ selection, note, paragraph = '', heading = '', title = '' }) {
  if (!selection || !selection.trim()) throw new Error('Nothing selected.');
  return `You are editing a GitHub README so that search engines and AI answer engines (GEO) describe the project accurately, while it still reads like a person wrote it.

Rewrite ONLY the selected text, following the editor's note.

Rules:
- Keep every fact, number, name, link and code identifier in the selection unless the note says otherwise.
- Keep or sharpen the concrete words people search for: the project's name, what it does, who it is for. Prefer specific nouns and verbs over adjectives.
- Remove filler and AI-sounding phrasing: hype adjectives, "seamlessly", "leverage", "robust", "unlock", "In today's ...", lists of three for rhythm, dashes used for drama.
- Keep the README's Markdown and voice. Add no headings, emoji, or claims that are not already there.
- The result must read correctly in place of the selection inside the paragraph below.

Answer in exactly this form, with nothing before or after:
<suggestion>the replacement text</suggestion>
<why>one short sentence on what you changed</why>

Do not use any tools.

Project: ${title || '(untitled)'}
Section: ${heading || '(top)'}

Paragraph:
"""
${paragraph || selection}
"""

Selection:
"""
${selection}
"""

Editor's note:
"""
${(note || 'Tighten this and remove AI-sounding phrasing.').trim()}
"""
`;
}
