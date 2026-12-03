import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readJson, writeJson, expandHome } from './util.js';

export const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache',
  '__pycache__', '.venv', 'venv', '.tox', '.mypy_cache', '.pytest_cache', 'target', 'obj', '.gradle',
  '.idea', '.vscode-test', 'coverage', '.terraform', 'Pods', 'DerivedData',
]);
const SKIP_SCAN = new Set([
  'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData', '$Recycle.Bin', 'System Volume Information', 'AppData',
  'Library', 'System', 'proc', 'sys', 'dev', 'run', 'snap', 'boot', 'lib', 'lib64', 'usr', 'etc', 'var', 'sbin', 'tmp',
  'Applications', 'private', 'cores', 'Recovery', 'PerfLogs', 'MSOCache',
]);
const MARKERS = [
  ['.git', 'git'], ['package.json', 'node'], ['pyproject.toml', 'python'], ['requirements.txt', 'python'], ['setup.py', 'python'],
  ['Cargo.toml', 'rust'], ['go.mod', 'go'], ['pom.xml', 'java'], ['build.gradle', 'java/kotlin'], ['build.gradle.kts', 'kotlin'],
  ['composer.json', 'php'], ['Gemfile', 'ruby'], ['pubspec.yaml', 'dart/flutter'], ['CMakeLists.txt', 'c/c++'], ['Makefile', 'make'],
  ['deno.json', 'deno'], ['Package.swift', 'swift'], ['mix.exs', 'elixir'], ['.sln', 'dotnet'], ['.csproj', 'dotnet'],
];

export function listDrives() {
  const drives = [];
  if (process.platform === 'win32') {
    for (let c = 65; c <= 90; c++) { const d = `${String.fromCharCode(c)}:\\`; try { fs.accessSync(d); drives.push(d); } catch { /* */ } }
  } else {
    drives.push('/');
    const extra = process.platform === 'darwin' ? ['/Volumes'] : ['/mnt', '/media', `/media/${os.userInfo().username}`, '/run/media'];
    for (const base of extra) {
      try { for (const e of fs.readdirSync(base, { withFileTypes: true })) if (e.isDirectory()) drives.push(path.join(base, e.name)); } catch { /* */ }
    }
  }
  return [...new Set(drives)];
}

function detectKinds(dir, names) {
  const kinds = new Set();
  for (const [marker, kind] of MARKERS) {
    if (marker.startsWith('.') && marker !== '.git') { if (names.some((n) => n.endsWith(marker))) kinds.add(kind); }
    else if (names.includes(marker)) kinds.add(kind);
  }
  return [...kinds];
}

