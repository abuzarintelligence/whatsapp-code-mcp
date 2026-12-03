import fs from 'node:fs';
import path from 'node:path';
import { IGNORE_DIRS } from '../workspace.js';

/** Convert a glob (supports **, *, ?, {a,b}, [abc]) to a RegExp matched against forward-slash relative paths. */
export function globToRegex(glob) {
  let g = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') { const end = g.indexOf('}', i); if (end < 0) { re += '\\{'; continue; } re += '(?:' + g.slice(i + 1, end).split(',').map((s) => s.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|') + ')'; i = end; }
    else if (c === '[') { const end = g.indexOf(']', i); if (end < 0) { re += '\\['; continue; } re += g.slice(i, end + 1); i = end; }
    else re += c.replace(/[.+^$()|\\]/g, '\\$&');
  }
  // patterns without a slash match basenames anywhere (like ripgrep/gitignore)
  if (!g.includes('/')) return new RegExp(`(?:^|/)${re}$`, process.platform === 'win32' ? 'i' : '');
  return new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : '');
}

/** Load simple root .gitignore patterns (no negation) to skip during walks. */
function loadGitignore(root) {
  try {
    return fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'))
      .map((l) => { const dirOnly = l.endsWith('/'); const p = l.replace(/^\//, '').replace(/\/$/, ''); return { re: globToRegex(p.includes('/') ? p : p), dirOnly }; });
  } catch { return []; }
}

/**
 * Generator over files under `dir`. Yields { abs, rel, isDir, stat? }.
 * opts: includeHidden, noIgnore, maxFiles, dirs (yield dirs too), maxDepth
 */
export function* walk(root, opts = {}) {
  const { includeHidden = false, noIgnore = false, maxFiles = 200000, dirs = false, maxDepth = Infinity } = opts;
  const gi = noIgnore ? [] : loadGitignore(root);
  const stack = [{ dir: root, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const { dir, depth } = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (!includeHidden && e.name.startsWith('.') && e.name !== '.github' && e.name !== '.env.example') continue;
      const isDir = e.isDirectory();
      if (!noIgnore) {
        if (isDir && IGNORE_DIRS.has(e.name)) continue;
        if (gi.some((g) => (!g.dirOnly || isDir) && g.re.test(rel))) continue;
      }
      if (isDir) {
        if (dirs) yield { abs, rel, isDir: true };
        if (depth + 1 < maxDepth && !e.isSymbolicLink()) stack.push({ dir: abs, depth: depth + 1 });
      } else if (e.isFile() || e.isSymbolicLink()) {
        yield { abs, rel, isDir: false };
        if (++count >= maxFiles) return;
      }
    }
  }
}
