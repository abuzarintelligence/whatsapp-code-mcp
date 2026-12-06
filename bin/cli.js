#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildConfig } from '../src/config.js';
import { createServer } from '../src/server.js';
import { log, sleep } from '../src/util.js';
import { copyToClipboard } from '../src/clipboard.js';
import readline from 'node:readline';

const argv = process.argv.slice(2);
const cfg = buildConfig(argv);
const srv = createServer(cfg);

if (cfg.doctor) {
  console.log(JSON.stringify({ envFiles: cfg.envFiles, whatsappToken: cfg.wa.apiKey ? 'set' : 'MISSING', ngrokToken: cfg.ngrokAuthtoken ? 'set' : 'missing', workspace: cfg.workspace.initial || '(none, select at runtime)', http: `${cfg.httpHost}:${cfg.httpPort}`, node: process.version }, null, 2));
  process.exit(0);
}

// ───────────────────────── ngrok: project-local v3 binary, project-owned config, health watchdog that reconnects
const EXE = process.platform === 'win32' ? 'ngrok.exe' : 'ngrok';
const binDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'ngrok'); // project-local; nothing global is used
// Our own ngrok config. Passing it with --config stops ngrok from parsing the machine-wide ngrok.yml (which may be broken).
// The token itself always comes from this project's .env via --authtoken.
const ngrokConfigFile = path.join(cfg.stateDir, 'ngrok.yml');
const ngrokMajor = (bin) => { const r = spawnSync(bin, ['version'], { encoding: 'utf8', timeout: 8000 }); if (r.error) return null; const m = `${r.stdout}${r.stderr}`.match(/(\d+)\.\d+\.\d+/); return m ? Number(m[1]) : (r.status === 0 ? 0 : null); };
function ngrokCandidates() {
  const c = []; const add = (p) => { if (p && !c.includes(p) && fs.existsSync(p)) c.push(p); };
  add(cfg.ngrokBin && /[\\/]/.test(cfg.ngrokBin) ? cfg.ngrokBin : null); // only an explicit full path from .env
  add(path.join(binDir, EXE));                                             // the project-local copy
  return c;
}
async function downloadNgrok() {
  const map = { win32: { x64: 'windows-amd64', arm64: 'windows-arm64', ia32: 'windows-386' }, darwin: { x64: 'darwin-amd64', arm64: 'darwin-arm64' }, linux: { x64: 'linux-amd64', arm64: 'linux-arm64', arm: 'linux-arm', ia32: 'linux-386' } };
  const t = map[process.platform]?.[process.arch]; if (!t) throw new Error(`no ngrok build for ${process.platform}/${process.arch}`);
  const ext = process.platform === 'win32' ? 'zip' : 'tgz'; const url = `https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-${t}.${ext}`;
  log(`downloading ngrok v3 (${t}) … ${url}`);
  const res = await fetch(url); if (!res.ok) throw new Error(`download HTTP ${res.status}`);
  fs.mkdirSync(binDir, { recursive: true }); const arch = path.join(binDir, `ngrok-dl.${ext}`);
  fs.writeFileSync(arch, Buffer.from(await res.arrayBuffer()));
  let r = spawnSync('tar', ['-xf', arch, '-C', binDir]);
  if (r.status !== 0 && process.platform === 'win32') r = spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force -LiteralPath '${arch}' -DestinationPath '${binDir}'`]);
  try { fs.unlinkSync(arch); } catch { /* */ }
  const bin = path.join(binDir, EXE); if (!fs.existsSync(bin)) throw new Error('could not extract ngrok archive');
  try { fs.chmodSync(bin, 0o755); } catch { /* */ }
  return bin;
}
async function findNgrok() {
  for (const c of ngrokCandidates()) { const v = ngrokMajor(c); if (v >= 3) return c; log(`ignoring ${c} (${v === null ? 'not runnable' : `ngrok v${v} is too old`})`); }
  return downloadNgrok();
}
const killOtherNgrok = () => (process.platform === 'win32' ? spawnSync('taskkill', ['/F', '/IM', 'ngrok.exe']) : spawnSync('pkill', ['-x', 'ngrok']));

/** The live tunnel: { child, base } while up, null while down. */
let tunnel = null;
let connecting = false, retryTimer = null, healthTimer = null;
const HEALTH_FAILS_BEFORE_RESTART = 2;

/** Start one ngrok attempt. Resolves {url} when the tunnel is up, or {err} with ngrok's own output. */
function runNgrok(bin, domainFlag) {
  return new Promise((resolve) => {
    const args = ['http', `127.0.0.1:${cfg.httpPort}`, '--config', ngrokConfigFile, '--authtoken', cfg.ngrokAuthtoken, '--log', 'stdout', '--log-format', 'json'];
    if (cfg.ngrokDomain && domainFlag) args.push(domainFlag, cfg.ngrokDomain.replace(/^https?:\/\//, '').replace(/\/+$/, ''));
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); if (!v.url) { try { child.kill(); } catch { /* */ } } resolve({ ...v, out, child }); };
    const onData = (d) => {
      const t = String(d); out = (out + t).slice(-3000);
      for (const line of t.split('\n')) { const m = line.match(/"msg":"started tunnel".*?"url":"(https:[^"]+)"/) || line.match(/"url":"(https:\/\/[^"]+)".*?"msg":"started tunnel"/); if (m) finish({ url: m[1] }); }
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('error', (e) => { out += e.message; finish({ err: e.message }); });
    child.on('exit', () => finish({ err: 'ngrok exited' }));
    const timer = setTimeout(() => finish({ err: 'timeout waiting for tunnel' }), 25000);
  });
}
const ngrokError = (out) => (out.match(/ERR_NGROK_\d+[^\n"]*/) || out.match(/"err":"([^"]+)"/) || out.match(/ERROR:[^\n]+/) || [''])[0].slice(0, 300);

/** Brings the tunnel up. Returns 'up' | 'retry' (transient, try again later) | 'fatal' (config problem, don't loop). */
async function startNgrok() {
  if (!cfg.ngrokAuthtoken) { log('NGROK_AUTHTOKEN missing in this project\'s .env — skipping tunnel'); return 'fatal'; }
  let bin;
  try { bin = await findNgrok(); } catch (e) { log(`could not get ngrok (${e.message}). Download ngrok v3 manually from https://ngrok.com/download and either put ngrok${process.platform === 'win32' ? '.exe' : ''} into ${binDir} or set NGROK_BIN=<full path> in .env`); return 'retry'; }
  fs.writeFileSync(ngrokConfigFile, 'version: "3"\n');
  const help = spawnSync(bin, ['http', '--help'], { encoding: 'utf8', timeout: 8000 }); const ht = `${help.stdout}${help.stderr}`;
  const flag = ht.includes('--url') ? '--url' : ht.includes('--domain') ? '--domain' : null;
  log(`using ngrok: ${bin}${cfg.ngrokDomain ? ` (domain flag: ${flag || 'unsupported, ignoring NGROK_DOMAIN'})` : ''}`);
  let useDomain = Boolean(cfg.ngrokDomain && flag), killed = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await runNgrok(bin, useDomain ? flag : null);
    if (r.url) {
      const base = r.url.replace(/\/$/, ''); srv.setBase(base); log(`ngrok tunnel ${base} -> 127.0.0.1:${cfg.httpPort}`); log(`MCP URL for remote clients (default agent):  ${base}/mcp/${cfg.authToken}`);
      tunnel = { child: r.child, base };
      r.child.once('exit', (code) => { if (tunnel?.child === r.child) onTunnelLost(`ngrok process exited (${code})`); });
      startHealthWatch(tunnel);
      return 'up';
    }
    const e = ngrokError(r.out); log(`ngrok attempt failed: ${e || r.err}`);
    if (/ERR_NGROK_108|simultaneous/i.test(r.out) && !killed && !/^(0|false|no)$/i.test(process.env.NGROK_KILL_OTHERS || '')) { log('free plan allows 1 ngrok session — stopping other ngrok processes and retrying (set NGROK_KILL_OTHERS=false to disable)'); killOtherNgrok(); killed = true; await sleep(2500); continue; }
    if (useDomain && /ERR_NGROK_(314|334|7\d\d)|domain|hostname|url|not found|reserved|flag/i.test(r.out)) { log('custom domain rejected — retrying with a random ngrok URL'); useDomain = false; continue; }
    if (/ERR_NGROK_105|ERR_NGROK_107|authentication failed/i.test(r.out)) { log('NGROK_AUTHTOKEN looks invalid — copy it from https://dashboard.ngrok.com/get-started/your-authtoken'); return 'fatal'; }
    break;
  }
  log(`tunnel failed. Run it manually in another terminal:  "${bin}" http 127.0.0.1:${cfg.httpPort}`);
  return 'retry';
}

