import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

export function log(...args) {
  // stdout is reserved for the MCP protocol in stdio mode -> always log to stderr
  const line = `[wa-mcp ${new Date().toISOString()}] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
  process.stderr.write(line + '\n');
  try { if (log.file) fs.appendFileSync(log.file, line + '\n'); } catch { /* ignore */ }
}

export function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function truncate(s, max = 20000, where = 'middle') {
  s = String(s ?? '');
  if (s.length <= max) return s;
  if (where === 'end') return s.slice(0, max) + `\n…[truncated ${s.length - max} chars]`;
  if (where === 'start') return `…[truncated ${s.length - max} chars]\n` + s.slice(-max);
  const half = Math.floor(max / 2);
  return s.slice(0, half) + `\n…[truncated ${s.length - max} chars]…\n` + s.slice(-half);
}

export function tailLines(s, n = 15) {
  const lines = String(s ?? '').split(/\r?\n/);
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.slice(-n).join('\n');
}

/** Split text into chunks ≤ max chars, preferring newline/space boundaries. */
export function chunkText(text, max = 4000) {
  const out = [];
  let rest = String(text ?? '');
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, '');
  }
  if (rest.length) out.push(rest);
  return out;
}

/** Sliding 60 s window limiter (Meta: 12 messages / 12 statuses / 15 polls / 12 uploads per minute). */
export class RateWindow {
  constructor(limit, windowMs = 60000) { this.limit = limit; this.windowMs = windowMs; this.stamps = []; this.blockedUntil = 0; }
  _prune() { const now = Date.now(); this.stamps = this.stamps.filter((t) => now - t < this.windowMs); }
  remaining() { this._prune(); return Date.now() < this.blockedUntil ? 0 : this.limit - this.stamps.length; }
  tryAcquire() { if (this.remaining() <= 0) return false; this.stamps.push(Date.now()); return true; }
  async acquire(maxWaitMs = 65000) {
    const start = Date.now();
    while (!this.tryAcquire()) {
      if (Date.now() - start > maxWaitMs) throw new Error('rate limit: local budget exhausted');
      const wait = Math.max(250, Date.now() < this.blockedUntil ? this.blockedUntil - Date.now() : (this.stamps[0] + this.windowMs) - Date.now());
      await sleep(Math.min(wait, 5000));
    }
  }
  penalize(seconds = 10) { this.blockedUntil = Date.now() + seconds * 1000; }
}

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.heic': 'image/heic',
  '.mp4': 'video/mp4', '.3gp': 'video/3gpp', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.amr': 'audio/amr', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/plain', '.csv': 'text/plain', '.json': 'text/plain', '.log': 'text/plain',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/octet-stream', '.gz': 'application/octet-stream', '.tar': 'application/octet-stream',
};
const EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/3gpp': '.3gp',
  'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/aac': '.aac', 'audio/amr': '.amr',
  'application/pdf': '.pdf', 'text/plain': '.txt', 'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};
export const mimeFor = (file) => MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
export const extFor = (mime) => EXT[String(mime || '').split(';')[0].trim()] || '.bin';

export function isProbablyBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

export function safeName(s, fallback = 'file') {
  const v = String(s || '').replace(/[^\w.\-]+/g, '_').replace(/^\.+/, '').slice(0, 120);
  return v || fallback;
}

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}h${String(m).padStart(2, '0')}m` : m ? `${m}m${String(r).padStart(2, '0')}s` : `${r}s`;
}
