# README GEO editor

Review an SEO/GEO rewrite of a GitHub README next to the original, ask Claude Code, Codex or GitHub Copilot to fix any sentence you select, and commit only what you accept.

![Original and revised README side by side, with a comment and a suggestion under the selected sentence](docs/images/desktop.png)

**[Open the editor](https://yuzhang-zhong.github.io/README-GEO-editor/)** · [Try the demo](https://yuzhang-zhong.github.io/README-GEO-editor/#demo) · No install, no build step

## Why

Rewriting a README for search engines and AI answer engines (generative engine optimization, GEO) works: clearer names, the words people search for, direct answers. It also tends to add filler like "seamlessly", "robust" and "in today's fast-paced world". This editor keeps the first and lets you remove the second, one sentence at a time, with the original always beside you.

## How it works

1. **Compare.** The left column is the README on your default branch. The right column is the rewrite on a `readme-geo` branch. Removed words are struck through, added words are highlighted. Press `J` to jump to the next change.
2. **Comment.** Select any part of the rewrite, press **Comment**, and say what is wrong ("reads like an ad, keep 'Node.js' and 'no Redis'").
3. **Review the suggestion.** The backend you picked answers with a replacement and one line on what it changed. You see the change as a diff and can edit the text before using it.
4. **Apply.** Only **Apply** writes. Each apply is one commit on `readme-geo`, and **Undo** reverts the last one. When you are done, **Pull request** opens the comparison against your default branch.

On a narrow window, such as a browser side panel, the editor shows one column with the changes marked inline.

<img src="docs/images/narrow.png" width="300" alt="The editor in a narrow side panel, showing changes inline and a suggestion">

## Open a repository

On the [editor](https://yuzhang-zhong.github.io/README-GEO-editor/), enter `owner/repo` and a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) limited to that repository with:

- **Contents:** read and write, to read the README and commit to `readme-geo`
- **Actions:** read and write, only if suggestions run on GitHub Actions

The token is kept in your browser's local storage and sent only to `api.github.com`. Your default branch is never written to.

## Choose who writes suggestions

The **Ask** menu lists every backend that can answer right now. All of them get the same prompt and return the same thing, so you can switch at any time.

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

It listens on `127.0.0.1:4317` and only answers the hosted editor and `localhost`. Your browser may ask once whether the page can reach this computer. If it blocks the connection, use the local mode below.

### Any other CLI

Set `READMEGEO_COMMAND` to a command that reads the prompt on stdin and prints the answer, for example `READMEGEO_COMMAND="llm -m gpt-4.1"`. It appears in the menu as **Custom command**.

## Edit a README on your computer

```sh
npx github:yuzhang-zhong/README-GEO-editor README.md
```

Then open http://127.0.0.1:4317. The original is the file's last commit (or `--base other.md`), and **Apply** writes to the file on disk.

## What the backends are asked to do

Rewrite only the selected text, following your comment, and:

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

**Does it rewrite the whole README?**
No. It changes only the text you select, and only when you press Apply.

## Development

```sh
npm test
```

No dependencies. `app/` is the editor (plain ES modules, served as-is by GitHub Pages), `src/` is the bridge, the backends and the Actions step, and `action.yml` is the action the workflow template uses.

## License

MIT
