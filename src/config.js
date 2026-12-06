import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expandHome, readJson, writeJson } from './util.js';

export const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Minimal .env parser (KEY=VALUE, quotes, # comments, export prefix). Does not override real env vars. */
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      const q = v[0]; v = v.slice(1, -1);
      if (q === '"') v = v.replace(/\\n/g, '\n').replace(/\\"/g, '"');
    } else {
      v = v.replace(/\s+#.*$/, '').trim();
    }
    out[m[1]] = v;
  }
  return out;
}

export function loadEnvFiles(explicit) {
  const candidates = [
    explicit,
    process.env.ENV_FILE,
    path.join(process.cwd(), '.env'),
    path.join(PKG_DIR, '.env'),
    path.join(os.homedir(), '.whatsapp-workspace-mcp', '.env'),
  ].filter(Boolean).map((p) => path.resolve(expandHome(p)));
  const loaded = [];
  for (const file of [...new Set(candidates)]) {
    try {
      const vars = parseEnv(fs.readFileSync(file, 'utf8'));
      for (const [k, v] of Object.entries(vars)) if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v;
      loaded.push(file);
    } catch { /* not present */ }
  }
  return loaded;
}

/** This project's own .env, read directly so machine-wide variables can't shadow it. */
export function readProjectEnv() {
  try { return parseEnv(fs.readFileSync(path.join(PKG_DIR, '.env'), 'utf8')); } catch { return {}; }
}

const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const list = (v) => String(v || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean);

