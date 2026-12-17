import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envFor, listBackends, suggest } from './backends/index.js';
import { httpError } from './local-file.js';

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
};
export const DEFAULT_ORIGINS = ['https://yuzhang-zhong.github.io'];

/**
 * The bridge: lets the editor (hosted on GitHub Pages, or served from here)
 * call the Claude Code, Codex and Copilot CLIs installed on this computer.
 * Optionally also serves one local README for editing.
 */
export function createBridge({ file = null, env = process.env, origins = DEFAULT_ORIGINS, suggestFn = suggest } = {}) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const origin = req.headers.origin;
    const self = `http://${req.headers.host}`;
    const allowed = !origin || origin === self || origins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

    if (origin && allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      // Chrome asks before a public page may reach a local address.
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    if (url.pathname.startsWith('/api/') && !allowed) return send(res, 403, { error: `Origin ${origin} is not allowed.` });
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    try {
      if (url.pathname === '/api/health') return send(res, 200, { ok: true, file: !!file, backends: listBackends(env) });
      if (url.pathname === '/api/asset' && req.method === 'GET') {
        if (!file) throw httpError(404, 'No file opened.');
        return await serveAsset(dirname(file.path), url.searchParams.get('path') || '', res);
      }
      if (url.pathname === '/api/file' && req.method === 'GET') {
        if (!file) throw httpError(404, 'No file opened. Start with: npx readme-geo-editor README.md');
        return send(res, 200, file.state());
      }
      if (url.pathname === '/api/suggest' && req.method === 'POST') {
        const body = await json(req);
        const result = await suggestFn(body, { backend: body.backend, env: envFor(body.backend, body.model, env) });
        return send(res, 200, result);
      }
      if (url.pathname === '/api/apply' && req.method === 'POST') {
        if (!file) throw httpError(404, 'No file opened.');
        return send(res, 200, file.apply(await json(req)));
      }
      if (url.pathname === '/api/undo' && req.method === 'POST') {
        if (!file) throw httpError(404, 'No file opened.');
        return send(res, 200, file.undo());
      }
      if (url.pathname.startsWith('/api/')) throw httpError(404, 'Not found.');
      return await serveStatic(url.pathname, res);
    } catch (e) {
      return send(res, e.status || 500, { error: e.message });
    }
  });
}

async function serveStatic(pathname, res) {
  const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  if (rel.startsWith('..')) throw httpError(404, 'Not found.');
  const path = join(APP_DIR, rel || 'index.html');
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    throw httpError(404, 'Not found.');
  }
}

/** Images next to the README, so the rendered view shows them. Nothing outside its folder. */
async function serveAsset(root, rel, res) {
  const path = join(root, normalize(rel).replace(/^([/\\])+/, ''));
  if (!path.startsWith(root + sep) || !/^image\//.test(TYPES[extname(path).toLowerCase()] || '')) throw httpError(404, 'Not found.');
  try {
    const body = await readFile(path);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(path).toLowerCase()], 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  } catch {
    throw httpError(404, 'Not found.');
  }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function json(req) {
  if (!/application\/json/.test(req.headers['content-type'] || '')) throw httpError(415, 'Send JSON.');
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 2e6) throw httpError(413, 'Too large.'); }
  try { return JSON.parse(raw); } catch { throw httpError(400, 'Bad JSON.'); }
}