/** Health probe through the public URL: a dead network or a dropped tunnel shows up here even while the ngrok process is still alive. */
async function probeTunnel(base) {
  try {
    const res = await fetch(`${base}/health`, { headers: { 'ngrok-skip-browser-warning': '1' }, signal: AbortSignal.timeout(10000) });
    await res.body?.cancel();
    return res.headers.get('ngrok-error-code') !== 'ERR_NGROK_3200'; // 3200 = "tunnel offline" from ngrok's edge
  } catch { return false; }
}

/** Watchdog: probes the live tunnel every NGROK_HEALTH_INTERVAL_SECONDS; after consecutive failures it tears the tunnel down and reconnects. */
function startHealthWatch(me) {
  clearTimeout(healthTimer);
  let failures = 0;
  const tick = async () => {
    if (tunnel !== me) return; // superseded by a newer tunnel, or already lost
    if (await probeTunnel(me.base)) failures = 0;
    else {
      failures++; log(`tunnel health check failed (${failures}/${HEALTH_FAILS_BEFORE_RESTART})`);
      if (failures >= HEALTH_FAILS_BEFORE_RESTART) return onTunnelLost('health check failed');
    }
    if (tunnel === me) healthTimer = setTimeout(tick, cfg.ngrokHealthSec * 1000);
  };
  healthTimer = setTimeout(tick, cfg.ngrokHealthSec * 1000);
}

