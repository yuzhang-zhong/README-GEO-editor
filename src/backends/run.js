import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

/** Find an executable on PATH, the way `which` does. */
export function which(bin, env = process.env) {
  if (bin.includes('/')) { try { accessSync(bin, constants.X_OK); return bin; } catch { return null; } }
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', ''] : [''];
  for (const dir of (env.PATH || '').split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = join(dir, bin + ext);
      try { accessSync(p, constants.X_OK); return p; } catch { /* keep looking */ }
    }
  }
  return null;
}

/** Run a command, feed it stdin, collect stdout. Rejects on a non-zero exit or timeout. */
export function run(cmd, args, { input = '', env = process.env, timeoutMs = 180_000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`)); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: out, stderr: err });
      else reject(new Error(`${cmd} exited with ${code}: ${(err || out).trim().split('\n').slice(-3).join(' ')}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
