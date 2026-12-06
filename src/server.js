import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { McpServer } from './mcp.js';
import { WhatsApp } from './whatsapp.js';
import { FasterTranscriber } from './faster.js';
import { AgentRegistry, AgentInbox, buildPrompt, DEFAULT_AGENT } from './agents.js';
import { Workspace, listDrives } from './workspace.js';
import { walk, globToRegex } from './tools/walk.js';
import { truncate, tailLines, sleep, log, isProbablyBinary, fmtDuration, expandHome } from './util.js';
import { PKG_DIR } from './config.js';

const str = (d) => ({ type: 'string', description: d });
const num = (d) => ({ type: 'number', description: d });
const bool = (d) => ({ type: 'boolean', description: d });

export function createServer(cfg) {
  const transcriber = new FasterTranscriber({ ...cfg.whisper, ttsVoice: cfg.tts.voice });
  const wa = new WhatsApp(cfg.wa, { stateDir: cfg.stateDir, transcriber });
  const registry = new AgentRegistry({ stateDir: cfg.stateDir, defaultToken: cfg.authToken, port: cfg.httpPort, host: cfg.httpHost });
  const runtimes = new Map(); // agent name -> { mcp, box, ws, job, ... }  (fully separate state per agent)
  const activeRt = () => runtimes.get(registry.active) || runtimes.get(DEFAULT_AGENT);
  wa.mediaDirFn = () => path.join(activeRt()?.ws.current || cfg.stateDir, '.whatsapp-inbox');
  if (cfg.whisper.enabled) transcriber.warm(); // load the Whisper model in the background, so the first voice note is fast

  // ─────────────── voice notes out: Edge TTS -> Opus/OGG -> WhatsApp audio (plays as a voice note)
  const VOICE_MAX_CHARS = 1000;
  const VOICE_TAG = /\[voice\]([\s\S]*?)\[\/voice\]/gi;
  async function sendVoice(text, { voice, to, tag } = {}) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('empty voice text');
    if (clean.length > VOICE_MAX_CHARS) throw new Error(`voice text too long (${clean.length} > ${VOICE_MAX_CHARS} chars) — shorten it or send as text`);
    const dir = path.join(cfg.stateDir, 'voice'); fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `tts-${Date.now()}.ogg`);
    try {
      const r = await transcriber.synthesize(clean, { voice: voice || cfg.tts.voice, outPath: out });
      if (tag) await wa.sendText(`${tag}🎙 voice note`, { to });
      await wa.sendFile(r.path, { kind: 'audio', to });
      return r;
    } finally { try { fs.unlinkSync(out); } catch { /* */ } }
  }
  /** Splits "text [voice]spoken[/voice] text" into ordered parts. */
  function splitVoiceTags(text) {
    const parts = []; let last = 0;
    for (const m of String(text).matchAll(VOICE_TAG)) {
      parts.push({ voice: false, text: text.slice(last, m.index) });
      parts.push({ voice: true, text: m[1] });
      last = m.index + m[0].length;
    }
    parts.push({ voice: false, text: text.slice(last) });
    return parts.filter((p) => p.text.trim());
  }
  const playbook = () => { try { return fs.readFileSync(path.join(PKG_DIR, 'PLAYBOOK.md'), 'utf8'); } catch { return 'PLAYBOOK.md missing'; } };

  function buildAgent(name) {
  const ws = new Workspace(cfg.workspace, { stateDir: registry.dirFor(name) });
  const box = new AgentInbox(wa);
  const isActive = () => registry.active === name;
  const tag = () => `[${name}] : `; // every agent's messages are labelled so Sir can tell who is writing
  const say = (text, o) => wa.sendText(tag() + text, o);
  let touched = false;
  const job = { startedAt: Date.now(), until: Date.now() + cfg.job.defaultHours * 3600e3, goal: '' };
  const procs = new Map(); let procSeq = 0;
  let lastProgressAt = 0, lastProgressText = '', lastCall = Date.now(), waiting = 0, warnedId = null;

  const srv = new McpServer({
    name: 'whatsapp-workspace-mcp', version: '1.0.0',
    instructions: `You are agent "${name}". ` + 'You are controlled from WhatsApp. FIRST read the playbook resource (playbook://index) or call playbook(). NEVER end your turn: when work is done, send a summary with whatsapp_send and call whatsapp_wait_for_message in a loop until the user tells you to stop.',
  });


  // ─────────────── sending files to WhatsApp (any file, glob, folder or bare filename)
  const NEVER_SEND = /(^|[\\/])(\.env(\..*)?|id_rsa.*|id_ed25519.*|.*\.pem|.*\.pfx|secrets\.json|\.npmrc|\.netrc|\.git-credentials)$/i;
  function archiveDir(dir) {
    const out = path.join(os.tmpdir(), `${path.basename(dir)}-${Date.now()}`); const parent = path.dirname(dir), name = path.basename(dir);
    const ex = ['node_modules', '.git', '.whatsapp-inbox', 'dist', '__pycache__', '.venv'];
    let r = spawnSync('zip', ['-qr', out + '.zip', name, ...ex.flatMap((e) => ['-x', `*/${e}/*`])], { cwd: parent });
    if (r.status === 0 && fs.existsSync(out + '.zip')) return out + '.zip';
    r = spawnSync('tar', ['-a', '-cf', out + '.zip', ...ex.map((e) => `--exclude=${e}`), '-C', parent, name]);
    if (r.status === 0 && fs.existsSync(out + '.zip')) return out + '.zip';
    r = spawnSync('tar', ['-czf', out + '.tar.gz', ...ex.map((e) => `--exclude=${e}`), '-C', parent, name]);
    if (r.status === 0) return out + '.tar.gz';
    throw new Error('could not archive folder (no zip/tar available)');
  }
  function expandSpec(spec) {
    const p = expandHome(String(spec).trim()); const root = ws.current || process.cwd();
    const abs = path.isAbsolute(p) ? p : path.resolve(root, p);
    if (fs.existsSync(abs)) return [abs];
    const hits = [];
    if (/[*?{[]/.test(spec)) { const re = globToRegex(spec.replace(/\\/g, '/')); for (const f of walk(root)) { if (re.test(f.rel)) hits.push(f.abs); if (hits.length >= 12) break; } }
    else { const base = path.basename(spec).toLowerCase(); for (const f of walk(root)) { if (path.basename(f.abs).toLowerCase() === base) hits.push(f.abs); if (hits.length >= 5) break; } }
    return hits;
  }
  async function sendMany(specs, caption, kind) {
    const files = [...new Set(specs.flatMap(expandSpec))]; const res = [];
    if (!files.length) throw new Error(`No file matched: ${specs.join(', ')} (workspace: ${ws.current || 'none'})`);
    if (files.length > 8) throw new Error(`${files.length} files matched — narrow it, or send the folder (it gets zipped)`);
    for (const f of files) {
      try {
        if (NEVER_SEND.test(f)) { res.push(`🚫 ${path.basename(f)}: refused (secret/credential file)`); continue; }
        let send = f, tmp = false;
        if (fs.statSync(f).isDirectory()) { send = archiveDir(f); tmp = true; }
        await wa.sendFile(send, { caption: tag() ? tag() + (caption || path.basename(send)) : (caption || undefined), kind });
        res.push(`✅ ${path.basename(send)} (${(fs.statSync(send).size / 1024).toFixed(0)} KB)`);
        if (tmp) try { fs.unlinkSync(send); } catch { /* */ }
      } catch (e) { res.push(`❌ ${path.basename(f)}: ${e.message}`); }
    }
    return res;
  }

  // ─────────────── slash commands handled server-side (instant, even while agent is busy)
  const commandHandler = async (msg) => {
    const [cmd, ...rest] = msg.text.trim().split(/\s+/); const arg = rest.join(' ');
    if (cmd === '/help') return { reply: '/get <file|folder|glob> · /status · /ws list · /ws find <q> · /ws use <n|path|name> · /ws info · /job <hours> · /stop (end job)\n/agents · /use <name> (switch agent)\n@claude msg · @claude @gemini msg · @all msg (send to specific agents without switching)\nAnything else goes to the active agent.' };
    if (cmd === '/status') return { reply: `🟢 ws: ${ws.current || 'none'}\njob left: ${fmtDuration(job.until - Date.now())}\nprocs running: ${[...procs.values()].filter((p) => !p.done).length}\nqueued msgs: ${box.peek()}` };
    if (cmd === '/job') { const h = Number(arg) || cfg.job.defaultHours; job.until = Date.now() + h * 3600e3; return { reply: `Job extended: ${h}h` }; }
    if (cmd === '/get' || cmd === '/send') { if (!arg) return { reply: 'usage: /get <file | folder | *.pdf | name.md>' }; try { return { reply: (await sendMany([arg])).join('\n') }; } catch (e) { return { reply: `❌ ${e.message}` }; } }
    if (cmd === '/stop') { job.until = Date.now(); return { reply: 'Job ending; agent may terminate after next wait.', forward: true }; }
    if (cmd === '/ws') {
      const [sub, ...r] = rest; const q = r.join(' ');
      try {
        if (sub === 'list' || sub === 'recent') return { reply: ws.recent.map((p, i) => `${i + 1}. ${p}`).join('\n') || 'no recent workspaces — try /ws find <name>' };
        if (sub === 'find') { const f = ws.find({ query: q, limit: 15, timeBudgetMs: 10000 }); return { reply: f.results.map((x, i) => `${i + 1}. ${x.name} — ${x.path}`).join('\n') || 'nothing found' }; }
        if (sub === 'use') { const d = ws.select(q); return { reply: `✅ workspace: ${d.current} (${d.kinds.join(',')})`, forward: true }; }
        if (sub === 'info') return { reply: JSON.stringify(ws.describe(), null, 1).slice(0, 1500) };
      } catch (e) { return { reply: `❌ ${e.message}` }; }
      return { reply: 'usage: /ws list | find <q> | use <n|path> | info' };
    }
    return null; // unknown → forward to agent
  };

  // ─────────────── every tool result carries any new WhatsApp messages (so you can interject mid-work)
  srv.decorate((name, result) => {
    lastCall = Date.now(); touched = true;
    if (name === 'whatsapp_check_messages' || name === 'whatsapp_wait_for_message' || !box.peek()) return result;
    result.content.push({ type: 'text', text: '\n📲 NEW WHATSAPP MESSAGE(S) FROM USER — read and respond now:\n' + fmtMsgs(box.take()) });
    return result;
  });
  // a transcribed voice note is delivered as [VN]words[/VN] only: no audio path, so nobody has to decode it
  const fmtMsgs = (msgs) => msgs.map((m) => `[${m.timestamp}] ${m.name || 'user'} (id ${m.id}): ${m.text || ''}${m.files.filter((f) => !(m.transcript && f.kind === 'audio')).map((f) => `\n  📎 ${f.kind} saved at ${f.path} (${f.mime}, ${f.size}B)`).join('')}`).join('\n');

  // ─────────────── playbook / status
  srv.resource('playbook://index', { name: 'Playbook', description: 'How to work: never terminate, WhatsApp loop' }, playbook);
  srv.prompt('whatsapp_session', { description: 'Start a never-ending WhatsApp-controlled coding session', args: [{ name: 'goal', required: false }] }, ({ goal }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: `${playbook()}\n\nGoal: ${goal || 'wait for my first WhatsApp message'}` } }],
  }));
  srv.tool('playbook', { description: 'Read the operating playbook (call this first).' }, async () => playbook());
  srv.tool('server_status', { description: 'WhatsApp, workspace, job and process status.' }, async () => ({
    json: { agent: name, activeAgent: registry.active, receivesYourMessages: isActive(), whatsapp: wa.info(), workspace: ws.current || null, job: { goal: job.goal, remaining: fmtDuration(job.until - Date.now()) }, processes: [...procs].map(([id, p]) => ({ id, cmd: p.cmd.slice(0, 80), running: !p.done, code: p.code })), http: cfg.http ? `${registry.base || registry.localBase}/mcp` : 'stdio' },
  }));

  // ─────────────── workspace
  srv.tool('workspace_list_drives', { description: 'List drives/volumes and likely roots to search for workspaces.' }, async () => ({ json: { drives: listDrives(), searchRoots: ws.defaultRoots(), home: os.homedir() } }));
  srv.tool('workspace_find', { description: 'Find project folders (git/package.json/etc.) on any drive by name. Results are numbered; select with workspace_select index.', input: { query: str('name fragment'), roots: { type: 'array', items: { type: 'string' }, description: 'folders/drives to scan (default: home + all drives)' }, max_depth: num('default 4') } }, async (a) => ({ json: ws.find({ query: a.query, roots: a.roots, maxDepth: a.max_depth || 4 }) }));
  srv.tool('workspace_select', { description: 'Select/switch the active workspace by absolute path, number from last find/recent, bookmark or name. Can be changed any time.', input: { target: str('path | number | name'), bookmark: str('optional bookmark name to save') }, required: ['target'] }, async (a) => ({ json: ws.select(a.target, { bookmark: a.bookmark }) }));
  srv.tool('workspace_info', { description: 'Current workspace, detected project kinds, git branch, recent + bookmarks.' }, async () => ({ json: { ...ws.describe(), recent: ws.recent, bookmarks: ws.bookmarks } }));

  // ─────────────── files (progressive read/write/edit to prevent prompt bloat)
  const readState = new Map(); // absPath -> { mtimeMs, size }
  const touchRead = (f) => { try { const st = fs.statSync(f); readState.set(f, { mtimeMs: st.mtimeMs, size: st.size }); } catch { /* */ } };
  const checkStale = (f, force) => {
    if (force || !readState.has(f)) return;
    const prev = readState.get(f);
    const st = fs.statSync(f);
    if (st.mtimeMs !== prev.mtimeMs || st.size !== prev.size) {
      throw new Error(`${ws.rel(f)} was modified on disk since your last read_file. Re-read it first (or pass force=true).`);
    }
  };
  const fmtLines = (lines, startLine, maxLineLen = 500) =>
    lines.map((l, i) => `${String(startLine + i).padStart(6)}\t${l.length > maxLineLen ? l.slice(0, maxLineLen) + `…[${l.length - maxLineLen}c]` : l}`);
  const extractOutline = (lines, ext) => {
    const isMd = /\.(md|mdx|rst|txt)$/i.test(ext);
    const symRe = isMd
      ? /^(#{1,4})\s+(.+)$/
      : /^\s*(?:(?:export|public|private|protected|static|async|pub(?:\(crate\))?|final|abstract|default|override)\s+)*(?:function\*?|class|interface|type|enum|struct|trait|impl|def|fn|func|module|object|const|let|var)\s+([A-Za-z_$][\w$]*)|^\s*(?:export\s+default\s+)?([A-Za-z_$][\w$]*)\s*[:=]\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>)|^\s*(?:(?:public|private|protected|static|async)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?:\{|:|=>)/;
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || /^\s*(\/\/|#|\/\*|\*)/.test(line) && !isMd) continue;
      if (symRe.test(line)) {
        out.push(`${String(i + 1).padStart(6)}\t${line.trimEnd().slice(0, 140)}`);
        if (out.length >= 200) break;
      }
    }
    return out;
  };
  const editSnippet = (lines, lineStart, lineEnd, ctx = 2) => {
    const lo = Math.max(1, lineStart - ctx);
    const hi = Math.min(lines.length, lineEnd + ctx);
    return fmtLines(lines.slice(lo - 1, hi), lo, 300).join('\n');
  };

  srv.tool('read_file', {
    description: 'Progressive file reader with line numbers, char budget, outline, head/tail, and info modes to avoid prompt bloat. Default limit is 250 lines / 24k chars.',
    input: {
      path: str('file path'),
      offset: num('1-based start line; negative values read from end (e.g. -50 = last 50 lines)'),
      limit: num('max lines to return (default 250, max 2000)'),
      max_chars: num('max characters to return (default 24000, max 60000)'),
      max_line_length: num('max chars per line before truncation (default 500)'),
      mode: str('lines (default) | outline (symbols/headings with line numbers) | head_tail (first+last lines) | info (metadata only)'),
    },
    required: ['path'],
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const f = ws.resolve(a.path, { mustExist: true });
    const st = fs.statSync(f);
    if (st.isDirectory()) throw new Error(`${ws.rel(f)} is a directory — use list_directory`);
    const buf = fs.readFileSync(f);
    const kb = (buf.length / 1024).toFixed(1);
    if (isProbablyBinary(buf)) return `Binary file ${ws.rel(f)} (${buf.length} bytes, ${kb} KB)`;

    const raw = buf.toString('utf8');
    const lines = raw.split(/\r?\n/);
    const mode = (a.mode || 'lines').toLowerCase();
    touchRead(f);

    if (mode === 'info') {
      return `${ws.rel(f)}: ${lines.length} lines, ${buf.length} bytes (${kb} KB), mtime ${new Date(st.mtimeMs).toISOString()}`;
    }
    if (mode === 'outline') {
      const syms = extractOutline(lines, path.extname(f));
      return `${ws.rel(f)} (${lines.length} lines, ${kb} KB) — outline (${syms.length} symbols):\n${syms.length ? syms.join('\n') : '(no symbols/headings detected; use mode="lines" with offset/limit)'}`;
    }

    const lim = Math.max(1, Math.min(2000, a.limit || 250));
    const maxChars = Math.max(500, Math.min(60000, a.max_chars || 24000));
    const maxLineLen = Math.max(80, Math.min(4000, a.max_line_length || 500));

    if (mode === 'head_tail') {
      const half = Math.max(1, Math.floor(lim / 2));
      if (lines.length <= lim) {
        const body = fmtLines(lines, 1, maxLineLen).join('\n');
        return `${ws.rel(f)} (${lines.length} lines, ${kb} KB)\n${truncate(body, maxChars, 'middle')}`;
      }
      const head = fmtLines(lines.slice(0, half), 1, maxLineLen).join('\n');
      const tailStart = lines.length - half + 1;
      const tail = fmtLines(lines.slice(tailStart - 1), tailStart, maxLineLen).join('\n');
      return `${ws.rel(f)} (${lines.length} lines, ${kb} KB) [head ${half} + tail ${half}]\n${truncate(head, Math.floor(maxChars / 2), 'end')}\n  …[${lines.length - half * 2} lines omitted; use offset=${half + 1} to read middle]…\n${truncate(tail, Math.floor(maxChars / 2), 'start')}`;
    }

    const start = a.offset < 0 ? Math.max(1, lines.length + a.offset + 1) : Math.max(1, a.offset || 1);
    if (start > lines.length && lines.length > 0) {
      return `${ws.rel(f)} (${lines.length} lines) — offset ${start} is past EOF.`;
    }
    const slice = lines.slice(start - 1, start - 1 + lim);
    const outLines = [];
    let chars = 0;
    let lastLineRead = start - 1;
    let charCapped = false;
    for (let i = 0; i < slice.length; i++) {
      const formatted = `${String(start + i).padStart(6)}\t${slice[i].length > maxLineLen ? slice[i].slice(0, maxLineLen) + `…[${slice[i].length - maxLineLen}c]` : slice[i]}`;
      if (outLines.length > 0 && chars + formatted.length + 1 > maxChars) {
        charCapped = true;
        break;
      }
      outLines.push(formatted);
      chars += formatted.length + 1;
      lastLineRead = start + i;
    }
    const hasMore = lastLineRead < lines.length;
    const hint = hasMore
      ? `\n…[${charCapped ? `capped at ${maxChars} chars; ` : ''}${lines.length - lastLineRead} lines remaining: use offset=${lastLineRead + 1}${lines.length > 400 ? ' or mode="outline"' : ''}]`
      : '';
    return `${ws.rel(f)} (${lines.length} lines, ${kb} KB) [lines ${start}-${lastLineRead}]\n${outLines.join('\n')}${hint}`;
  });

  srv.tool('write_file', {
    description: 'Create, overwrite, or progressively append to a file (creates parent dirs).',
    input: {
      path: str('file path'),
      content: str('content to write or append'),
      mode: str('overwrite (default) | create (fail if exists) | append (add to end)'),
      ensure_newline: bool('when appending, insert newline if existing file lacks trailing newline (default true)'),
    },
    required: ['path', 'content'],
  }, async (a) => {
    const f = ws.resolve(a.path);
    const existed = fs.existsSync(f);
    const mode = (a.mode || 'overwrite').toLowerCase();
    if (mode === 'create' && existed) throw new Error(`${ws.rel(f)} already exists (mode="create"); use mode="overwrite" or edit_file`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (mode === 'append') {
      let prefix = '';
      if (existed && a.ensure_newline !== false) {
        const cur = fs.readFileSync(f, 'utf8');
        if (cur.length > 0 && !cur.endsWith('\n')) prefix = cur.includes('\r\n') ? '\r\n' : '\n';
      }
      fs.appendFileSync(f, prefix + a.content);
      touchRead(f);
      const totalLines = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
      const kb = (fs.statSync(f).size / 1024).toFixed(1);
      return `Appended to ${ws.rel(f)} (+${a.content.split('\n').length} lines, total ${totalLines} lines, ${kb} KB)`;
    }
    fs.writeFileSync(f, a.content);
    touchRead(f);
    const kb = (Buffer.byteLength(a.content, 'utf8') / 1024).toFixed(1);
    return `${existed ? 'Overwrote' : 'Created'} ${ws.rel(f)} (${a.content.split('\n').length} lines, ${kb} KB)`;
  });

  srv.tool('edit_file', {
    description: 'Exact string replacement (CRLF-aware). Supports single edit (old_string/new_string) or atomic multi-edit (edits array). Returns compact context snippet.',
    input: {
      path: str('file path'),
      old_string: str('text to find (exact, incl. whitespace)'),
      new_string: str('replacement'),
      replace_all: bool('replace every occurrence'),
      expected_replacements: num('optional exact match count assertion'),
      edits: {
        type: 'array',
        description: 'atomic list of {old_string, new_string, replace_all?, expected_replacements?} applied in order',
        items: {
          type: 'object',
          properties: {
            old_string: str('text to find'),
            new_string: str('replacement'),
            replace_all: bool('replace every occurrence'),
            expected_replacements: num('expected match count'),
          },
          required: ['old_string', 'new_string'],
        },
      },
      force: bool('bypass stale-read check if file changed on disk'),
    },
    required: ['path'],
  }, async (a) => {
    const f = ws.resolve(a.path, { mustExist: true });
    checkStale(f, a.force);
    let src = fs.readFileSync(f, 'utf8');
    const usesCrlf = src.includes('\r\n');
    const ops = Array.isArray(a.edits) && a.edits.length
      ? a.edits
      : (a.old_string !== undefined && a.new_string !== undefined ? [{ old_string: a.old_string, new_string: a.new_string, replace_all: a.replace_all, expected_replacements: a.expected_replacements }] : null);
    if (!ops) throw new Error('Provide old_string + new_string, or a non-empty edits array');

    const adaptNl = (s, targetCrlf) => (targetCrlf ? s.replace(/\r?\n/g, '\r\n') : s.replace(/\r\n/g, '\n'));
    const snippets = [];
    let totalReplacements = 0;

    for (let idx = 0; idx < ops.length; idx++) {
      const op = ops[idx];
      const tag = ops.length > 1 ? ` (edit #${idx + 1})` : '';
      let oldStr = op.old_string;
      let newStr = op.new_string;
      if (oldStr === newStr) throw new Error(`old_string and new_string are identical${tag}`);

      let count = src.split(oldStr).length - 1;
      if (!count && (usesCrlf !== oldStr.includes('\r\n'))) {
        const adaptedOld = adaptNl(oldStr, usesCrlf);
        const adaptedCount = src.split(adaptedOld).length - 1;
        if (adaptedCount > 0) {
          oldStr = adaptedOld;
          newStr = adaptNl(newStr, usesCrlf);
          count = adaptedCount;
        }
      }
      if (!count) throw new Error(`old_string not found${tag} (check exact whitespace; use read_file)`);
      if (op.expected_replacements !== undefined && count !== op.expected_replacements) {
        throw new Error(`expected ${op.expected_replacements} occurrences${tag}, found ${count}`);
      }
      if (count > 1 && !op.replace_all && op.expected_replacements === undefined) {
        throw new Error(`old_string occurs ${count} times${tag}; add context or set replace_all=true`);
      }

      const firstIdx = src.indexOf(oldStr);
      const startLine = src.slice(0, firstIdx).split(/\r?\n/).length;
      const newLineSpan = newStr.split(/\r?\n/).length;
      src = op.replace_all ? src.split(oldStr).join(newStr) : src.replace(oldStr, () => newStr);
      const applied = op.replace_all ? count : 1;
      totalReplacements += applied;
      if (snippets.length < 3) {
        const curLines = src.split(/\r?\n/);
        snippets.push(editSnippet(curLines, startLine, startLine + newLineSpan - 1, 2));
      }
    }

    fs.writeFileSync(f, src);
    touchRead(f);
    const snippetBlock = snippets.length ? `\n${truncate(snippets.join('\n  ---\n'), 4000, 'end')}` : '';
    return `Edited ${ws.rel(f)} (${totalReplacements} replacement${totalReplacements > 1 ? 's' : ''})${snippetBlock}`;
  });

  srv.tool('change_lines', {
    description: 'Replace/insert/delete by line number. Replaces lines start..end (1-based, inclusive; end defaults to start) with new_text; end=start-1 inserts before start; empty new_text deletes.',
    input: {
      path: str('file'),
      start: num('first line (1-based)'),
      end: num('last line (inclusive; defaults to start)'),
      new_text: str('replacement text'),
      force: bool('bypass stale-read check'),
    },
    required: ['path', 'start', 'new_text'],
  }, async (a) => {
    const f = ws.resolve(a.path, { mustExist: true });
    checkStale(f, a.force);
    const raw = fs.readFileSync(f, 'utf8');
    const nl = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(/\r?\n/);
    const end = a.end ?? a.start;
    if (a.start < 1 || a.start > lines.length + 1 || end < a.start - 1) throw new Error(`bad range ${a.start}..${end} for ${lines.length}-line file`);
    const repLines = a.new_text === '' ? [] : a.new_text.replace(/\r?\n/g, '\n').split('\n');
    lines.splice(a.start - 1, end - a.start + 1, ...repLines);
    fs.writeFileSync(f, lines.join(nl));
    touchRead(f);
    const snipEnd = Math.max(a.start, a.start + repLines.length - 1);
    return `Updated ${ws.rel(f)} lines ${a.start}-${end} (${lines.length} total lines)\n${truncate(editSnippet(lines, a.start, snipEnd, 2), 3000, 'end')}`;
  });

  srv.tool('delete_file', { description: 'Delete a file or empty directory.', input: { path: str('path') }, required: ['path'] }, async (a) => { const f = ws.resolve(a.path, { mustExist: true }); fs.rmSync(f, { recursive: false }); readState.delete(f); return `Deleted ${ws.rel(f)}`; });
  srv.tool('move_file', { description: 'Move/rename.', input: { from: str('src'), to: str('dest') }, required: ['from', 'to'] }, async (a) => { const src = ws.resolve(a.from, { mustExist: true }); const t = ws.resolve(a.to); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.renameSync(src, t); readState.delete(src); touchRead(t); return `Moved to ${ws.rel(t)}`; });

  srv.tool('list_directory', {
    description: 'List a directory (dirs first, with sizes). Capped to avoid prompt bloat.',
    input: {
      path: str('dir (default .)'),
      depth: num('levels, default 1'),
      max_entries: num('max entries to return (default 150, max 500)'),
      pattern: str('optional substring or glob filter on entry name'),
      ignore_hidden: bool('skip dotfiles/dotdirs'),
    },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const d = ws.resolve(a.path || '.', { mustExist: true });
    const out = [];
    const maxEntries = Math.max(10, Math.min(500, a.max_entries || 150));
    const patRe = a.pattern ? (/[*?{[]/.test(a.pattern) ? globToRegex(a.pattern) : new RegExp(a.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')) : null;
    let truncated = false;
    const rec = (dir, depth, pre) => {
      let es;
      try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      es.sort((x, y) => y.isDirectory() - x.isDirectory() || x.name.localeCompare(y.name));
      for (const e of es) {
        if (a.ignore_hidden && e.name.startsWith('.')) continue;
        if (out.length >= maxEntries) { truncated = true; return; }
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!patRe || patRe.test(e.name)) out.push(`${pre}${e.name}/`);
          if (depth > 1 && e.name !== 'node_modules' && e.name !== '.git') rec(p, depth - 1, pre + '  ');
        } else {
          if (patRe && !patRe.test(e.name)) continue;
          let s = 0; try { s = fs.statSync(p).size; } catch { /* */ }
          out.push(`${pre}${e.name}  (${s}B)`);
        }
      }
    };
    rec(d, a.depth || 1, '');
    return `${d} (${out.length}${truncated ? '+' : ''} entries)\n${out.join('\n')}${truncated ? `\n…[truncated at ${maxEntries} entries; narrow path, lower depth, or pass pattern]` : ''}`;
  });

  srv.tool('search_files', {
    description: 'Glob for file paths, e.g. "**/*.ts", "src/**/test_*.py". Newest first, paginated.',
    input: {
      pattern: str('glob'),
      path: str('subdir'),
      limit: num('max results per page (default 100, max 500)'),
      offset: num('0-based result offset for pagination (default 0)'),
    },
    required: ['pattern'],
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const root = ws.resolve(a.path || '.', { mustExist: true });
    const re = globToRegex(a.pattern);
    const hits = [];
    for (const f of walk(root, { includeHidden: a.pattern.includes('/.') || a.pattern.startsWith('.') })) {
      if (re.test(f.rel)) {
        let m = 0; try { m = fs.statSync(f.abs).mtimeMs; } catch { /* */ }
        hits.push({ rel: f.rel, m });
        if (hits.length > 5000) break;
      }
    }
    hits.sort((x, y) => y.m - x.m);
    const off = Math.max(0, a.offset || 0);
    const lim = Math.max(1, Math.min(500, a.limit || 100));
    if (!hits.length) return 'No files matched';
    const page = hits.slice(off, off + lim);
    const more = off + page.length < hits.length ? `\n…[showing ${off + 1}-${off + page.length} of ${hits.length}; use offset=${off + page.length}]` : `\n[${hits.length} total]`;
    return page.map((h) => h.rel).join('\n') + more;
  });

  srv.tool('grep_search', {
    description: 'Regex or literal search in file contents with pagination and char budget. mode: content (default) | files | count.',
    input: {
      pattern: str('JS regex (or plain text if literal=true)'),
      path: str('subdir/file'),
      glob: str('only files matching glob'),
      ignore_case: bool('case-insensitive'),
      whole_word: bool('match whole word boundaries (\\b...\\b)'),
      literal: bool('treat pattern as literal text instead of regex'),
      context: num('lines of context around each match'),
      mode: str('content (default) | files | count'),
      limit: num('max matches/entries to return (default 80, max 500)'),
      offset: num('0-based match offset for pagination (default 0)'),
      max_chars: num('max characters to return (default 20000, max 50000)'),
    },
    required: ['pattern'],
    annotations: { readOnlyHint: true },
  }, async (a) => grep(a));

  function grep(a) {
    const root = ws.resolve(a.path || '.', { mustExist: true });
    let pat = a.literal ? a.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : a.pattern;
    if (a.whole_word) pat = `\\b(?:${pat})\\b`;
    let re;
    try { re = new RegExp(pat, a.ignore_case ? 'i' : ''); }
    catch (e) { throw new Error(`Invalid regex "${a.pattern}": ${e.message} (tip: set literal=true for plain text)`); }

    const gre = a.glob ? globToRegex(a.glob) : null;
    const files = fs.statSync(root).isFile() ? [{ abs: root, rel: path.basename(root) }] : walk(root);
    const out = [];
    const lim = Math.max(1, Math.min(500, a.limit || 80));
    const off = Math.max(0, a.offset || 0);
    const maxChars = Math.max(500, Math.min(50000, a.max_chars || 20000));
    const ctx = Math.max(0, Math.min(10, a.context || 0));
    const fcount = new Map();
    let totalMatches = 0;
    let chars = 0;
    let charCapped = false;

    for (const f of files) {
      if (gre && !gre.test(f.rel)) continue;
      let buf; try { if (fs.statSync(f.abs).size > 2e6) continue; buf = fs.readFileSync(f.abs); } catch { continue; }
      if (isProbablyBinary(buf)) continue;
      const lines = buf.toString('utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(lines[i])) continue;
        totalMatches++;
        fcount.set(f.rel, (fcount.get(f.rel) || 0) + 1);
        if ((!a.mode || a.mode === 'content') && totalMatches > off && out.length < lim && !charCapped) {
          for (let j = Math.max(0, i - ctx); j <= Math.min(lines.length - 1, i + ctx); j++) {
            const lineStr = `${f.rel}${j === i ? ':' : '-'}${j + 1}${j === i ? ':' : '-'} ${lines[j].slice(0, 300)}`;
            if (out.length > 0 && chars + lineStr.length + 1 > maxChars) { charCapped = true; break; }
            out.push(lineStr);
            chars += lineStr.length + 1;
          }
        }
        if (totalMatches >= (off + lim) * 5 && totalMatches >= 1000) break;
      }
      if (totalMatches >= (off + lim) * 5 && totalMatches >= 1000) break;
    }

    if (a.mode === 'files') {
      const all = [...fcount.keys()];
      if (!all.length) return 'No matches';
      const page = all.slice(off, off + lim);
      return page.join('\n') + (off + page.length < all.length ? `\n…[showing ${off + 1}-${off + page.length} of ${all.length} files; use offset=${off + page.length}]` : `\n[${all.length} files, ${totalMatches} matches]`);
    }
    if (a.mode === 'count') {
      const all = [...fcount].map(([k, v]) => `${k}: ${v}`);
      if (!all.length) return 'No matches';
      const page = all.slice(off, off + lim);
      return page.join('\n') + (off + page.length < all.length ? `\n…[showing ${off + 1}-${off + page.length} of ${all.length} files; use offset=${off + page.length}]` : `\n[${all.length} files, ${totalMatches} matches]`);
    }
    if (!out.length) return totalMatches > 0 ? `No matches at offset ${off} (${totalMatches} total matches)` : 'No matches';
    const hasMore = charCapped || totalMatches > off + lim;
    const footer = `\n[${totalMatches} matches across ${fcount.size} files${hasMore ? `; showing from offset ${off}${charCapped ? ` (capped at ${maxChars} chars)` : ''}, use offset=${off + out.length} or narrow path/glob` : ''}]`;
    return out.join('\n') + footer;
  }

  srv.tool('find_definition', { description: 'Find where a function/class/method/const is defined (JS/TS/Py/Go/Rust/Java/C#/PHP/Ruby).', input: { name: str('symbol name'), path: str('subdir'), limit: num('default 40') }, required: ['name'], annotations: { readOnlyHint: true } }, async (a) => {
    const n = a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pat = `(?:^|\\s)(?:(?:export|public|private|protected|static|async|pub|pub\\(crate\\)|final|abstract|default)\\s+)*(?:function\\*?|class|interface|type|enum|struct|trait|impl|def|fn|func|const|let|var|module|object)\\s+(?:\\([^)]*\\)\\s*)?${n}\\b|(?:^|\\s)${n}\\s*[:=]\\s*(?:async\\s*)?(?:function|\\([^)]*\\)\\s*=>|\\w+\\s*=>)|^\\s*(?:(?:public|private|protected|static|async)\\s+)*${n}\\s*\\([^)]*\\)\\s*(?:\\{|:|=>)`;
    return grep({ pattern: pat, path: a.path, mode: 'content', limit: a.limit || 40 });
  });

  // ─────────────── terminal
  const shellCmd = (cmd) => process.platform === 'win32' ? [cfg.terminal.shell || 'powershell.exe', ['-NoProfile', '-Command', cmd]] : [cfg.terminal.shell || (fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh'), ['-c', cmd]];
  function startProc(cmd, cwd) {
    for (const d of cfg.terminal.denylist) if (d.test(cmd)) throw new Error(`Command blocked by COMMAND_DENYLIST (${d})`);
    const [sh, args] = shellCmd(cmd); const id = ++procSeq;
    const child = spawn(sh, args, { cwd, env: { ...process.env, FORCE_COLOR: '0', CI: process.env.CI || '1' }, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    const p = { id, cmd, child, out: '', read: 0, done: false, code: null, started: Date.now() };
    const add = (d) => { p.out += d.toString(); if (p.out.length > 400000) { const cut = p.out.length - 300000; p.out = p.out.slice(cut); p.read = Math.max(0, p.read - cut); } };
    child.stdout.on('data', add); child.stderr.on('data', add);
    child.on('close', (c, s) => { p.done = true; p.code = c ?? s; }); child.on('error', (e) => { add(`spawn error: ${e.message}\n`); p.done = true; p.code = -1; });
    procs.set(id, p); return p;
  }
  const killProc = (p, sig = 'SIGTERM') => { try { process.platform === 'win32' ? spawn('taskkill', ['/pid', String(p.child.pid), '/T', '/F']) : process.kill(-p.child.pid, sig); } catch { try { p.child.kill(sig); } catch { /* */ } } };
  const newOut = (p, peek) => { const s = p.out.slice(p.read); if (!peek) p.read = p.out.length; return s; };
  const shapeOut = (raw, { maxChars = 12000, tailOnly = 0 } = {}) => {
    const s = tailOnly > 0 ? tailLines(raw, tailOnly) : raw;
    return truncate(s, Math.max(500, Math.min(40000, maxChars)), 'middle');
  };

  srv.tool('execute_command', {
    description: 'Run a shell command in the workspace (builds, tests, linters, git, npm/pip...). Output streams back live and is capped (default 12k chars) to avoid prompt bloat; use command_output for full buffer.',
    input: {
      command: str('shell command'),
      cwd: str('subdir (default workspace root)'),
      timeout_seconds: num('wait this long before backgrounding (default COMMAND_TIMEOUT_SECONDS)'),
      background: bool('return immediately with an id (dev servers, watchers)'),
      notify: bool('send progress tails to WhatsApp'),
      max_chars: num('max output chars to return (default 12000, max 40000)'),
      tail_lines: num('return only the last N lines of output'),
    },
    required: ['command'],
  }, async (a, ctx) => {
    const p = startProc(a.command, ws.resolve(a.cwd || '.', { mustExist: true }));
    if (a.background) { await sleep(1200); return `Started background command id=${p.id}\n${shapeOut(newOut(p), { maxChars: a.max_chars || 4000, tailOnly: a.tail_lines || 0 })}`; }
    const limit = (a.timeout_seconds || cfg.terminal.timeoutSec) * 1000; const t0 = Date.now(); let lastN = 0;
    ctx.signal.addEventListener('abort', () => killProc(p), { once: true });
    while (!p.done && Date.now() - t0 < limit && !ctx.signal.aborted) {
      await sleep(1000);
      if (Date.now() - lastN > 5000) { lastN = Date.now(); const tail = tailLines(p.out, 8); ctx.progress(`$ ${a.command.slice(0, 60)} (${fmtDuration(Date.now() - t0)})\n${tail}`); if (a.notify) await progress(`⚙️ ${a.command.slice(0, 60)} (${fmtDuration(Date.now() - t0)})\n${tailLines(p.out, 6)}`).catch(() => {}); }
      if (box.peek()) break; // user wrote something → hand control back so you can read it
    }
    const raw = newOut(p);
    const maxChars = a.max_chars || 12000;
    const out = shapeOut(raw, { maxChars, tailOnly: a.tail_lines || 0 });
    const moreHint = raw.length > maxChars ? `\n…[full output ${raw.length} chars; use command_output id=${p.id} all=true offset=0]` : '';
    if (!p.done) return `⏳ Still running in background (id=${p.id}${box.peek() ? ', returned early: new WhatsApp message' : ''}). Use command_output id=${p.id}.\n${out}${moreHint}`;
    return { text: `exit code ${p.code} (${fmtDuration(Date.now() - p.started)})\n${out}${moreHint}`, isError: p.code !== 0 && p.code !== null };
  });

  srv.tool('command_output', {
    description: 'Read new or buffered output from a command with progressive offset/max_chars/tail_lines.',
    input: {
      id: num('process id'),
      wait_seconds: num('wait for output up to N s'),
      all: bool('read from the beginning of the stored buffer'),
      offset: num('0-based character offset (when reading full buffer)'),
      max_chars: num('max chars to return (default 12000, max 40000)'),
      tail_lines: num('return only the last N lines'),
    },
    required: ['id'],
  }, async (a) => {
    const p = procs.get(a.id); if (!p) throw new Error('unknown id'); const t0 = Date.now();
    while (!p.done && p.out.length === p.read && Date.now() - t0 < (a.wait_seconds || 0) * 1000) await sleep(500);
    const maxChars = Math.max(500, Math.min(40000, a.max_chars || 12000));
    if (a.offset !== undefined || a.all) {
      const off = Math.max(0, a.offset || 0);
      const slice = a.tail_lines ? tailLines(p.out, a.tail_lines) : p.out.slice(off, off + maxChars);
      const more = !a.tail_lines && off + slice.length < p.out.length ? `\n…[showing chars ${off}-${off + slice.length} of ${p.out.length}; use offset=${off + slice.length}]` : '';
      return `${p.done ? `exited ${p.code}` : 'running'}\n${slice}${more}`;
    }
    return `${p.done ? `exited ${p.code}` : 'running'}\n${shapeOut(newOut(p), { maxChars, tailOnly: a.tail_lines || 0 })}`;
  });
  srv.tool('command_input', { description: 'Send stdin text to a running command (answer prompts). Adds newline unless raw.', input: { id: num(''), text: str(''), raw: bool('') }, required: ['id', 'text'] }, async (a) => { const p = procs.get(a.id); if (!p || p.done) throw new Error('not running'); p.child.stdin.write(a.raw ? a.text : a.text + '\n'); await sleep(800); return truncate(newOut(p), 8000) || '(sent)'; });
  srv.tool('command_kill', { description: 'Terminate a background command.', input: { id: num('') }, required: ['id'] }, async (a) => { const p = procs.get(a.id); if (!p) throw new Error('unknown id'); killProc(p); await sleep(300); if (!p.done) killProc(p, 'SIGKILL'); return 'killed'; });
  srv.tool('command_list', { description: 'List processes started by this server.' }, async () => ({ json: [...procs].map(([id, p]) => ({ id, cmd: p.cmd.slice(0, 100), running: !p.done, code: p.code, age: fmtDuration(Date.now() - p.started) })) }));

  // ─────────────── WhatsApp tools
  async function progress(text, force) {
    const gap = cfg.wa.progressMinInterval * 1000;
    if (!force && Date.now() - lastProgressAt < gap) return false;
    if (!force && text === lastProgressText) return false;
    lastProgressAt = Date.now(); lastProgressText = text; await say(text); return true;
  }
  srv.tool('whatsapp_send', { description: 'Send a WhatsApp message to the user (auto-split at 4000 chars). Use for answers, questions, final summaries. To also speak a part as a voice note, wrap it: [voice]short spoken text[/voice] — the server converts that part to a voice note automatically (text around it is sent as text, in order). Use voice only when the situation calls for it (see PLAYBOOK §4b).', input: { text: str('message (WhatsApp *bold* _italic_ ```code```); optional [voice]…[/voice] parts become voice notes'), reply_to: str('message id to quote') }, required: ['text'] }, async (a) => {
    const parts = splitVoiceTags(a.text);
    if (!parts.some((p) => p.voice)) {
      const ids = await say(a.text, { replyTo: a.reply_to });
      return ids[0] === 'queued' ? '⏳ queued: the user has not messaged the agent chat yet, so WhatsApp has no recipient. It is delivered automatically after their first message — do NOT retry; just call whatsapp_wait_for_message.' : `sent (${wa.limits.messages.remaining()} sends left this minute)`;
    }
    const report = [];
    let first = true;
    for (const p of parts) {
      if (!p.voice) { await say(p.text.trim(), { replyTo: first ? a.reply_to : undefined }); report.push('text'); }
      else {
        try { const r = await sendVoice(p.text, { tag: tag() }); report.push(`🎙 voice (${r.duration}s)`); }
        catch (e) { await say(p.text.trim()); report.push(`voice failed (${e.message}); sent as text`); }
      }
      first = false;
    }
    return `sent: ${report.join(' → ')}`;
  });
  srv.tool('whatsapp_send_voice', { description: 'Send a WhatsApp VOICE NOTE (spoken, Microsoft Edge TTS). Use sparingly: when the user sent a voice note and a short spoken reply fits, or they asked to be told verbally / cannot read. Keep it short (≤ 3 sentences, ≤ 600 chars). Never for code, paths, commands, lists, tables or links — send those as text. Address the user as "Sir".', input: { text: str('what to say (plain words, no markdown)'), voice: str(`optional Edge voice, default ${cfg.tts.voice}`), caption: str('optional text sent along with it') }, required: ['text'] }, async (a) => {
    if (a.caption) await say(a.caption);
    const r = await sendVoice(a.text, { voice: a.voice, tag: tag() });
    return `🎙 voice note sent (${r.duration}s, ${r.voice})`;
  });
  srv.tool('whatsapp_progress', { description: 'Realtime status update to WhatsApp, rate-limited (default 1 per 15s; extra calls are skipped, not queued). Call after each meaningful step.', input: { text: str('short status, e.g. "✅ tests pass 42/42 — now fixing lint"'), force: bool('bypass throttle') }, required: ['text'] }, async (a) => (await progress(a.text, a.force)) ? 'sent' : 'skipped (throttled) — keep working');
  srv.tool('whatsapp_send_file', { description: 'Send ANY file to the user on WhatsApp: .md, .pdf, images, docs, code, zips, logs. `path` can be an absolute path, workspace-relative path, bare filename (searched in workspace), glob (**/*.pdf) or a FOLDER (auto-zipped, node_modules/.git excluded). Images ≤5MB JPEG/PNG go as photos, mp4/audio as media, everything else as a document. Max 16MB each, 8 files per call. Secret files (.env, keys) are refused.', input: { path: str('file | folder | glob | filename'), paths: { type: 'array', items: { type: 'string' }, description: 'several files at once' }, caption: str('optional caption'), kind: str('auto|image|video|audio|document (default auto)') } }, async (a) => { const specs = [...(a.paths || []), ...(a.path ? [a.path] : [])]; if (!specs.length) throw new Error('path or paths required'); const r = await sendMany(specs, a.caption, a.kind); return { text: r.join('\n'), isError: r.every((x) => x.startsWith('❌') || x.startsWith('🚫')) }; });
  srv.tool('whatsapp_typing', { description: 'No-op by design: "typing…" is shown automatically right before a real reply is sent, never on its own.' }, async () => 'typing is automatic: it appears only when a message is actually sent.');
  srv.tool('whatsapp_check_messages', { description: 'Non-blocking: fetch new WhatsApp messages (text + saved attachment paths). Call between steps of long tasks so the user can interject.' }, async () => { const m = box.take(); return m.length ? fmtMsgs(m) : 'No new messages.'; });
  srv.tool('whatsapp_wait_for_message', { description: `WATCHDOG / KEEP-ALIVE. Blocks (cheaply, no tokens) until the user sends a WhatsApp message, then returns it immediately. Default wait is long (${cfg.job.waitDefault}s, max ${cfg.job.waitMax}s) with heartbeats. If it returns "no_message" just call it again. Call this whenever done or idle — NEVER end your turn while job time remains.`, input: { seconds: num(`max block; default ${cfg.job.waitDefault}, max ${cfg.job.waitMax}. Omit it (best). Values below WAIT_MIN_SECONDS are raised to it.`) } }, async (a, ctx) => {
    waiting++;
    try {
      const left0 = job.until - Date.now();
      const ms = Math.max(1000, Math.min(Math.max(a.seconds || cfg.job.waitDefault, cfg.job.waitMin) * 1000, cfg.job.waitMax * 1000, left0 > 0 ? left0 : 1000)); const end = Date.now() + ms; let hb = 0;
      while (Date.now() < end && !box.peek() && !ctx.signal.aborted) {
        await box.wait(Math.min(10000, end - Date.now()), ctx.signal);
        if (Date.now() - hb > 10000) { hb = Date.now(); ctx.progress(`👀 watching WhatsApp… job time left ${fmtDuration(job.until - Date.now())}`); }
      }
      const msgs = box.take(); const left = job.until - Date.now();
      if (msgs.length) return `${fmtMsgs(msgs)}\n\n(job time left: ${fmtDuration(left)}) Reply with whatsapp_send / whatsapp_progress, do the work, then call whatsapp_wait_for_message again.`;
      if (left <= 0) return 'job_expired: the job time window ended. Send a final whatsapp_send summary. If you want to continue, call job_extend first.';
      return `no_message. Job open for ${fmtDuration(left)} more. Call whatsapp_wait_for_message again now — do not finish.`;
    } finally { waiting--; }
  });
  srv.tool('job_extend', { description: 'Set/extend how long the session stays open waiting for WhatsApp (hours from now). Also records the current goal.', input: { hours: num('default JOB_DEFAULT_HOURS'), goal: str('what you are working on') } }, async (a) => { job.until = Date.now() + (a.hours || cfg.job.defaultHours) * 3600e3; if (a.goal) job.goal = a.goal; return `job open until ${new Date(job.until).toISOString()} (${fmtDuration(job.until - Date.now())})`; });
  srv.tool('whatsapp_status', { description: 'WhatsApp connection diagnostics.' }, async () => ({ json: wa.info() }));

  // Watchdog: if you wrote and the agent session is not listening (ended / stuck), tell you on WhatsApp
  const watchdog = setInterval(async () => {
    try {
      const first = box.items[0];
      if (!first || waiting > 0 || !wa.creator || warnedId === first.id) return;
      const idleMin = (Date.now() - lastCall) / 60000, waitedMin = (Date.now() - Date.parse(first.timestamp || Date.now())) / 60000;
      if (idleMin < cfg.job.watchdogMin || waitedMin < 2 || [...procs.values()].some((p) => !p.done)) return;
      warnedId = first.id;
      await say(`⚠️ I got your message but the agent session isn't listening (no tool activity for ${Math.round(idleMin)} min — it likely ended or is stuck). Your messages are queued. Restart your client with the standby prompt, or send /status.`);
    } catch { /* */ }
  }, 30000).unref();

  const cleanup = () => { clearInterval(watchdog); for (const p of procs.values()) if (!p.done) killProc(p); };
  const isLive = () => waiting > 0 || (touched && Date.now() - lastCall < 120000);
  return { name, mcp: srv, box, ws, job, commandHandler, cleanup, isLive, lastSeen: () => (touched ? lastCall : 0) };
  }

  // ═══════════════ hub: agents, routing, commands
  const ensure = (a) => { if (!runtimes.has(a.name)) runtimes.set(a.name, buildAgent(a.name)); return runtimes.get(a.name); };
  for (const a of registry.agents) ensure(a);

  const row = (a, i, short) => {
    const rt = runtimes.get(a.name); const live = rt?.isLive(); const on = a.name === registry.active;
    if (short) return `${on ? '▶' : ''}${a.name}${live ? '🟢' : '⚪'}`;
    const seen = !live && rt?.lastSeen() ? ` (idle ${fmtDuration(Date.now() - rt.lastSeen())})` : !live ? ' (not connected)' : '';
    return `${on ? '▶' : ' '} ${i + 1}. ${a.name} ${live ? '🟢 live' : '⚪'}${seen}${rt?.ws.current ? ` — ${path.basename(rt.ws.current)}` : ''}${rt?.box.peek() ? ` · ${rt.box.peek()} unread` : ''}`;
  };
  const listText = (short) => short
    ? `🤖 ${registry.agents.map((a, i) => row(a, i, true)).join(' · ')} — switch: /use <name>`
    : `🤖 Agents (▶ receives your messages)\n${registry.agents.map((a, i) => row(a, i)).join('\n')}\nSwitch: /use <name or number>`;

  wa.commandHandler = async (msg) => {
    const [cmd, ...rest] = msg.text.trim().split(/\s+/); const arg = rest.join(' ').trim();
    if (cmd === '/agents' || cmd === '/list') return { reply: listText(false) };
    if (cmd === '/use' || cmd === '/switch') {
      if (!arg) return { reply: listText(false) };
      const a = registry.find(arg);
      if (!a) return { reply: `❌ no agent "${arg}"\n${listText(false)}` };
      registry.setActive(a.name);
      return { reply: `▶ Now chatting with *${a.name}* ${runtimes.get(a.name)?.isLive() ? '🟢' : '⚪ (not connected yet — it gets your messages as soon as it calls whatsapp_wait_for_message)'}\nOther agents keep working; if they write to you it is prefixed with [name] :` };
    }
    return activeRt().commandHandler(msg);
  };

  // WhatsApp -> ONLY the active agent's inbox. Other agents never see these messages.
  let lastListAt = 0;
  // "@claude text", "@claude @gemini text" or "@all text" -> deliver to those agents only (active agent unchanged)
  const parseMentions = (text) => {
    const names = []; let rest = String(text || '');
    for (let m; (m = rest.match(/^\s*@([A-Za-z0-9_-]+)\b[:,]?/));) { names.push(m[1]); rest = rest.slice(m[0].length); }
    return { names, rest: rest.trim() };
  };
  wa.router = (msg) => {
    const { names, rest } = parseMentions(msg.text);
    if (names.length) {
      const targets = new Map(); const bad = [];
      for (const n of names) {
        if (n.toLowerCase() === 'all') { for (const a of registry.agents) targets.set(a.name, a); continue; }
        const a = registry.find(n); if (a) targets.set(a.name, a); else bad.push(n);
      }
      if (bad.length || !rest) {
        wa.sendText(bad.length ? `❌ no agent: ${bad.map((b) => '@' + b).join(', ')}\n${listText(false)}` : 'Usage: @agent message  ·  @a @b message  ·  @all message', { quiet: true }).catch(() => {});
        return;
      }
      for (const a of targets.values()) (runtimes.get(a.name) || ensure(a)).box.push({ ...msg, text: rest, routedTo: a.name });
      return;
    }
    activeRt().box.push(msg);
    if (cfg.agents.listOnMessage && registry.agents.length > 1 && Date.now() - lastListAt > 15000) {
      lastListAt = Date.now();
      wa.sendText(listText(true), { quiet: true }).catch(() => {}); // quiet: no typing / no "seen" side effects
    }
  };

  const defaultMcp = runtimes.get(DEFAULT_AGENT).mcp;
  defaultMcp.healthInfo = () => ({ whatsapp: wa.info().status, active: registry.active, agents: registry.agents.map((a) => ({ name: a.name, live: runtimes.get(a.name)?.isLive() })) });

  const hub = {
    registry, runtimes, wa,
    serveHttp: ({ port, host }) => defaultMcp.serveHttp({ port, host, resolve: (tok) => { const a = registry.byToken(tok); return a ? runtimes.get(a.name)?.mcp || null : null; } }),
    serveStdio: (onEnd) => { defaultMcp.onStdinEnd = onEnd; defaultMcp.serveStdio(); },
    setBase: (base) => registry.setBase(base),
    describeAgents: () => registry.agents.map((a, i) => `${row(a, i)}\n     ${registry.url(a)}`).join('\n'),
    /** Terminal commands (npm run dev). Returns { out, copy? } where copy is put on the clipboard. */
    handleCli(line) {
      const [cmd, ...rest] = line.trim().split(/\s+/); const arg = rest.join(' ').trim();
      const pick = () => (arg ? registry.find(arg) : (registry.get(hub.lastCreated) || registry.get(registry.active)));
      try {
        if (cmd === '/new') {
          if (!arg) return { out: 'usage: /new <unique-name>   e.g. /new backend' };
          const a = registry.create(arg); ensure(a); hub.lastCreated = a.name;
          return { out: `✅ agent "${a.name}" created and live at:\n${registry.url(a)}\n(saved in agents.json. WhatsApp: /use ${a.name} to talk to it. Type /prompt to copy its standby prompt)`, copy: registry.url(a), copyNote: `MCP URL of "${a.name}"` };
        }
        if (cmd === '/prompt') {
          const a = pick();
          if (!a) return { out: `❌ no agent "${arg}"` };
          return { out: `prompt for "${a.name}":\n${buildPrompt(a.name)}`, copy: buildPrompt(a.name), copyNote: `standby prompt for "${a.name}"` };
        }
        if (cmd === '/url') {
          const a = pick();
          if (!a) return { out: `❌ no agent "${arg}"` };
          return { out: registry.url(a), copy: registry.url(a), copyNote: `MCP URL of "${a.name}"` };
        }
        if (cmd === '/list' || cmd === '/agents') return { out: hub.describeAgents() };
        if (cmd === '/use') { const a = registry.find(arg); if (!a) return { out: `❌ no agent "${arg}"` }; registry.setActive(a.name); return { out: `▶ active agent: ${a.name} (WhatsApp messages now go to it)` }; }
        if (cmd === '/rm') { const a = registry.remove(arg); runtimes.get(a.name)?.cleanup(); runtimes.delete(a.name); return { out: `🗑 removed "${a.name}" (its URL no longer works). Active: ${registry.active}` }; }
        if (cmd === '/help' || cmd === '/') return { out: '/new <name> create a new MCP URL (copied to clipboard) · /prompt [name] copy standby prompt · /url [name] copy URL · /list · /use <name> · /rm <name>' };
        return { out: `unknown command ${cmd}. Type /help` };
      } catch (e) { return { out: `❌ ${e.message}` }; }
    },
    onReady: async () => {
      await wa.start();
      const rt = activeRt();
      if (cfg.wa.announceStart && wa.creator) wa.sendText(`🟢 Agent MCP online. Active agent: ${registry.active}. Workspace: ${rt.ws.current || 'none — send /ws find <name>'}\nSend /help for commands${registry.agents.length > 1 ? ' · /agents to switch' : ''}.`, { quiet: true }).catch(() => {});
      wa.on('creator', () => wa.sendText(`✅ Verified. Workspace: ${activeRt().ws.current || 'none — /ws find <name>'}. /help for commands.`).catch(() => {}));
    },
    cleanup: () => { for (const r of runtimes.values()) r.cleanup(); transcriber.stop(); wa.stopped = true; },
  };
  return hub;
}
