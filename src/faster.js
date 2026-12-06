/**
 * Local Faster-Whisper audio transcriber backed by a persistent Python worker
 * running inside the configured conda environment (default: voiceassistenv).
 *
 * The worker spawns lazily on the first audio message, keeps the WhisperModel
 * warm in memory for sub-second subsequent transcriptions, and auto-exits
 * after an idle period to free RAM.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { log, expandHome } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = path.join(__dirname, 'transcribe_worker.py');

/**
 * Resolve the Python executable for a conda environment without `conda run` startup overhead.
 * Falls back to `conda run -n <env> --no-capture-output python` if direct path isn't found.
 */
export function resolvePython({ python = '', condaEnv = 'voiceassistenv' } = {}) {
  if (python) {
    const p = path.resolve(expandHome(python));
    if (fs.existsSync(p)) return { bin: p, argsPrefix: [] };
  }

  const isWin = process.platform === 'win32';
  const pyRel = isWin ? 'python.exe' : path.join('bin', 'python');
  const home = os.homedir();
  const roots = new Set([
    path.join('D:', 'conda'),
    path.join('C:', 'conda'),
    path.join(home, 'miniconda3'),
    path.join(home, 'anaconda3'),
    path.join(home, 'miniforge3'),
    path.join(home, 'mambaforge'),
    path.join(home, '.conda'),
    ...(isWin ? [path.join('C:', 'ProgramData', 'miniconda3'), path.join('C:', 'ProgramData', 'anaconda3')] : ['/opt/conda']),
  ]);

  // Also inspect ~/.conda/environments.txt for custom conda roots/envs
  const envFile = path.join(home, '.conda', 'environments.txt');
  try {
    if (fs.existsSync(envFile)) {
      for (const raw of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
        const dir = raw.trim();
        if (!dir) continue;
        if (path.basename(dir).toLowerCase() === condaEnv.toLowerCase()) {
          const direct = path.join(dir, pyRel);
          if (fs.existsSync(direct)) return { bin: direct, argsPrefix: [] };
        }
        roots.add(dir);
      }
    }
  } catch { /* ignore */ }

  for (const root of roots) {
    const candidate = path.join(root, 'envs', condaEnv, pyRel);
    if (fs.existsSync(candidate)) return { bin: candidate, argsPrefix: [] };
  }

  return {
    bin: isWin ? 'conda.exe' : 'conda',
    argsPrefix: ['run', '-n', condaEnv, '--no-capture-output', 'python'],
  };
}

export class FasterTranscriber {
  constructor(cfg = {}) {
    this.enabled = cfg.enabled !== false;
    this.condaEnv = cfg.condaEnv || 'voiceassistenv';
    this.python = cfg.python || '';
    this.model = cfg.model || 'base';
    this.device = cfg.device || 'cpu';
    this.computeType = cfg.computeType || 'int8';
    this.language = cfg.language || '';
    this.timeoutMs = (cfg.timeoutSec || 180) * 1000;
    this.parallel = cfg.parallel || 4;
    this.beamSize = cfg.beamSize || 1;
    this.chunkSec = cfg.chunkSec || 12;
    this.minSplitSec = cfg.minSplitSec || 10;
    this.chunkTimeoutSec = cfg.chunkTimeoutSec || 45;
    this.ttsVoice = cfg.ttsVoice || process.env.WA_TTS_VOICE || 'en-US-GuyNeural';
    this.idleMs = (cfg.idleMin ?? 30) * 60 * 1000;

    this._child = null;
    this._rl = null;
    this._seq = 0;
    this._pending = new Map();
    this._queue = Promise.resolve();
    this._idleTimer = null;
    this._resolved = null;
  }

  _clearIdle() {
    if (this._idleTimer) { clearTimeout(this._idleTimer); this._idleTimer = null; }
  }

  _bumpIdle() {
    this._clearIdle();
    if (this.idleMs > 0 && this._child) {
      this._idleTimer = setTimeout(() => {
        if (this._pending.size === 0) {
          log('faster-whisper worker idle timeout — stopping worker to free RAM');
          this.stop();
        }
      }, this.idleMs);
      this._idleTimer.unref();
    }
  }

