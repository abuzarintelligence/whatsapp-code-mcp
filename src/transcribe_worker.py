"""
Persistent JSON-lines worker for whatsapp-workspace-mcp.
  * Speech-to-text : Faster-Whisper, parallel clip transcription, joined in order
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
import os
import sys
import time
import logging

logging.basicConfig(
    stream=sys.stderr,
    level=logging.INFO,
    format="%(asctime)s [faster-worker] %(levelname)s %(message)s",
)

MODEL_SIZE = os.environ.get("WHISPER_MODEL", "base")
DEVICE = os.environ.get("WHISPER_DEVICE", "cpu")
COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
CPU_THREADS = int(os.environ.get("WHISPER_CPU_THREADS", "4"))
DEFAULT_LANG = os.environ.get("WHISPER_LANGUAGE", "").strip() or None
BEAM_SIZE = int(os.environ.get("WHISPER_BEAM_SIZE", "1"))      # 1 = greedy (fast); raise for accuracy
PARALLEL = int(os.environ.get("WHISPER_PARALLEL", "4"))        # clips transcribed at the same time
SR = 16000
CLIP_MAX_S = 28.0                                              # Whisper works on <=30 s windows
DEFAULT_VOICE = os.environ.get("WA_TTS_VOICE", "en-US-GuyNeural")

_model = None


def get_model():
    global _model
    if _model is None:
        t0 = time.monotonic()
        from faster_whisper import WhisperModel

        logging.info("Loading WhisperModel(%s, device=%s, compute_type=%s)...", MODEL_SIZE, DEVICE, COMPUTE_TYPE)
        _model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE, cpu_threads=CPU_THREADS)
        logging.info("Model loaded in %.2fs", time.monotonic() - t0)
    return _model


# ───────────────────────────── speech -> text

def _speech_clips(audio):
    """Split audio into <=28 s clips, cutting only at silence (Silero VAD)."""
    from faster_whisper.vad import get_speech_timestamps

    max_len = int(CLIP_MAX_S * SR)
    spans = [(d["start"], d["end"]) for d in get_speech_timestamps(audio)]
    if not spans:
        return []
    merged = []
    cs, ce = spans[0]
    for s, e in spans[1:]:
        if e - cs <= max_len:
            ce = e
        else:
            merged.append((cs, ce))
            cs, ce = s, e
    merged.append((cs, ce))
    clips = []
    for s, e in merged:  # hard-split only continuous speech longer than one window
        while e - s > max_len:
            clips.append((s, s + max_len))
            s += max_len
        clips.append((s, e))
    return clips


def _transcribe_clip(model, arr, lang):
    # the segment generator is consumed here, inside the worker thread, so the work really runs in parallel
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

    clips = _speech_clips(audio) or [(0, len(audio))]  # no speech found by VAD -> try whole file
    arrs = [audio[s:e] for s, e in clips]

    # first clip alone (it also tells us the language), the rest in parallel
    first_text, detected = _transcribe_clip(model, arrs[0], lang)
    texts = [first_text]
    if len(arrs) > 1:
        use_lang = lang or detected
        with cf.ThreadPoolExecutor(max_workers=max(1, min(PARALLEL, len(arrs) - 1))) as ex:
            texts += [t for t, _ in ex.map(lambda a: _transcribe_clip(model, a, use_lang), arrs[1:])]  # map keeps order
    text = " ".join(t for t in texts if t).strip()

    return {
        "text": text,
        "language": lang or detected,
        "duration": round(duration, 2),
        "clips": len(arrs),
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
