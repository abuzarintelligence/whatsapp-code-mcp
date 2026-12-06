"""
Persistent JSON-lines worker for whatsapp-workspace-mcp.
  * Speech-to-text : Faster-Whisper, silence-aware chunking + parallel transcription, joined in order
  * Text-to-speech : Microsoft Edge TTS (edge-tts), encoded to Opus/OGG (WhatsApp voice note)

Reads one JSON object per line from stdin:
  {"id": 1, "path": "/path/to/audio.ogg", "language": null}          -> transcribe
  {"id": 2, "cmd": "tts", "text": "...", "voice": "en-US-GuyNeural", "out": "/x.ogg"}
  {"id": 3, "cmd": "warm"}                                            -> preload model
  {"id": 4, "cmd": "ping"} / {"id": 5, "cmd": "shutdown"}
Writes one JSON object per line to stdout. All diagnostics go to stderr.
"""
import asyncio
import concurrent.futures as cf
import json
import logging
import os
import sys
import time

CPU_COUNT = os.cpu_count() or 4
PARALLEL = max(1, int(os.environ.get("WHISPER_PARALLEL", str(min(4, CPU_COUNT)))))
# Keep total compute threads (PARALLEL * CPU_THREADS) <= CPU_COUNT to avoid OpenMP thrashing/hangs
CPU_THREADS = max(1, int(os.environ.get("WHISPER_CPU_THREADS", str(max(1, CPU_COUNT // PARALLEL)))))

os.environ.setdefault("OMP_NUM_THREADS", str(CPU_THREADS))
os.environ.setdefault("MKL_NUM_THREADS", str(CPU_THREADS))
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("NUMEXPR_NUM_THREADS", "1")

logging.basicConfig(
    stream=sys.stderr,
    level=logging.INFO,
    format="%(asctime)s [faster-worker] %(levelname)s %(message)s",
)

MODEL_SIZE = os.environ.get("WHISPER_MODEL", "base")
DEVICE = os.environ.get("WHISPER_DEVICE", "cpu")
COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
DEFAULT_LANG = os.environ.get("WHISPER_LANGUAGE", "").strip() or None
BEAM_SIZE = int(os.environ.get("WHISPER_BEAM_SIZE", "1"))      # 1 = greedy (fast); raise for accuracy
SR = 16000
CHUNK_TARGET_S = min(28.0, max(4.0, float(os.environ.get("WHISPER_CHUNK_SECONDS", "12.0"))))
CHUNK_MIN_SPLIT_S = max(4.0, float(os.environ.get("WHISPER_MIN_SPLIT_SECONDS", "10.0")))
CHUNK_TIMEOUT_S = max(10.0, float(os.environ.get("WHISPER_CHUNK_TIMEOUT_SECONDS", "45.0")))
DEFAULT_VOICE = os.environ.get("WA_TTS_VOICE", "en-US-GuyNeural")

_model = None
_executor = None


def get_executor():
    global _executor
    if _executor is None:
        _executor = cf.ThreadPoolExecutor(max_workers=PARALLEL, thread_name_prefix="whisper")
    return _executor


def get_model():
    global _model
    if _model is None:
        t0 = time.monotonic()
        from faster_whisper import WhisperModel

        logging.info(
            "Loading WhisperModel(%s, device=%s, compute_type=%s, cpu_threads=%d, num_workers=%d)...",
            MODEL_SIZE, DEVICE, COMPUTE_TYPE, CPU_THREADS, PARALLEL,
        )
        try:
            _model = WhisperModel(
                MODEL_SIZE,
                device=DEVICE,
                compute_type=COMPUTE_TYPE,
                cpu_threads=CPU_THREADS,
                num_workers=PARALLEL,
            )
        except TypeError:
            _model = WhisperModel(
                MODEL_SIZE,
                device=DEVICE,
                compute_type=COMPUTE_TYPE,
                cpu_threads=CPU_THREADS,
            )
        logging.info("Model loaded in %.2fs", time.monotonic() - t0)
    return _model


# ───────────────────────────── speech -> text

def _find_quietest_cut(audio, target_idx, min_idx, max_idx):
    """Find the lowest-energy 150ms window near target_idx so cuts land between words."""
    import numpy as np

    lo = max(min_idx, target_idx - int(2.0 * SR))
    hi = min(max_idx, target_idx + int(2.0 * SR))
    if hi <= lo:
        return target_idx

    win = int(0.15 * SR)  # 150 ms
    hop = int(0.03 * SR)  # 30 ms step
    seg = audio[lo:hi]
    if len(seg) <= win:
        return target_idx

    # Vectorized sliding-window energy via cumulative sum of squares
    sq = np.square(seg, dtype=np.float64)
    csum = np.empty(len(sq) + 1, dtype=np.float64)
    csum[0] = 0.0
    np.cumsum(sq, out=csum[1:])
    starts = np.arange(0, len(seg) - win + 1, hop)
    energies = csum[starts + win] - csum[starts]
    best = int(starts[int(np.argmin(energies))])
    return lo + best + (win // 2)


def _split_audio_chunks(audio):
    """
    Divide audio into ~CHUNK_TARGET_S chunks using fast pure-NumPy energy-based cut points.
    Avoids Silero VAD ONNX hangs while cutting at natural pauses for parallel transcription.
    """
    import numpy as np

    n = len(audio)
    if n == 0:
        return []

    target_samples = int(CHUNK_TARGET_S * SR)
    min_split_samples = int(CHUNK_MIN_SPLIT_S * SR)

    if n <= min_split_samples:
        chunks = [(0, n)]
    else:
        chunks = []
        pos = 0
        min_chunk = int(4.0 * SR)
        min_tail = int(2.0 * SR)
        while pos < n:
            if n - pos <= int(target_samples * 1.25):
                chunks.append((pos, n))
                break
            target = pos + target_samples
            cut = _find_quietest_cut(audio, target, pos + min_chunk, n - min_tail)
            if cut <= pos:
                cut = min(n, target)
            chunks.append((pos, cut))
            pos = cut

    # Drop near-silent chunks so Whisper doesn't waste time or hallucinate on dead air
    voiced = []
    for s, e in chunks:
        seg = audio[s:e]
        rms = float(np.sqrt(np.mean(np.square(seg, dtype=np.float64))))
        if rms >= 1e-4:
            voiced.append((s, e))

    return voiced if voiced else [(0, n)]


def _transcribe_clip(model, arr, lang):
    # Consume the generator inside the worker thread so CTranslate2 runs in parallel
    segs, info = model.transcribe(
        arr,
        beam_size=BEAM_SIZE,
        vad_filter=False,
        language=lang,
        condition_on_previous_text=False,
    )
    text = " ".join(s.text.strip() for s in segs if s.text and s.text.strip()).strip()
    return text, getattr(info, "language", None)


def transcribe_file(audio_path: str, language=None):
    if not audio_path or not os.path.isfile(audio_path):
        raise FileNotFoundError(f"Audio file not found: {audio_path}")
    from faster_whisper.audio import decode_audio

    t0 = time.monotonic()
    model = get_model()
    audio = decode_audio(audio_path, sampling_rate=SR)
    duration = len(audio) / SR
    lang = (language or "").strip() or DEFAULT_LANG

    clips = _split_audio_chunks(audio)
    arrs = [audio[s:e] for s, e in clips]
    ex = get_executor()

    texts = []
    detected = lang
    timed_out_chunks = 0

    if len(arrs) == 1:
        fut = ex.submit(_transcribe_clip, model, arrs[0], lang)
        try:
            t, det = fut.result(timeout=CHUNK_TIMEOUT_S)
            texts.append(t)
            detected = lang or det
        except cf.TimeoutError:
            raise TimeoutError(f"Chunk 1/1 timed out after {CHUNK_TIMEOUT_S:.0f}s")
    elif lang:
        # Language already known -> transcribe all chunks in parallel immediately
        futs = [ex.submit(_transcribe_clip, model, a, lang) for a in arrs]
        for idx, fut in enumerate(futs):
            try:
                t, _ = fut.result(timeout=CHUNK_TIMEOUT_S)
                texts.append(t)
            except cf.TimeoutError:
                timed_out_chunks += 1
                logging.warning("Chunk %d/%d timed out after %.0fs", idx + 1, len(arrs), CHUNK_TIMEOUT_S)
    else:
        # Detect language on first chunk, then transcribe remaining chunks in parallel
        fut0 = ex.submit(_transcribe_clip, model, arrs[0], None)
        try:
            first_text, det = fut0.result(timeout=CHUNK_TIMEOUT_S)
            texts.append(first_text)
            detected = det
        except cf.TimeoutError:
            timed_out_chunks += 1
            logging.warning("Chunk 1/%d timed out after %.0fs", len(arrs), CHUNK_TIMEOUT_S)

        futs = [ex.submit(_transcribe_clip, model, a, detected) for a in arrs[1:]]
        for idx, fut in enumerate(futs):
            try:
                t, _ = fut.result(timeout=CHUNK_TIMEOUT_S)
                texts.append(t)
            except cf.TimeoutError:
                timed_out_chunks += 1
                logging.warning("Chunk %d/%d timed out after %.0fs", idx + 2, len(arrs), CHUNK_TIMEOUT_S)

    if timed_out_chunks == len(arrs):
        raise TimeoutError(f"All {len(arrs)} audio chunks timed out after {CHUNK_TIMEOUT_S:.0f}s")

    text = " ".join(t for t in texts if t).strip()

    return {
        "text": text,
        "language": lang or detected,
        "duration": round(duration, 2),
        "clips": len(arrs),
        "timed_out_chunks": timed_out_chunks,
        "elapsed_ms": int((time.monotonic() - t0) * 1000),
    }


# ───────────────────────────── text -> speech (Edge TTS -> WhatsApp voice note)

def _mp3_to_opus_ogg(src, dst):
    """Encode to Opus in an Ogg container (what WhatsApp shows as a voice note). Uses PyAV, already in this env."""
    import av

    inp = av.open(src)
    in_stream = next(s for s in inp.streams if s.type == "audio")
    out = av.open(dst, mode="w", format="ogg")
    out_stream = out.add_stream("libopus", rate=48000)
    out_stream.layout = "mono"
    resampler = av.AudioResampler(format="s16", layout="mono", rate=48000)
    fifo = av.AudioFifo()
    frame_size = out_stream.codec_context.frame_size or 960
    pts = [0]

    def encode(frame):
        if frame is not None:  # the encoder needs monotonic pts in a 1/48000 time base
            frame.pts = pts[0]
            frame.time_base = __import__("fractions").Fraction(1, 48000)
            pts[0] += frame.samples
        for pkt in out_stream.encode(frame):
            out.mux(pkt)

    def feed(frames):
        for rf in frames:
            rf.pts = None  # timestamps are rebuilt by encode(); the FIFO rejects the decoder's pts
            fifo.write(rf)
            for f in fifo.read_many(frame_size):
                encode(f)

    for frame in inp.decode(in_stream):
        feed(resampler.resample(frame))
    feed(resampler.resample(None))
    last = fifo.read()
    if last is not None:
        encode(last)
    encode(None)
    duration = round(float((inp.duration or 0) / av.time_base), 2)
    out.close()
    inp.close()
    return duration


def tts_to_voice_note(text, voice, out_path):
    import edge_tts

    mp3 = out_path + ".mp3"

    async def _save():
        await edge_tts.Communicate(text, voice or DEFAULT_VOICE).save(mp3)

    asyncio.run(_save())
    try:
        duration = _mp3_to_opus_ogg(mp3, out_path)
    finally:
        try:
            os.remove(mp3)
        except OSError:
            pass
    return {"path": out_path, "duration": duration, "voice": voice or DEFAULT_VOICE}


# ───────────────────────────── request loop

def _reply(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    try:
        sys.stdin.reconfigure(encoding="utf-8")
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            cmd = req.get("cmd")
            if cmd == "ping":
                out = {"id": req_id, "ok": True, "pong": True}
            elif cmd == "warm":
                get_model()
                out = {"id": req_id, "ok": True, "warm": True}
            elif cmd == "tts":
                res = tts_to_voice_note(req.get("text", ""), req.get("voice"), req["out"])
                out = {"id": req_id, "ok": True, **res}
            elif cmd == "shutdown":
                _reply({"id": req_id, "ok": True})
                break
            else:
                res = transcribe_file(req.get("path", ""), req.get("language"))
                out = {"id": req_id, "ok": True, **res}
        except Exception as e:
            out = {"id": req_id, "ok": False, "error": f"{type(e).__name__}: {e}"}
        _reply(out)


if __name__ == "__main__":
    main()
