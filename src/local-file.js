import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';

// A README on disk. The "original" is the committed version (git HEAD) when there
// is one, otherwise the text as it was when the editor opened.
export class LocalFile {
  constructor(path, { base } = {}) {
    this.path = resolve(path);
    this.history = [];
    this.original = base != null ? readFileSync(resolve(base), 'utf8') : (gitHead(this.path) ?? this.read());
    this.originalLabel = base != null ? basename(base) : (gitHead(this.path) != null ? 'HEAD' : 'when opened');
  }

  read() { return readFileSync(this.path, 'utf8'); }

  state() {
    return {
      name: basename(this.path),
      original: this.original,
      originalLabel: this.originalLabel,
      current: this.read(),
      canUndo: this.history.length > 0,
    };
  }

  /** Replace [start, end) only if it still holds `expected`. */
  apply({ start, end, expected, replacement, note = '' }) {
    const before = this.read();
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > before.length) {
      throw httpError(400, 'Bad range.');
    }
    if (before.slice(start, end) !== expected) {
      throw httpError(409, 'The file changed since you selected this text. Select it again.');
    }
    const after = before.slice(0, start) + replacement + before.slice(end);
    writeFileSync(this.path, after);
    this.history.push({ before, after, note, at: Date.now() });
    return this.state();
  }

  undo() {
    const last = this.history.at(-1);
    if (!last) throw httpError(400, 'Nothing to undo.');
    if (this.read() !== last.after) throw httpError(409, 'The file was edited elsewhere after the last apply, so undo would lose that edit.');
    writeFileSync(this.path, last.before);
    this.history.pop();
    return this.state();
  }
}

function gitHead(path) {
  try {
    const dir = dirname(path);
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const rel = relative(root, path).split('\\').join('/');
    return execFileSync('git', ['show', `HEAD:${rel}`], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }).toString();
  } catch {
    return null;
  }
}

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
