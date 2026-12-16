import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { backends, listBackends, suggest } from './backends/index.js';
import { LocalFile } from './local-file.js';
import { createBridge, DEFAULT_ORIGINS } from './server.js';
import { publishResult } from './publish.js';

const HELP = `readme-geo-editor

  readme-geo-editor [README.md]   Edit a README on this computer, in your browser
  readme-geo-editor bridge        Let the hosted editor use the CLIs on this computer
  readme-geo-editor backends      Show which backends this computer can run
  readme-geo-editor suggest       Get one suggestion (used by the GitHub Actions workflow)

Options
  --port <n>         Port for the editor and bridge (default 4317)
  --base <file>      Compare against this file instead of git HEAD
  --origin <url>     Also allow this site to use the bridge (repeatable)
  --backend <id>     claude-code, codex, copilot, command or mock
  --selection, --note, --paragraph   Request fields for \`suggest\`
`;

export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      port: { type: 'string', default: process.env.PORT || '4317' },
      base: { type: 'string' },
      origin: { type: 'string', multiple: true },
      backend: { type: 'string' },
      selection: { type: 'string' },
      note: { type: 'string' },
      paragraph: { type: 'string' },
      install: { type: 'boolean' },
      publish: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return void console.log(HELP);
  const [cmd = '', ...rest] = positionals;

  if (cmd === 'backends') {
    for (const b of listBackends()) console.log(`${b.available ? 'ready  ' : 'missing'}  ${b.id.padEnd(12)} ${b.label}`);
    return;
  }
  if (cmd === 'suggest') return runSuggest(values);

  const isBridge = cmd === 'bridge';
  const path = isBridge ? null : (cmd || rest[0] || 'README.md');
  if (path && !existsSync(path)) throw new Error(`No file at ${path}.`);
  const file = path ? new LocalFile(path, { base: values.base }) : null;
  const server = createBridge({ file, origins: [...DEFAULT_ORIGINS, ...(values.origin || [])] });
  const port = Number(values.port);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });

  const ready = listBackends().filter((b) => b.available).map((b) => b.label);
  console.log(file ? `Editing ${file.path}\nOpen http://127.0.0.1:${port}/` : `Bridge running on http://127.0.0.1:${port}\nThe editor at https://yuzhang-zhong.github.io/README-GEO-editor/ can now use this computer.`);
  console.log(`Backends ready: ${ready.length ? ready.join(', ') : 'none found (install claude, codex or copilot)'}`);
  console.log('Press Ctrl+C to stop.');
}

// One request, in GitHub Actions or by hand.
async function runSuggest(values) {
  const env = process.env;
  const backend = values.backend || env.BACKEND || 'claude-code';
  const request = env.PAYLOAD ? JSON.parse(env.PAYLOAD) : { selection: values.selection, note: values.note, paragraph: values.paragraph };
  // Unset secrets arrive from Actions as empty strings; drop them so the CLIs see nothing.
  for (const k of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'COPILOT_GITHUB_TOKEN']) if (env[k] === '') delete env[k];
  if (values.install) installBackend(backend);
  if (backend === 'codex' && !env.CODEX_API_KEY && env.OPENAI_API_KEY) env.CODEX_API_KEY = env.OPENAI_API_KEY;

  let result;
  try {
    result = await suggest(request, { backend, env });
  } catch (e) {
    result = { error: e.message, backend };
  }
  if (values.publish) {
    await publishResult({ repo: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN, requestId: env.REQUEST_ID, result, api: env.GITHUB_API_URL || 'https://api.github.com' });
    console.log(result.error ? `Saved the error: ${result.error}` : `Saved suggestion ${env.REQUEST_ID}.`);
    if (result.error) process.exitCode = 1;
  } else {
    console.log(JSON.stringify(result, null, 2));
    if (result.error) process.exitCode = 1;
  }
}

function installBackend(id) {
  const b = backends[id];
  if (!b?.npm || b.available()) return;
  console.log(`Installing ${b.npm}...`);
  execFileSync('npm', ['install', '--global', '--no-audit', '--no-fund', b.npm], { stdio: 'inherit' });
}
