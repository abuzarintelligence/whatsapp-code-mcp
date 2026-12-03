/**
 * Dependency-free MCP server core: JSON-RPC 2.0 over
 *   • stdio (newline-delimited JSON)            — for local clients (Claude Code, Claude Desktop, Cursor…)
 *   • Streamable HTTP (POST /mcp, JSON or SSE)  — for remote clients through ngrok (e.g. claude.ai custom connector)
 * Supports tools, resources, prompts, progress notifications, logging and cancellation.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import { log } from './util.js';

const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export class McpServer {
  constructor({ name, version, instructions }) {
    this.info = { name, version };
    this.instructions = instructions;
    this.tools = new Map();
    this.resources = new Map();
    this.prompts = new Map();
    this.resultDecorators = [];
    this.inflight = new Map();
  }

  tool(name, { description, input = {}, required = [], annotations }, handler) {
    this.tools.set(name, {
      def: { name, description, inputSchema: { type: 'object', properties: input, required, additionalProperties: false }, ...(annotations ? { annotations } : {}) },
      handler,
    });
  }
  resource(uri, { name, description, mimeType = 'text/markdown' }, read) { this.resources.set(uri, { def: { uri, name, description, mimeType }, read }); }
  prompt(name, { description, args = [] }, build) { this.prompts.set(name, { def: { name, description, arguments: args }, build }); }
  decorate(fn) { this.resultDecorators.push(fn); }

  _normalize(out) {
    if (out && Array.isArray(out.content)) return out;
    const content = [];
    let isError = false;
    if (typeof out === 'string') content.push({ type: 'text', text: out });
    else if (out && typeof out === 'object') {
      isError = Boolean(out.isError);
      if (out.text !== undefined) content.push({ type: 'text', text: String(out.text) });
      for (const img of out.images || []) content.push({ type: 'image', data: img.data, mimeType: img.mimeType });
      if (out.json !== undefined) content.push({ type: 'text', text: JSON.stringify(out.json, null, 2) });
      if (!content.length) content.push({ type: 'text', text: JSON.stringify(out, null, 2) });
    } else content.push({ type: 'text', text: String(out ?? 'ok') });
    return { content, ...(isError ? { isError: true } : {}) };
  }

  /** Handle one JSON-RPC message. `send` emits notifications (progress/logging) on the same channel. */
  async handle(msg, send) {
    const { id, method, params = {} } = msg || {};
    const isRequest = id !== undefined && id !== null;
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    try {
      switch (method) {
        case 'initialize': {
          const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[1];
          return reply({
            protocolVersion: v,
            capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false }, logging: {} },
            serverInfo: this.info,
            instructions: this.instructions,
          });
        }
        case 'notifications/initialized': case 'initialized': return null;
        case 'notifications/cancelled': { this.inflight.get(params.requestId)?.abort(); return null; }
        case 'ping': return reply({});
        case 'logging/setLevel': return reply({});
        case 'tools/list': return reply({ tools: [...this.tools.values()].map((t) => t.def) });
        case 'tools/call': {
          const t = this.tools.get(params.name);
          if (!t) return reply(this._normalize({ text: `Unknown tool: ${params.name}`, isError: true }));
          const ctrl = new AbortController();
          this.inflight.set(id, ctrl);
          const token = params._meta?.progressToken;
          let n = 0;
          const ctx = {
            signal: ctrl.signal,
            progress: (message, progress, total) => {
              if (token === undefined) return;
              send?.({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: progress ?? ++n, ...(total ? { total } : {}), message: String(message).slice(0, 2000) } });
            },
            log: (data, level = 'info') => send?.({ jsonrpc: '2.0', method: 'notifications/message', params: { level, logger: 'whatsapp-workspace-mcp', data } }),
          };
          let result;
          try { result = this._normalize(await t.handler(params.arguments || {}, ctx)); }
          catch (e) { result = this._normalize({ text: `Error: ${e.message}`, isError: true }); }
          finally { this.inflight.delete(id); }
          for (const d of this.resultDecorators) { try { result = (await d(params.name, result)) || result; } catch (e) { log('decorator', e.message); } }
          return reply(result);
        }
        case 'resources/list': return reply({ resources: [...this.resources.values()].map((r) => r.def) });
        case 'resources/templates/list': return reply({ resourceTemplates: [] });
        case 'resources/read': {
          const r = this.resources.get(params.uri);
          if (!r) return fail(-32002, `Resource not found: ${params.uri}`);
          return reply({ contents: [{ uri: params.uri, mimeType: r.def.mimeType, text: await r.read() }] });
        }
        case 'prompts/list': return reply({ prompts: [...this.prompts.values()].map((p) => p.def) });
        case 'prompts/get': {
          const p = this.prompts.get(params.name);
          if (!p) return fail(-32602, `Unknown prompt: ${params.name}`);
          return reply(await p.build(params.arguments || {}));
        }
        default:
          return isRequest ? fail(-32601, `Method not found: ${method}`) : null;
      }
    } catch (e) {
      log('handler error', e.stack || e.message);
      return isRequest ? fail(-32603, e.message) : null;
    }
  }

  // ───────────────────────────── stdio
  serveStdio() {
    let buf = '';
    const write = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let msg; try { msg = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
        const batch = Array.isArray(msg) ? msg : [msg];
        for (const m of batch) this.handle(m, write).then((r) => r && write(r));
      }
    });
    process.stdin.on('end', () => { log('stdin closed'); this.onStdinEnd?.(); });
    log('MCP stdio transport ready');
  }

  // ───────────────────────────── Streamable HTTP
  /**
   * `resolve(token)` (optional) maps a secret token to the McpServer that must answer it, so several
   * independent agents can share one port (one URL / token each). Without it, `authToken` protects this server.
   */
  serveHttp({ port, host, authToken, resolve }) {
    const sessions = new Set();
    const pick = (req, url) => {
      const h = req.headers.authorization || '';
      const parts = url.pathname.split('/').filter(Boolean);
      const cand = [h.replace(/^Bearer\s+/i, ''), url.searchParams.get('token') || '', ...parts].filter(Boolean);
      if (resolve) { for (const c of cand) { const t = resolve(c); if (t) return t; } return null; }
      if (!authToken) return this;
      return cand.some((c) => c.length === authToken.length && crypto.timingSafeEqual(Buffer.from(c), Buffer.from(authToken))) ? this : null;
    };
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://x');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
      res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
      if (url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, ...this.healthInfo?.() })); return; }
      if (url.pathname.startsWith('/.well-known/') || url.pathname === '/favicon.ico') { res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"not_found","note":"no OAuth; auth is the secret token in the URL path"}'); return; }
      const target = pick(req, url);
      if (!target) { res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'unauthorized' })); return; }
      if (req.method === 'DELETE') { sessions.delete(req.headers['mcp-session-id']); res.writeHead(204).end(); return; }
      if (req.method === 'GET') {
        if (String(req.headers.accept || '').includes('text/event-stream')) { res.writeHead(405, { Allow: 'POST, DELETE' }).end(); return; } // no server-initiated stream
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, server: target.info, hint: 'MCP endpoint — POST JSON-RPC here (Streamable HTTP).' })); return;
      }
      if (req.method !== 'POST') { res.writeHead(405).end(); return; }

      let body = '';
      for await (const c of req) { body += c; if (body.length > 20 * 1024 * 1024) { res.writeHead(413).end(); return; } }
      let msg; try { msg = JSON.parse(body); } catch { res.writeHead(400).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })); return; }
      const batch = Array.isArray(msg) ? msg : [msg];
      const hasRequest = batch.some((m) => m.id !== undefined && m.method);
      const headers = {};
      if (batch.some((m) => m.method === 'initialize')) { const sid = crypto.randomUUID(); sessions.add(sid); headers['Mcp-Session-Id'] = sid; }
      if (!hasRequest) { for (const m of batch) await target.handle(m); res.writeHead(202, headers).end(); return; }

      const wantsSse = String(req.headers.accept || '').includes('text/event-stream');
      if (wantsSse) {
        res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        const sse = (obj) => { if (!res.writableEnded) res.write(`event: message\ndata: ${JSON.stringify(obj)}\n\n`); };
        const ka = setInterval(() => { if (!res.writableEnded) res.write(': keepalive\n\n'); }, 15000);
        const ids = batch.filter((m) => m.id !== undefined).map((m) => m.id);
        req.on('close', () => { if (!res.writableEnded) for (const i of ids) target.inflight.get(i)?.abort(); });
        const results = await Promise.all(batch.map((m) => target.handle(m, sse)));
        for (const r of results) if (r) sse(r);
        clearInterval(ka); res.end();
      } else {
        const results = (await Promise.all(batch.map((m) => target.handle(m)))).filter(Boolean);
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(Array.isArray(msg) ? results : results[0]));
      }
    });
    server.requestTimeout = 0; server.headersTimeout = 60000; server.keepAliveTimeout = 75000;
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => { log(`MCP HTTP transport on http://${host}:${port}/mcp`); resolve(server); });
    });
  }
}