export function buildConfig(argv = []) {
  const args = new Set(argv);
  const argVal = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const envFiles = loadEnvFiles(argVal('--env'));
  const e = process.env;
  const projectEnv = readProjectEnv();
  // ngrok settings: this project's .env wins; a machine-wide value is only a fallback when the project leaves it empty.
  const ngrokEnv = (...keys) => keys.map((k) => projectEnv[k]).find(Boolean) || keys.map((k) => e[k]).find(Boolean) || '';
  const stateDir = path.resolve(expandHome(e.STATE_DIR || '~/.whatsapp-workspace-mcp'));
  fs.mkdirSync(stateDir, { recursive: true });

  // Auth token for the HTTP endpoint: env > stored > generated
  let authToken = e.MCP_AUTH_TOKEN;
  const secretsFile = path.join(stateDir, 'secrets.json');
  if (!authToken) {
    const s = readJson(secretsFile, {});
    authToken = s.mcpAuthToken || crypto.randomBytes(24).toString('base64url');
    if (!s.mcpAuthToken) writeJson(secretsFile, { ...s, mcpAuthToken: authToken });
  }

  return {
    envFiles,
    stateDir,
    http: args.has('--http') || args.has('--ngrok') || bool(e.MCP_HTTP, false),
    stdio: !(args.has('--http') || args.has('--ngrok')) || args.has('--stdio'),
    ngrok: args.has('--ngrok') || bool(e.NGROK_ENABLED, false),
    doctor: args.has('--doctor'),
    repl: args.has('--repl') || bool(e.MCP_REPL, false),
    httpPort: num(argVal('--port') || e.MCP_HTTP_PORT, 8765),
    httpHost: e.MCP_HTTP_HOST || '127.0.0.1',
    authToken,
    ngrokAuthtoken: ngrokEnv('NGROK_AUTHTOKEN', 'NGROK_AUTH_TOKEN', 'NGROK_TOKEN'),
    ngrokDomain: ngrokEnv('NGROK_DOMAIN'),
    ngrokBin: ngrokEnv('NGROK_BIN'), // full path only; empty = the project's vendor/ngrok binary
    ngrokHealthSec: Math.max(5, num(ngrokEnv('NGROK_HEALTH_INTERVAL_SECONDS'), 20)),
    wa: {
      apiKey: e.WHATSAPP_AGENT_TOKEN || e.WHATSAPP_AGENT_API_KEY || e.WHATSAPP_AGENT_PLATFORM_API_KEY || e.WHATSAPP_API_KEY || '',
      baseUrl: (e.WHATSAPP_BASE_URL || e.WHATSAPP_AGENT_PLATFORM_BASE_URL || 'https://api.whatsapp.com/agent/v1').replace(/\/+$/, ''),
      allowedUsers: list(e.WHATSAPP_ALLOWED_USERS || e.WHATSAPP_AGENT_PLATFORM_ALLOWED_USERS),
      allowAll: bool(e.WHATSAPP_ALLOW_ALL_USERS, false),
      announceStart: bool(e.WHATSAPP_ANNOUNCE_START, true),
      progressMinInterval: num(e.WHATSAPP_PROGRESS_MIN_INTERVAL, 15),
      mediaEnabled: bool(e.WHATSAPP_MEDIA_ENABLED, true),
      pollTimeout: Math.min(25, num(e.WHATSAPP_POLL_TIMEOUT, 25)),
      maxInboundBytes: num(e.WHATSAPP_MAX_INBOUND_MB, 64) * 1024 * 1024,
    },
    workspace: {
      initial: e.WORKSPACE_DIR ? path.resolve(expandHome(e.WORKSPACE_DIR)) : '',
      searchRoots: list(e.WORKSPACE_SEARCH_ROOTS).map((p) => path.resolve(expandHome(p))),
      fsScope: (e.FS_SCOPE || 'workspace').toLowerCase(),
    },
    terminal: {
      shell: e.SHELL_PATH || '',
      timeoutSec: num(e.COMMAND_TIMEOUT_SECONDS, 600),
      denylist: list(e.COMMAND_DENYLIST ?? 'rm\\s+-rf\\s+/(\\s|$),format\\s+[a-z]:,mkfs\\.,:\\(\\)\\{').map((r) => { try { return new RegExp(r, 'i'); } catch { return null; } }).filter(Boolean),
    },
    job: {
      defaultHours: num(e.JOB_DEFAULT_HOURS, 12),
      waitDefault: num(e.WAIT_DEFAULT_SECONDS, 3600),
      waitMax: num(e.WAIT_MAX_SECONDS, 43200),
      waitMin: num(e.WAIT_MIN_SECONDS, 1800),
      watchdogMin: num(e.WATCHDOG_IDLE_MINUTES, 5),
    },
    whisper: {
      enabled: bool(e.WHISPER_ENABLED, true),
      condaEnv: e.WHISPER_CONDA_ENV || 'voiceassistenv',
      python: e.WHISPER_PYTHON || '',
      model: e.WHISPER_MODEL || 'base',
      device: e.WHISPER_DEVICE || 'cpu',
      computeType: e.WHISPER_COMPUTE_TYPE || 'int8',
      language: e.WHISPER_LANGUAGE || '',
      timeoutSec: num(e.WHISPER_TIMEOUT_SECONDS, 180),
      idleMin: num(e.WHISPER_IDLE_MINUTES, 30),
      parallel: num(e.WHISPER_PARALLEL, 4),
      beamSize: num(e.WHISPER_BEAM_SIZE, 1),
      chunkSec: num(e.WHISPER_CHUNK_SECONDS, 12),
      minSplitSec: num(e.WHISPER_MIN_SPLIT_SECONDS, 10),
      chunkTimeoutSec: num(e.WHISPER_CHUNK_TIMEOUT_SECONDS, 45),
    },
    // Multiple agents sharing the one WhatsApp chat
    agents: {
      listOnMessage: bool(e.AGENT_LIST_ON_MESSAGE, false), // show the live-agents list after each of your messages (when 2+ agents exist)
    },
    // Voice replies (Microsoft Edge TTS, runs in the same Python worker as the transcriber)
    tts: {
      voice: e.WA_TTS_VOICE || 'en-US-GuyNeural',
    },
  };
}
