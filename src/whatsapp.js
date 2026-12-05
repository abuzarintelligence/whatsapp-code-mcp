/**
 * Client for Meta's WhatsApp Agent Platform API (/agent/v1) — the API behind
 * "third-party agents" in WhatsApp (Settings → Agents → Create an agent → API key).
 *
 *   GET  /updates?offset&timeout&limit   long poll (no public URL / webhook needed). 204 = nothing new.
 *   POST /messages                       {messaging_product:"whatsapp", to, type:"text", text:{body}} | media by id
 *   POST /statuses                       read receipt (+ typing indicator). Succeeds only for the creator's messages.
 *   POST /media                          multipart: messaging_product, type(mime), file  → {id}
 *   GET  /media/{id}                     → {url, mime_type, sha256, file_size}; download url with the same bearer
 *
 * Limits per agent / minute: 12 messages, 12 statuses, 15 polls, 12 uploads. Text ≤ 4096, caption ≤ 1024.
 * Only one poller per key (a second one gets HTTP 409).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { RateWindow, sleep, log, chunkText, mimeFor, extFor, safeName, readJson, writeJson } from './util.js';

const MEDIA_KINDS = ['image', 'video', 'audio', 'document', 'sticker'];
const MB = 1024 * 1024;
const UPLOAD_LIMITS = { image: 5 * MB, video: 16 * MB, audio: 16 * MB, document: 16 * MB };
const IMAGE_OK = new Set(['image/jpeg', 'image/png']);
const VIDEO_OK = new Set(['video/mp4', 'video/3gpp']);
const AUDIO_OK = new Set(['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/ogg']);

export class WhatsAppError extends Error {
  constructor(msg, { status, code } = {}) { super(msg); this.status = status; this.code = code; }
}

export class WhatsApp extends EventEmitter {
  constructor(cfg, { stateDir, transcriber } = {}) {
    super();
    this.cfg = cfg;
    this.transcriber = transcriber || null;
    this.enabled = Boolean(cfg.apiKey);
    this.base = cfg.baseUrl;
    this.headers = { Authorization: `Bearer ${cfg.apiKey}` };
    this.fingerprint = crypto.createHash('sha256').update(cfg.apiKey || 'none').digest('hex').slice(0, 12);
    this.stateFile = path.join(stateDir, `wa-${this.fingerprint}.json`);
    this.lockFile = path.join(stateDir, `wa-${this.fingerprint}.lock`);
    this.historyFile = path.join(stateDir, 'whatsapp-history.jsonl');
    this.state = readJson(this.stateFile, { offset: null, creator: null, seen: [] });
    this.limits = { messages: new RateWindow(12), statuses: new RateWindow(12), updates: new RateWindow(14), media: new RateWindow(12) };
    this.inbox = [];          // pending messages not yet handed to the agent
    this.waiters = new Set(); // resolve fns of whatsapp_wait_for_message calls
    this.nonCreators = new Set();
    this.status = this.enabled ? 'starting' : 'disabled (no WHATSAPP_AGENT_TOKEN)';
    this.lastError = null;
    this.lastInboundId = null;
    this.lastPollAt = 0;
    this.sentCount = 0;
    this.receivedCount = 0;
    this.commandHandler = null;   // async (msg) => reply text | null  (server-side /commands)
    this.mediaDirFn = () => path.join(stateDir, 'inbox-media');
    this.stopped = false;
    this.pendingOut = [];   // messages written before the creator is known; flushed once you message the agent
    this.on('creator', () => this._flush());
  }

  async _flush() {
    const q = this.pendingOut; this.pendingOut = [];
    for (const t of q) { try { await this.sendText(t); } catch (e) { log('flush failed', e.message); } }
  }

  _save() { try { writeJson(this.stateFile, { ...this.state, seen: this.state.seen.slice(-300) }); } catch (e) { log('state save failed', e.message); } }

  get creator() { return this.state.creator; }

  // ───────────────────────────────── HTTP
  async _req(method, p, { json, form, query, timeoutMs = 30000, raw = false } = {}) {
    const url = new URL(this.base + p);
    if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const ctrl = new AbortController();
    // The timer covers the whole exchange (headers AND body). Clearing it after headers
    // lets a connection that dies mid-body hang the poll loop forever.
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: { ...this.headers, ...(json ? { 'Content-Type': 'application/json' } : {}) },
          body: json ? JSON.stringify(json) : form,
          signal: ctrl.signal,
        });
      } catch (e) {
        throw new WhatsAppError(`${method} ${p}: network error (${e.name === 'AbortError' ? 'timeout' : e.message})`, { status: 0 });
      }
      if (raw) return res;
      if (res.status === 204) return null;
      let text;
      try { text = await res.text(); } catch (e) {
        throw new WhatsAppError(`${method} ${p}: body read failed (${e.name === 'AbortError' ? 'timeout' : e.message})`, { status: 0 });
      }
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 500) }; }
      if (!res.ok) {
        const err = body?.error || {};
        throw new WhatsAppError(`${method} ${p}: HTTP ${res.status}${err.code ? ` code ${err.code}` : ''} ${err.message || ''}`.trim(), { status: res.status, code: err.code });
      }
      return body;
    } finally { clearTimeout(t); }
  }

  // ───────────────────────────────── polling
  _acquireLock() {
    try {
      const pid = Number(fs.readFileSync(this.lockFile, 'utf8'));
      if (pid && pid !== process.pid) { try { process.kill(pid, 0); return false; } catch { /* stale */ } }
    } catch { /* no lock */ }
    fs.writeFileSync(this.lockFile, String(process.pid));
    const release = () => { try { if (Number(fs.readFileSync(this.lockFile, 'utf8')) === process.pid) fs.unlinkSync(this.lockFile); } catch { /* */ } };
    process.once('exit', release);
    return true;
  }

  async start() {
    if (!this.enabled) { log('WhatsApp disabled: set WHATSAPP_AGENT_TOKEN in .env'); return; }
    if (!this._acquireLock()) {
      this.status = 'standby (another instance of this MCP is already polling this WhatsApp agent)';
      log(this.status);
      // retry periodically in case the other instance exits
      const iv = setInterval(() => { if (this._acquireLock()) { clearInterval(iv); this._loop(); } }, 30000);
      iv.unref();
      return;
    }
    this._startHeartbeat();
    this._loop();
  }

  // Periodic log line: keeps the console active (a Windows console in QuickEdit/selection
  // mode looks frozen when nothing is printed) and flags a stalled poll loop.
  _startHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      const idleSec = this.lastOkAt ? Math.round((Date.now() - this.lastOkAt) / 1000) : null;
      log(`heartbeat status=${this.status} lastPollOkSecAgo=${idleSec ?? 'never'}`);
      if (idleSec !== null && idleSec > 120 && !this.status.startsWith('auth error')) log(`warning: no successful poll for ${idleSec}s — still retrying`);
    }, 60000);
    this.heartbeat.unref();
  }

  async _loop() {
    this.status = 'connected';
    this.lastOkAt = this.lastOkAt || Date.now();
    let conflicts = [];
    if (this.state.offset === null) {
      // first run: skip backlog
      try { const r = await this._req('GET', '/updates', { query: { timeout: 0, limit: 1 } }); if (r?.next_offset !== undefined) { this.state.offset = r.next_offset; this._save(); } } catch (e) { this._onPollError(e); }
    }
    while (!this.stopped) {
      try {
        const since = Date.now() - this.lastPollAt;
        if (since < 4300) await sleep(4300 - since);
        await this.limits.updates.acquire();
        this.lastPollAt = Date.now();
        const r = await this._req('GET', '/updates', {
          query: { offset: this.state.offset ?? undefined, timeout: this.cfg.pollTimeout, limit: 50 },
          timeoutMs: (this.cfg.pollTimeout + 15) * 1000,
        });
        this.status = 'connected';
        this.lastError = null;
        this.lastOkAt = Date.now();
        if (!r) continue; // 204
        const msgs = [];
        for (const entry of r.entry || []) for (const ch of entry.changes || []) {
          if (ch.field !== 'messages' || !ch.value) continue;
          for (const m of ch.value.messages || []) msgs.push({ m, contacts: ch.value.contacts || [] });
        }
        for (const { m, contacts } of msgs) this._enqueueInbound(m, contacts);
        if (typeof r.next_offset === 'number') { this.state.offset = r.next_offset; this._save(); }
      } catch (e) {
        if (e.status === 409 || e.code === 1752041) {
          // A 409 is usually our own previous long-poll still held by Meta after a network drop,
          // so never give up: back off and keep retrying (a permanent stop needed a manual restart).
          conflicts = conflicts.filter((t) => Date.now() - t < 600000); conflicts.push(Date.now());
          const repeated = conflicts.length >= 3;
          this.status = repeated
            ? 'poll conflict (repeated): another client may be polling this agent key — retrying every 5 min'
            : 'poll conflict: another client is polling this agent key';
          if (repeated) log(this.status);
          await sleep(repeated ? 300000 : 60000);
        } else this._onPollError(e) && (await sleep(e.status === 429 ? 15000 : 5000));
        if (this.status.startsWith('auth error')) return;
      }
    }
  }

  _onPollError(e) {
    this.lastError = e.message;
    if (e.status === 401 || e.code === 190 || (e.status === 400 && e.code === 100 && /token|key/i.test(e.message))) {
      this.status = 'auth error: WhatsApp agent API key rejected — generate a new key in WhatsApp → Agents';
      log(this.status); return false;
    }
    if (e.status === 429) this.limits.updates.penalize(15);
    this.status = `retrying (${e.message})`;
    log('poll error:', e.message);
    return true;
  }

  async _authorize(m) {
    const sender = m.from;
    if (!sender) return false;
    if (this.cfg.allowAll || this.cfg.allowedUsers.includes(sender)) return true;
    if (sender === this.state.creator) return true;
    if (this.nonCreators.has(sender)) return false;
    // Meta accepts a read receipt only for the creator's own messages → authoritative check.
    // Only needed while the creator is still unknown (first contact); no typing indicator here.
    try {
      await this.markRead(m.id);
      this.state.creator = sender; this._save();
      log('agent creator confirmed by Meta');
      this.emit('creator', sender);
      return 'fresh';
    } catch (e) {
      if (e.status === 403 || e.code === 131005) { this.nonCreators.add(sender); log('dropped message from non-creator'); return false; }
      log('creator check failed (will accept if first sender):', e.message);
      if (!this.state.creator) { this.state.creator = sender; this._save(); return true; }
      return false;
    }
  }

  /**
   * Inbound messages are processed concurrently (a voice note's download + transcription does not hold up
   * the others), but are handed to the agent strictly in arrival order via a slot queue.
   */
  _enqueueInbound(m, contacts) {
    if (!this._slots) { this._slots = []; this._draining = false; }
    this._slots.push(this._handleInbound(m, contacts).catch((e) => { log('inbound handling failed:', e.message); return null; }));
    this._drainSlots();
  }

  async _drainSlots() {
    if (this._draining) return;
    this._draining = true;
    try {
      while (this._slots.length) {
        const msg = await this._slots[0];
        this._slots.shift();
        if (msg) await this._deliverInbound(msg).catch((e) => log('deliver failed:', e.message));
      }
    } finally { this._draining = false; }
  }

  async _handleInbound(m, contacts) {
    if (!m?.id || this.state.seen.includes(m.id)) return null;
    this.state.seen.push(m.id);
    const auth = await this._authorize(m);
    if (!auth) return null;
    // NOT marked as read here: the message is marked read only when it is handed to the agent (takeInbox)
    this.lastInboundId = m.id;
    this.receivedCount++;
    const msg = {
      id: m.id,
      from: m.from,
      name: contacts.find((c) => c.wa_id === m.from || c.user_id === m.from)?.profile?.name,
      timestamp: m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString(),
      type: m.type,
      text: '',
      files: [],
      replyTo: m.context?.id || m.context?.message_id || undefined,
    };
    if (m.type === 'text') msg.text = m.text?.body || '';
    else if (m.type === 'reaction') msg.text = `[reaction ${m.reaction?.emoji || ''} to ${m.reaction?.message_id || 'message'}]`;
    else if (m.type === 'location') msg.text = `[location ${m.location?.latitude},${m.location?.longitude} ${m.location?.name || ''}]`;
    else if (m.type === 'interactive' || m.type === 'button') msg.text = m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || JSON.stringify(m.interactive || m.button);
    else if (MEDIA_KINDS.includes(m.type)) {
      const obj = m[m.type] || {};
      msg.text = obj.caption || '';
      if (this.cfg.mediaEnabled && obj.id) {
        try {
          const saved = await this.downloadMedia(obj, m.type);
          msg.files.push(saved);
          if (m.type === 'audio' && this.transcriber?.enabled) {
            try {
              const t0 = Date.now();
              const tr = await this.transcriber.transcribe(saved.path);
              if (tr?.text) {
                // the agent gets the words already transcribed, so it never has to decode the audio itself
                msg.transcript = tr.text;
                const vn = `[VN]${tr.text}[/VN]`;
                msg.text = msg.text ? `${msg.text}\n${vn}` : vn;
                log(`voice note transcribed in ${Date.now() - t0}ms (${tr.clips ?? 1} clips, ${tr.duration}s audio)`);
              } else {
                msg.text += `${msg.text ? '\n' : ''}[VN](no speech detected)[/VN]`;
              }
            } catch (te) {
              log('audio transcription failed:', te.message);
              msg.text += `${msg.text ? '\n' : ''}[audio transcription failed: ${te.message}]`;
            }
          }
        }
        catch (e) { msg.text += `${msg.text ? '\n' : ''}[could not download ${m.type}: ${e.message}]`; }
      } else msg.text += ' [media download disabled]';
    } else msg.text = `[unsupported message type: ${m.type}]`;

    return msg;
  }

  /** Hands a fully prepared inbound message to the agent (called in arrival order). */
  async _deliverInbound(msg) {
    try { fs.appendFileSync(this.historyFile, JSON.stringify({ dir: 'in', ...msg }) + '\n'); } catch { /* */ }

    // server-side slash commands get an instant reply even while the agent is busy
    if (this.commandHandler && /^\s*\//.test(msg.text)) {
      try {
        const res = await this.commandHandler(msg);
        if (res?.reply) await this.sendText(res.reply).catch((e) => log('command reply failed', e.message));
        if (res && !res.forward) return;
      } catch (e) { log('command failed', e.message); }
    }
    if (this.router) { this.router(msg); return; } // multi-agent: the hub puts it into the ACTIVE agent's inbox
    this.inbox.push(msg);
    this.emit('message', msg);
    for (const w of [...this.waiters]) w();
  }

  // ───────────────────────────────── inbox for the agent
  // Handing messages to the agent is the moment they count as "seen" (blue ticks), not when they arrive.
  takeInbox() {
    const all = this.inbox; this.inbox = [];
    for (const m of all) if (m.from === this.state.creator && !m.marked) { m.marked = true; this.markRead(m.id).catch(() => {}); }
    return all;
  }
  peekInbox() { return this.inbox.length; }
  waitForMessage(ms, signal) {
    if (this.inbox.length) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; this.waiters.delete(onMsg); clearTimeout(t); resolve(v); };
      const onMsg = () => finish(true);
      const t = setTimeout(() => finish(false), ms);
      this.waiters.add(onMsg);
      signal?.addEventListener('abort', () => finish(false), { once: true });
    });
  }

  // ───────────────────────────────── outbound
  _to(to) {
    const r = to || this.state.creator;
    if (!r) throw new WhatsAppError('recipient unknown: send any message to your agent chat on WhatsApp once so the server can verify you');
    return r;
  }

  async markRead(messageId, { typing = false } = {}) {
    if (!messageId) return;
    if (!this.limits.statuses.tryAcquire()) throw new WhatsAppError('statuses: local budget exhausted', { status: 429 });
    const body = { messaging_product: 'whatsapp', status: 'read', message_id: messageId };
    if (typing) body.typing_indicator = { type: 'text' };
    await this._req('POST', '/statuses', { json: body });
  }

  /** "typing…" is shown only right before a real outgoing message (sendText/sendFile), never on its own. */
  async _typingForReply() {
    // attach to the last message that was actually handed to an agent (never mark an undelivered one as seen)
    if (!this.lastDeliveredId || this.state.creator == null) return;
    await this.markRead(this.lastDeliveredId, { typing: true }).catch(() => {});
  }

  async _post(payload) {
    await this.limits.messages.acquire();
    try {
      const r = await this._req('POST', '/messages', { json: { messaging_product: 'whatsapp', ...payload } });
      this.sentCount++;
      return r?.messages?.[0]?.id || null;
    } catch (e) {
      if (e.status === 429 || e.code === 130429) { this.limits.messages.penalize(15); await sleep(15000); return this._post(payload); }
      throw e;
    }
  }

  async sendText(text, { to, replyTo, quiet } = {}) {
    if (!this.enabled) throw new WhatsAppError('WhatsApp is not configured (WHATSAPP_AGENT_TOKEN missing)');
    if (!to && !this.state.creator) {
      this.pendingOut.push(String(text)); if (this.pendingOut.length > 20) this.pendingOut.shift();
      return ['queued'];
    }
    const recipient = this._to(to);
    if (!quiet) await this._typingForReply();
    const ids = [];
    for (const chunk of chunkText(text, 4000)) {
      const p = { to: recipient, type: 'text', text: { body: chunk } };
      if (replyTo && !ids.length) p.context = { message_id: replyTo };
      ids.push(await this._post(p));
    }
    try { fs.appendFileSync(this.historyFile, JSON.stringify({ dir: 'out', timestamp: new Date().toISOString(), text: String(text).slice(0, 2000) }) + '\n'); } catch { /* */ }
    return ids;
  }

  async uploadMedia(buf, mime, filename) {
    await this.limits.media.acquire();
    const form = new FormData();
    form.set('messaging_product', 'whatsapp');
    form.set('type', mime);
    form.set('file', new Blob([buf], { type: mime }), filename);
    const r = await this._req('POST', '/media', { form, timeoutMs: 120000 });
    if (!r?.id) throw new WhatsAppError('media upload: no id returned');
    return r.id;
  }

  /** Send any local file. Images (jpeg/png ≤5MB), video (mp4/3gp), audio go as media; everything else (md, pdf, docx, zip, webp, svg, code…) as a document. */
  async sendFile(filePath, { caption, kind, to, filename } = {}) {
    if (!this.enabled) throw new WhatsAppError('WhatsApp is not configured');
    const recipient = this._to(to);
    await this._typingForReply();
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) throw new WhatsAppError('not a file');
    if (stat.size === 0) throw new WhatsAppError('file is empty');
    if (stat.size > 16 * MB) throw new WhatsAppError(`file too large for WhatsApp (${(stat.size / MB).toFixed(1)} MB > 16 MB). Send a folder/zip of smaller parts or compress it.`);
    const fd = fs.openSync(filePath, 'r'); const head = Buffer.alloc(16); fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
    let mime = mimeFor(filePath);
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e) mime = 'image/png';
    else if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) mime = 'image/jpeg';
    else if (head.slice(0, 4).toString() === '%PDF') mime = 'application/pdf';
    else if (head.slice(4, 8).toString() === 'ftyp' && !AUDIO_OK.has(mime)) mime = 'video/mp4';
    if (!kind || kind === 'auto') {
      if (IMAGE_OK.has(mime) && stat.size <= UPLOAD_LIMITS.image) kind = 'image';
      else if (VIDEO_OK.has(mime)) kind = 'video';
      else if (AUDIO_OK.has(mime)) kind = 'audio';
      else kind = 'document';
    }
    if (kind === 'image' && (!IMAGE_OK.has(mime) || stat.size > UPLOAD_LIMITS.image)) kind = 'document';
    const name = filename || path.basename(filePath);
    const attempt = async (k, m) => {
      if (k === 'document' && !/^(application\/(pdf|msword|vnd\.)|text\/plain)/.test(m)) m = m.startsWith('text/') ? 'text/plain' : 'application/octet-stream';
      const id = await this.uploadMedia(fs.readFileSync(filePath), m, name);
      let cap = caption || '';
      if ((k === 'audio' && cap) || cap.length > 1024) { await this.sendText(cap, { to: recipient }); cap = ''; }
      const obj = { id };
      if (cap) obj.caption = cap;
      if (k === 'document') obj.filename = name;
      return this._post({ to: recipient, type: k, [k]: obj });
    };
    try { return await attempt(kind, mime); }
    catch (e) {
      if (kind !== 'document' && [100, 131053, 131009].includes(e.code)) return attempt('document', 'application/octet-stream'); // media type refused → send as plain document
      throw e;
    }
  }

  async downloadMedia(obj, kind) {
    await this.limits.media.acquire();
    const info = await this._req('GET', `/media/${encodeURIComponent(obj.id)}`);
    if (!info?.url) throw new WhatsAppError('media lookup returned no url');
    const u = new URL(info.url);
    const baseHost = new URL(this.base).hostname;
    const okHost = u.hostname === 'lookaside.fbsbx.com' || u.hostname.endsWith('.fbsbx.com') || u.hostname === baseHost;
    if (!okHost || (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname))) throw new WhatsAppError('untrusted media host');
    if (info.file_size && info.file_size > this.cfg.maxInboundBytes) throw new WhatsAppError('media too large');
    const res = await fetch(u, { headers: this.headers, redirect: 'error' });
    if (!res.ok) throw new WhatsAppError(`media download HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > this.cfg.maxInboundBytes) throw new WhatsAppError('media too large');
    const mime = (obj.mime_type || info.mime_type || 'application/octet-stream').split(';')[0].trim();
    const dir = this.mediaDirFn();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    let base = obj.filename ? safeName(obj.filename) : `${kind}${extFor(mime)}`;
    if (!path.extname(base)) base += extFor(mime);
    const file = path.join(dir, `${stamp}_${base}`);
    fs.writeFileSync(file, buf);
    return { path: file, kind, mime, size: buf.length, filename: obj.filename || path.basename(file), voice: Boolean(obj.voice) };
  }

  info() {
    return {
      enabled: this.enabled,
      status: this.status,
      creatorVerified: Boolean(this.state.creator),
      pendingInbox: this.inbox.length,
      received: this.receivedCount,
      sent: this.sentCount,
      sendBudgetLeftThisMinute: this.limits.messages.remaining(),
      lastError: this.lastError,
    };
  }
}