export class Workspace {
  constructor(cfg, { stateDir }) {
    this.cfg = cfg;
    this.file = path.join(stateDir, 'workspace.json');
    const s = readJson(this.file, {});
    this.current = cfg.initial || s.current || '';
    this.recent = (s.recent || []).filter((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
    this.bookmarks = s.bookmarks || {};
    this.lastFind = [];
    if (this.current && !fs.existsSync(this.current)) this.current = '';
    this.listeners = [];
  }
  _save() { writeJson(this.file, { current: this.current, recent: this.recent.slice(0, 30), bookmarks: this.bookmarks }); }
  onChange(fn) { this.listeners.push(fn); }

  get root() { return this.current; }

  require() {
    if (!this.current) throw new Error('No workspace selected. Call workspace_find / workspace_list then workspace_select (or send "/ws use <path>" on WhatsApp).');
    return this.current;
  }

  /** Resolve a user path against the workspace and enforce FS_SCOPE. */
  resolve(p, { mustExist = false } = {}) {
    const root = this.cfg.fsScope === 'any' && !this.current ? process.cwd() : this.require();
    const raw = expandHome(String(p ?? '.'));
    const abs = path.resolve(root, raw);
    if (this.cfg.fsScope !== 'any') {
      const rel = path.relative(root, abs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Path is outside the current workspace (${root}). Switch with workspace_select, or set FS_SCOPE=any in .env.`);
      }
    }
    if (mustExist && !fs.existsSync(abs)) throw new Error(`Not found: ${abs}`);
    return abs;
  }

  rel(abs) { return this.current ? (path.relative(this.current, abs) || '.') : abs; }

  /** Select by absolute path, bookmark name, index from last find/list, or fuzzy name match. */
  select(target, { bookmark } = {}) {
    let dir = null;
    const t = String(target || '').trim();
    if (!t) throw new Error('target required');
    if (/^\d+$/.test(t)) {
      const pool = this.lastFind.length ? this.lastFind : this.recent.map((p) => ({ path: p }));
      dir = pool[Number(t) - 1]?.path;
    }
    if (!dir && this.bookmarks[t]) dir = this.bookmarks[t];
    if (!dir) {
      const abs = path.resolve(this.current || os.homedir(), expandHome(t));
      try { if (fs.statSync(abs).isDirectory()) dir = abs; } catch { /* */ }
    }
    if (!dir) {
      const pool = [...this.lastFind.map((x) => x.path), ...this.recent, ...Object.values(this.bookmarks)];
      const lc = t.toLowerCase();
      dir = pool.find((p) => path.basename(p).toLowerCase() === lc) || pool.find((p) => p.toLowerCase().includes(lc));
    }
    if (!dir) throw new Error(`Could not resolve workspace "${t}". Use workspace_find with a query first.`);
    this.current = path.resolve(dir);
    this.recent = [this.current, ...this.recent.filter((p) => p !== this.current)].slice(0, 30);
    if (bookmark) this.bookmarks[bookmark] = this.current;
    this._save();
    for (const fn of this.listeners) try { fn(this.current); } catch { /* */ }
    return this.describe();
  }

  describe(dir = this.current) {
    if (!dir) return { current: null };
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* */ }
    let branch = null;
    try {
      const head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim();
      branch = head.startsWith('ref:') ? head.split('/').slice(2).join('/') : head.slice(0, 10);
    } catch { /* */ }
    return { current: dir, name: path.basename(dir), kinds: detectKinds(dir, names), gitBranch: branch, entries: names.length, top: names.slice(0, 40) };
  }

  defaultRoots() {
    if (this.cfg.searchRoots.length) return this.cfg.searchRoots;
    const home = os.homedir();
    const roots = [home];
    for (const sub of ['Desktop', 'Documents', 'Projects', 'projects', 'code', 'Code', 'dev', 'src', 'repos', 'workspace', 'git', 'GitHub', 'source/repos']) {
      const p = path.join(home, sub); if (fs.existsSync(p)) roots.push(p);
    }
    for (const d of listDrives()) if (d !== '/' && !roots.includes(d)) roots.push(d);
    return roots;
  }

  /** Scan for project folders (dirs with .git, package.json, ...). Bounded by depth, count and time. */
  find({ query = '', roots, maxDepth = 4, limit = 50, timeBudgetMs = 15000 } = {}) {
    const start = Date.now();
    const q = String(query).toLowerCase();
    const results = new Map();
    const stack = (roots?.length ? roots : this.defaultRoots()).map((r) => ({ dir: path.resolve(expandHome(r)), depth: 0 }));
    const visited = new Set();
    while (stack.length && results.size < limit * 3 && Date.now() - start < timeBudgetMs) {
      const { dir, depth } = stack.shift(); // BFS so shallow projects come first
      if (visited.has(dir)) continue; visited.add(dir);
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      const names = entries.map((e) => e.name);
      const kinds = detectKinds(dir, names);
      if (kinds.length && depth > 0) {
        if (!q || dir.toLowerCase().includes(q)) {
          let mtime = 0; try { mtime = fs.statSync(dir).mtimeMs; } catch { /* */ }
          results.set(dir, { path: dir, name: path.basename(dir), kinds, modified: new Date(mtime).toISOString().slice(0, 10) });
        }
        if (names.includes('.git') && depth >= 2) continue; // don't descend into repos deeply
      }
      if (depth >= maxDepth) continue;
      for (const e of entries) {
        if (!e.isDirectory() || e.isSymbolicLink()) continue;
        if (IGNORE_DIRS.has(e.name) || SKIP_SCAN.has(e.name) || (e.name.startsWith('.') && e.name !== '.config')) continue;
        stack.push({ dir: path.join(dir, e.name), depth: depth + 1 });
      }
    }
    let list = [...results.values()];
    if (q) list.sort((a, b) => (b.name.toLowerCase() === q) - (a.name.toLowerCase() === q) || (b.name.toLowerCase().includes(q)) - (a.name.toLowerCase().includes(q)));
    else list.sort((a, b) => b.modified.localeCompare(a.modified));
    list = list.slice(0, limit);
    this.lastFind = list;
    return { results: list, scannedDirs: visited.size, timedOut: Date.now() - start >= timeBudgetMs, roots: stack.length ? 'partial' : 'complete' };
  }
}