/** Single place that handles a dead tunnel: stop the old process, unpublish the URL, reconnect. */
function onTunnelLost(reason) {
  if (!tunnel) return;
  log(`ngrok tunnel lost (${reason}) — reconnecting, will keep retrying until the network is back`);
  const { child } = tunnel; tunnel = null;
  clearTimeout(healthTimer);
  try { child.kill(); } catch { /* already gone */ }
  srv.setBase('');
  keepNgrokUp();
}

/** Keeps the tunnel alive: retries transient failures with a growing delay (10 s → 60 s cap). */
async function keepNgrokUp(backoffMs = 0) {
  if (tunnel || connecting) return;
  clearTimeout(retryTimer);
  connecting = true;
  let result;
  try { result = await startNgrok(); } finally { connecting = false; }
  if (result === 'retry') {
    const next = Math.min(60000, Math.max(10000, backoffMs * 2));
    log(`ngrok not up — retrying in ${Math.round(next / 1000)}s`);
    retryTimer = setTimeout(() => keepNgrokUp(next), next);
  }
}

process.on('exit', () => { try { tunnel?.child.kill(); } catch { /* */ } });
process.on('SIGINT', () => { srv.cleanup(); process.exit(0); });
process.on('SIGTERM', () => { srv.cleanup(); process.exit(0); });
process.on('uncaughtException', (e) => log('uncaught', e.stack || e.message));
process.on('unhandledRejection', (e) => log('unhandled', e?.stack || e));

if (argv.includes('--install-ngrok')) { // used by `npm install` (postinstall) and `npm run setup`; never fails the install
  try { log(`ngrok ready: ${await findNgrok()}`); } catch (e) { log(`ngrok download skipped (${e.message}) — it will be retried on first --ngrok run`); }
  process.exit(0);
}

if (cfg.http) {
  await srv.serveHttp({ port: cfg.httpPort, host: cfg.httpHost });
  log(`Local MCP URL: http://${cfg.httpHost}:${cfg.httpPort}/mcp/${cfg.authToken}`);
  if (cfg.ngrok) await keepNgrokUp();
  console.log(`
=== MCP agents (live, saved in ${cfg.stateDir}/agents.json) ===
${srv.describeAgents()}
`);
  // Terminal commands: /new <name> · /prompt · /url · /list · /use · /rm
  if (!cfg.stdio && (cfg.repl || process.stdin.isTTY)) {
    console.log('Terminal commands:  /new <name>  (new MCP URL → clipboard)   /prompt  (standby prompt → clipboard)   /list   /use <name>   /url [name]   /rm <name>   /help\n');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '' });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      if (!line.trim().startsWith('/')) { console.log('commands start with / — try /help'); return; }
      const r = srv.handleCli(line);
      console.log(r.out);
      if (r.copy) console.log(copyToClipboard(r.copy) ? `📋 copied to clipboard: ${r.copyNote}` : '⚠️ could not access the clipboard — copy it from above');
    });
    rl.on('close', () => { /* stdin closed (e.g. started as a service): keep running */ });
  }
}
if (cfg.stdio) { srv.serveStdio(() => { if (!cfg.http) { srv.cleanup(); process.exit(0); } }); }
srv.onReady();