  _ensureWorker() {
    if (this._child && !this._child.killed && this._child.exitCode === null) return;
    if (!this._resolved) this._resolved = resolvePython({ python: this.python, condaEnv: this.condaEnv });
    const { bin, argsPrefix } = this._resolved;
    log(`starting faster-whisper worker (${bin} ${[...argsPrefix, '-u', WORKER_SCRIPT].join(' ')})`);

    const child = spawn(bin, [...argsPrefix, '-u', WORKER_SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        WHISPER_MODEL: this.model,
        WHISPER_DEVICE: this.device,
        WHISPER_COMPUTE_TYPE: this.computeType,
        WHISPER_PARALLEL: String(this.parallel),
        WHISPER_BEAM_SIZE: String(this.beamSize),
        WHISPER_CHUNK_SECONDS: String(this.chunkSec),
        WHISPER_MIN_SPLIT_SECONDS: String(this.minSplitSec),
        WHISPER_CHUNK_TIMEOUT_SECONDS: String(this.chunkTimeoutSec),
        WA_TTS_VOICE: this.ttsVoice,
        ...(this.language ? { WHISPER_LANGUAGE: this.language } : {}),
      },
    });

    this._child = child;
    this._rl = readline.createInterface({ input: child.stdout });

    this._rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg;
      try { msg = JSON.parse(trimmed); } catch {
        log('faster-whisper non-JSON stdout:', trimmed.slice(0, 200));
        return;
      }
      const p = this._pending.get(msg.id);
      if (!p) return;
      this._pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg);
      else p.reject(new Error(msg.error || 'transcription failed'));
      this._bumpIdle();
    });

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8').trim();
      if (text) log('[faster]', text.slice(0, 400));
    });

    const failAll = (reason) => {
      this._clearIdle();
      if (this._child === child) { this._child = null; this._rl = null; }
      for (const [id, p] of this._pending) {
        clearTimeout(p.timer);
        p.reject(new Error(reason));
        this._pending.delete(id);
      }
    };

    child.on('error', (err) => failAll(`faster-whisper worker error: ${err.message}`));
    child.on('exit', (code, sig) => failAll(`faster-whisper worker exited (code=${code}, sig=${sig})`));
  }

  _send(payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      try {
        this._ensureWorker();
      } catch (e) {
        reject(e);
        return;
      }
      this._clearIdle();
      const id = ++this._seq;
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`faster-whisper timed out after ${Math.round(timeoutMs / 1000)}s`));
        this.stop();
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      try {
        this._child.stdin.write(JSON.stringify({ id, ...payload }) + '\n');
      } catch (e) {
        clearTimeout(timer);
        this._pending.delete(id);
        reject(e);
      }
    });
  }

  /**
   * Transcribe an audio file path. Requests are serialized onto the warm worker.
   * Returns { text, language, duration, elapsed_ms }.
   */
  transcribe(audioPath, { language, timeoutMs } = {}) {
    if (!this.enabled) return Promise.resolve(null);
    const run = () => this._send(
      { path: path.resolve(audioPath), ...(language ? { language } : {}) },
      timeoutMs || this.timeoutMs,
    );
    const next = this._queue.then(run, run);
    this._queue = next.catch(() => {});
    return next;
  }

  /** Load the Whisper model now (in the background) so the first voice note does not pay the load time. */
  warm() {
    if (!this.enabled) return Promise.resolve(null);
    const run = () => this._send({ cmd: 'warm' }, 300000);
    const next = this._queue.then(run, run);
    this._queue = next.catch(() => {});
    return next.catch((e) => { log('whisper warm-up failed:', e.message); return null; });
  }

  /**
   * Text -> speech with Microsoft Edge TTS, saved as an Opus/OGG voice note.
   * Returns { path, duration, voice }. Shares the warm Python worker.
   */
  synthesize(text, { voice, outPath, timeoutMs = 90000 } = {}) {
    const run = () => this._send({ cmd: 'tts', text: String(text), voice: voice || '', out: path.resolve(outPath) }, timeoutMs);
    const next = this._queue.then(run, run);
    this._queue = next.catch(() => {});
    return next;
  }

  stop() {
    this._clearIdle();
    const child = this._child;
    this._child = null;
    if (this._rl) { try { this._rl.close(); } catch { /* */ } this._rl = null; }
    if (child && child.exitCode === null) {
      try { child.stdin.end(); } catch { /* */ }
      try { child.kill(); } catch { /* */ }
    }
  }

  info() {
    if (!this._resolved) this._resolved = resolvePython({ python: this.python, condaEnv: this.condaEnv });
    return {
      enabled: this.enabled,
      condaEnv: this.condaEnv,
      python: this._resolved.bin,
      model: this.model,
      device: this.device,
      computeType: this.computeType,
      workerRunning: Boolean(this._child && this._child.exitCode === null),
    };
  }
}

let _defaultTranscriber = null;
export function transcribeAudio(audioPath, opts = {}) {
  if (!_defaultTranscriber) _defaultTranscriber = new FasterTranscriber(opts);
  return _defaultTranscriber.transcribe(audioPath, opts);
}
