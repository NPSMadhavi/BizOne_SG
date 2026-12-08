"""
BizOne speaker service: turns a voice recording into a speaker embedding (voiceprint).

The API server (artifacts/api-server/src/lib/ai-assistant.ts) calls it at SPEAKER_SERVICE_URL
(default http://127.0.0.1:8098):

  GET  /health -> {"ok": true, "model": ..., "threshold": ...}
  POST /embed  {"wavBase64", "enroll", "replayKey"} -> {"ok", "embedding", "model", "replay", "threshold"}

Model: SpeechBrain ECAPA-TDNN trained on VoxCeleb (192-dim). Downloaded once into
speaker-service/pretrained on first start. Runs on CPU. Nothing is stored on disk: audio and
embeddings are kept by the API server (encrypted, in the assistant database).

Start:  speaker-service/.venv/Scripts/python speaker-service/app.py
"""

import base64
import hashlib
import io
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import soundfile as sf
import torch
import torchaudio

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("SPEAKER_PORT", "8098"))
HOST = os.environ.get("SPEAKER_HOST", "127.0.0.1")
MODEL_NAME = "ecapa-voxceleb"
# Cosine similarity needed to accept a speaker. Calibrated on enrolment samples against other
# voices (see README). Override with SPEAKER_MATCH_THRESHOLD.
THRESHOLD = float(os.environ.get("SPEAKER_MATCH_THRESHOLD", "0.20"))
MAX_BYTES = 4_000_000
RATE = 16000

torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))


def load_model():
    from speechbrain.inference.speaker import EncoderClassifier

    kwargs = {}
    try:  # Windows has no symlinks without admin rights: copy the files instead.
        from speechbrain.utils.fetching import LocalStrategy

        kwargs["local_strategy"] = LocalStrategy.COPY
    except Exception:
        pass
    return EncoderClassifier.from_hparams(
        source="speechbrain/spkrec-ecapa-voxceleb",
        savedir=os.path.join(HERE, "pretrained", "spkrec-ecapa-voxceleb"),
        run_opts={"device": "cpu"},
        **kwargs,
    )


MODEL = load_model()
MODEL.eval()
_lock = threading.Lock()
# Hashes of enrolment recordings per user: the same file sent to "verify" is a replay.
_enrolled_hashes: dict[str, set[str]] = {}


def decode(wav_b64: str) -> torch.Tensor:
    raw = base64.b64decode(wav_b64 or "", validate=False)
    if len(raw) < 100 or len(raw) > MAX_BYTES:
        raise ValueError("Recording is empty or too long.")
    data, rate = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
    mono = torch.from_numpy(np.ascontiguousarray(data.mean(axis=1)))
    if rate != RATE:
        mono = torchaudio.functional.resample(mono, rate, RATE)
    return speech_only(mono)


def speech_only(x: torch.Tensor) -> torch.Tensor:
    """Drop the silent 30 ms frames: pauses carry no voice and blur the voiceprint."""
    frame = int(RATE * 0.03)
    n = x.numel() // frame
    if n < 10:
        return x
    frames = x[: n * frame].reshape(n, frame)
    rms = frames.pow(2).mean(dim=1).sqrt()
    loud = torch.quantile(rms, 0.95).item()
    keep = rms > max(0.004, loud * 0.12)
    voiced = frames[keep].reshape(-1)
    return voiced if voiced.numel() >= RATE * 0.6 else x


def embed(x: torch.Tensor) -> list[float]:
    if x.numel() < RATE * 0.5:
        raise ValueError("Recording is too short.")
    with _lock, torch.no_grad():
        emb = MODEL.encode_batch(x.unsqueeze(0)).squeeze()
    emb = torch.nn.functional.normalize(emb, dim=0)
    return [round(float(v), 6) for v in emb.tolist()]


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path.rstrip("/") == "/health":
            self._send(200, {"ok": True, "model": MODEL_NAME, "threshold": THRESHOLD})
        else:
            self._send(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path.rstrip("/") != "/embed":
            self._send(404, {"ok": False, "error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > MAX_BYTES * 2:
                raise ValueError("Request is empty or too large.")
            body = json.loads(self.rfile.read(length) or b"{}")
            wav = str(body.get("wavBase64") or "")
            key = str(body.get("replayKey") or "")
            user_key = key.split(":verify")[0]
            digest = hashlib.sha256(wav.encode()).hexdigest()
            replay = False
            if body.get("enroll"):
                _enrolled_hashes.setdefault(user_key, set()).add(digest)
            elif key.endswith(":verify"):
                replay = digest in _enrolled_hashes.get(user_key, set())
            vector = embed(decode(wav))
            self._send(200, {"ok": True, "embedding": vector, "model": MODEL_NAME, "replay": replay, "threshold": THRESHOLD})
        except ValueError as err:
            self._send(400, {"ok": False, "error": str(err), "code": "BAD_AUDIO"})
        except Exception as err:  # keep the service up; the API server treats 5xx as "unavailable"
            print("embed failed:", repr(err), file=sys.stderr)
            self._send(422, {"ok": False, "error": "The recording could not be read.", "code": "BAD_AUDIO"})

    def log_message(self, fmt, *args):  # quiet: one line per request is noise
        return


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"speaker service ({MODEL_NAME}) on http://{HOST}:{PORT}  threshold={THRESHOLD}", flush=True)
    server.serve_forever()
