# README GEO editor

[![Open Source in this Town: Resident](https://opensource-inthistown.com/badge/resident.svg)](https://opensource-inthistown.com/about/#resident-readme-geo-editor)

Review an SEO/GEO rewrite of a GitHub README next to the original, ask Claude Code, Codex or GitHub Copilot to fix any sentence you select, and commit only what you accept.

![The rewrite rendered as GitHub shows it, with the original's words struck through and a suggestion under the selected sentence](docs/images/desktop.png)

**[Open the editor](https://yuzhang-zhong.github.io/README-GEO-editor/)** · [Try the demo](https://yuzhang-zhong.github.io/README-GEO-editor/#demo) · No install, no build step

## Why

Rewriting a README for search engines and AI answer engines (generative engine optimization, GEO) works: clearer names, the words people search for, direct answers. It also tends to add filler like "seamlessly", "robust" and "in today's fast-paced world". This editor keeps the first and lets you remove the second, one sentence at a time, with the original always beside you.

## How it works

1. **Compare.** The README is rendered the way GitHub shows it on the repository page: the same styles, the same 896px content width, headings, tables, code blocks, images and emoji. **Changes** shows the rewrite on a `readme-geo` branch with the original's removed words struck through and added words highlighted. **Side by side** puts the original on your default branch next to it, scaled down together so both keep GitHub's width and line breaks, with matching blocks lined up. Press `J` to jump to the next change.
2. **Ask.** Select any part of the rendered rewrite and a box opens under it. Ask a question or say what is wrong ("reads like an ad, keep 'Node.js' and 'no Redis'") and press `Enter`. The selection is mapped back to the exact Markdown it came from, like a review comment on GitHub. You can also select what the rewrite dropped: struck-through words, a removed block, or any part of the original in **Side by side**. The backend then sees the dropped text and the place it came from, and usually proposes how to bring it back. Every question also carries the author's original wording of that passage, so "use the original" gets the original back word for word.
3. **Review the suggestion.** The backend you picked answers with a replacement and one line on what it changed. You see the change as a diff and can edit the text before using it.
4. **Or edit it yourself.** Click any block of the rewrite to edit it right there, as it is rendered. Bold, links and lists stay as they are written in the Markdown; only the words you change are replaced. Tables, code blocks and HTML open as Markdown, and **Markdown** switches any block between source and preview. `Ctrl/Cmd+Enter` saves, `Esc` cancels, and `Ctrl/Cmd`-click opens a link.
5. **Or talk about the whole README.** **Chat** opens a panel beside the README, never over it. Ask "does the opening say what this is?" or "make Quick start shorter", and the answer comes back with edits shown as small diffs. Apply them one by one or all at once, and hover one to see where it lands. The backend reads both versions and a list of what changed between them, so "restore the Why section from the left" works.
6. **Apply.** Only **Apply** and **Save** write. Each apply is one commit on `readme-geo`, and **Undo** reverts the last one. When you are done, **Pull request** opens the comparison against your default branch. If you commit to the branch somewhere else, the editor picks it up when you come back to the tab.

![Original and rewrite side by side, both at GitHub's README width](docs/images/side-by-side.png)

On a narrow window, such as a browser side panel, the README is shown at the panel's width with the changes marked inline, as GitHub's mobile view would.

<img src="docs/images/narrow.png" width="300" alt="The editor in a narrow side panel, showing changes inline and a suggestion">

## Open a repository

On the [editor](https://yuzhang-zhong.github.io/README-GEO-editor/), enter `owner/repo` and a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) limited to that repository with:

- **Contents:** read and write, to read the README and commit to `readme-geo`
- **Actions:** read and write, only if suggestions run on GitHub Actions

The token is kept in your browser's local storage and sent only to `api.github.com`. Your default branch is never written to.

## Choose who writes suggestions

Click **Ask** in the top bar to open Settings. It lists Claude Code, Codex and Copilot on this computer (with the install command for any that is missing, and a field for the model), the same backends on GitHub Actions when a repository is open, and the demo. Comments and chat both use the one you pick, and you can switch at any time.

| Backend | On GitHub Actions | On your computer |
| --- | --- | --- |
| Claude Code | secret `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` | `claude`, signed in |
| Codex | secret `OPENAI_API_KEY` | `codex`, signed in |
| GitHub Copilot | secret `COPILOT_GITHUB_TOKEN` (token with Copilot Requests) | `copilot`, signed in |

Every backend runs with its tools turned off: it can only answer, not touch files.

### Run suggestions on GitHub Actions

Nothing to keep running, and it works from any device. A suggestion takes about a minute.

1. Copy [`templates/readme-geo-suggest.yml`](templates/readme-geo-suggest.yml) to `.github/workflows/readme-geo-suggest.yml` in the repository you edit.
2. Add the secret for your backend under **Settings → Secrets and variables → Actions**.

The editor starts the workflow, the workflow installs the CLI and asks it, and the answer is saved as a small JSON file on a separate `readme-geo-suggestions` branch, where the editor reads it.

### Run suggestions on your computer

Faster, and uses the CLIs you are already signed in to. Start the bridge and keep it running while you edit:

```sh
npx github:yuzhang-zhong/README-GEO-editor bridge
```

It listens on `127.0.0.1:4317` and only answers the hosted editor and `localhost`. Settings shows whether it is connected; a different port goes in its **Address** field. Your browser may ask once whether the page can reach this computer. If it blocks the connection, use the local mode below.

### Any other CLI

Set `READMEGEO_COMMAND` to a command that reads the prompt on stdin and prints the answer, for example `READMEGEO_COMMAND="llm -m gpt-4.1"`. It appears in the menu as **Custom command**.

## Edit a README on your computer

```sh
npx github:yuzhang-zhong/README-GEO-editor README.md
```

Then open http://127.0.0.1:4317. The original is the file's last commit (or `--base other.md`), and **Apply** writes to the file on disk.

## What the backends are asked to do

For a comment: rewrite only the selected text, following your comment (or bring back the dropped text you picked). For chat: answer, and propose edits as exact find-and-replace pairs that the editor checks against the README before showing them. Either way:

- keep every fact, number, name, link and code identifier
- keep or sharpen the words people search for: the project name, what it does, who it is for
- remove filler and AI-sounding phrasing
- keep the README's Markdown and voice, with no new headings, emoji or claims

The full prompt is in [`src/prompt.js`](src/prompt.js).

## FAQ

**What is GEO?**
Generative engine optimization: writing so that AI answer engines such as ChatGPT, Perplexity and Google AI Overviews understand a page and cite it. For a README that mostly means plain statements of what the project is, who it is for, and how it compares.

**Does it change my default branch?**
No. Edits go to `readme-geo`, and you merge them with a normal pull request.

**Does it look exactly like GitHub?**
Very close. It uses GitHub's own Markdown stylesheet and the same content width, and renders with a GFM parser. Code blocks are not syntax-coloured, and a few GitHub-only extras (alerts, math, Mermaid) show as plain Markdown.

**Does it rewrite the whole README?**
No. It changes only the text you select, and only when you press Apply.

## Development

```sh
npm test
```

No dependencies to install. `app/` is the editor (plain ES modules, served as-is by GitHub Pages), `src/` is the bridge, the backends and the Actions step, and `action.yml` is the action the workflow template uses. `app/vendor/` holds the three files the editor ships with: marked (Markdown), DOMPurify (sanitising) and github-markdown-css.

## License

MIT
