/**
 * Multi-agent support: several named MCP endpoints (one per coding agent) share ONE WhatsApp chat.
 *  - AgentRegistry : persistent list {name, token, url} in <stateDir>/agents.json + which one is active
 *  - AgentInbox    : the private inbox of one agent (messages are routed only to the active agent)
 *  - buildPrompt   : the standby prompt to paste into a new agent
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJson, writeJson } from './util.js';

export const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const DEFAULT_AGENT = 'default';

export class AgentRegistry {
  constructor({ stateDir, defaultToken, port, host }) {
    this.file = path.join(stateDir, 'agents.json');
    this.stateDir = stateDir;
    const s = readJson(this.file, {});
    this.agents = (Array.isArray(s.agents) ? s.agents : []).filter((a) => a && NAME_RE.test(a.name || '') && a.token);
    this.active = s.active || DEFAULT_AGENT;
    this.base = '';                                   // public base (ngrok) once known, e.g. https://x.ngrok-free.app
    this.localBase = `http://${host}:${port}`;
    // the default agent always exists and always uses the MCP_AUTH_TOKEN from .env
    let d = this.agents.find((a) => a.name === DEFAULT_AGENT);
    if (!d) { d = { name: DEFAULT_AGENT, createdAt: new Date().toISOString() }; this.agents.unshift(d); }
    d.token = defaultToken;
    if (!this.get(this.active)) this.active = DEFAULT_AGENT;
    this._refresh();
  }

  _refresh() { for (const a of this.agents) a.url = this.url(a); this.save(); }
  save() { writeJson(this.file, { active: this.active, agents: this.agents }); }

  get(name) { const n = String(name || '').trim().toLowerCase(); return this.agents.find((a) => a.name === n) || null; }
  byToken(token) {
    const t = Buffer.from(String(token || ''));
    return this.agents.find((a) => { const b = Buffer.from(a.token); return b.length === t.length && crypto.timingSafeEqual(b, t); }) || null;
  }
  /** name, 1-based number, or unique prefix */
  find(q) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return null;
    if (/^\d+$/.test(s)) return this.agents[Number(s) - 1] || null;
    return this.get(s) || (this.agents.filter((a) => a.name.startsWith(s)).length === 1 ? this.agents.find((a) => a.name.startsWith(s)) : null);
  }
  url(a) { return `${this.base || this.localBase}/mcp/${a.token}`; }
  setBase(base) { this.base = String(base || '').replace(/\/+$/, ''); this._refresh(); }

  create(rawName) {
    const name = String(rawName || '').trim().toLowerCase();
    if (!NAME_RE.test(name)) throw new Error('name must be 1-32 chars: a-z, 0-9, "-" or "_" (e.g. /new backend)');
    if (this.get(name)) throw new Error(`an agent named "${name}" already exists`);
    const a = { name, token: crypto.randomBytes(24).toString('base64url'), createdAt: new Date().toISOString() };
    this.agents.push(a); this._refresh();
    return a;
  }
  remove(name) {
    const a = this.get(name);
    if (!a) throw new Error(`no agent "${name}"`);
    if (a.name === DEFAULT_AGENT) throw new Error('the default agent (MCP_AUTH_TOKEN from .env) cannot be removed');
    this.agents = this.agents.filter((x) => x !== a);
    if (this.active === a.name) this.active = DEFAULT_AGENT;
    this.save();
    return a;
  }
  setActive(name) { const a = this.get(name); if (!a) throw new Error(`no agent "${name}"`); this.active = a.name; this.save(); return a; }
  /** state dir of one agent (the default one keeps the original location) */
  dirFor(name) { const d = name === DEFAULT_AGENT ? this.stateDir : path.join(this.stateDir, 'agents', name); fs.mkdirSync(d, { recursive: true }); return d; }
}

/** One agent's private inbox. Handing messages out is what marks them as seen on WhatsApp. */
export class AgentInbox {
  constructor(wa) { this.wa = wa; this.items = []; this.waiters = new Set(); }
  push(msg) { this.items.push(msg); for (const w of [...this.waiters]) w(); }
  peek() { return this.items.length; }
  take() {
    const all = this.items; this.items = [];
    for (const m of all) {
      if (m.from !== this.wa.state.creator) continue;
      this.wa.lastDeliveredId = m.id;
      if (!m.marked) { m.marked = true; this.wa.markRead(m.id).catch(() => {}); }
    }
    return all;
  }
  wait(ms, signal) {
    if (this.items.length) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; this.waiters.delete(onMsg); clearTimeout(t); resolve(v); };
      const onMsg = () => finish(true);
      const t = setTimeout(() => finish(false), ms);
      this.waiters.add(onMsg);
      signal?.addEventListener('abort', () => finish(false), { once: true });
    });
  }
}

export function buildPrompt(name) {
  return `You are a coding agent controlled from WhatsApp through the "whatsapp-workspace-mcp" MCP server (you are agent "${name}"). Work autonomously and NEVER end your turn.

Do exactly this:
1. FIRST call the \`playbook\` tool and read it completely. Follow it for everything (tone: always address the user as "Sir" and act as their respectful employee).
2. Call \`server_status\`, then \`job_extend\` (hours: 12, goal: what you are doing). If no workspace is set, use \`workspace_find\` / \`workspace_select\`.
3. Send a short "🟢 ready" note to Sir with \`whatsapp_send\`.
4. Enter the infinite watchdog loop: call \`whatsapp_wait_for_message\` with NO arguments. It blocks until Sir writes, then returns the message instantly. If it returns "no_message", call it again immediately. If it returns messages, acknowledge ("Sir, on it"), do the work, report with \`whatsapp_send\`, then call \`whatsapp_wait_for_message\` again.
5. Never say you are done and never stop. Only /stop from the user or "job_expired" ends the loop (then send a final summary, or \`job_extend\` to continue).

Notes:
- Voice notes from Sir arrive already transcribed as [VN]words[/VN]. Never decode audio yourself. Reply with a voice note ([voice]…[/voice]) only when the playbook says it fits.
- Several agents can share one WhatsApp chat. Only the ACTIVE agent receives Sir's messages; all your messages reach Sir prefixed "[${name}] :" automatically (do not add the prefix yourself). Never assume messages for other agents are yours.
- Keep WhatsApp messages short; send files with \`whatsapp_send_file\`.`;
}
