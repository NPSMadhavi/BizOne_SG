# Speaker service (voice lock)

Lets the AI assistant act only on recorded voices ("Who Can Wake and Command by Voice" →
"Only my recorded voice"). The API server calls it at `SPEAKER_SERVICE_URL`
(default `http://127.0.0.1:8098`). Without it, the voice lock can't be turned on and the assistant
acts on any voice it hears.

Model: SpeechBrain ECAPA-TDNN (VoxCeleb), CPU. Downloaded into `pretrained/` on first start (~80 MB).
Nothing is stored by this service; samples and voiceprints are kept encrypted by the API server in
the assistant database (`AI_ASSISTANT_DATABASE_URL`).

## Install (once)

```sh
python -m venv speaker-service/.venv
speaker-service/.venv/Scripts/python -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
speaker-service/.venv/Scripts/python -m pip install -r speaker-service/requirements.txt
```

(On Linux/macOS use `.venv/bin/python`.)

## Run

`npm run dev` starts it automatically when `.venv` exists. On its own:

```sh
speaker-service/.venv/Scripts/python speaker-service/app.py
```

## Threshold

`SPEAKER_MATCH_THRESHOLD` (cosine, default `0.20`). Calibrated on 7-second enrolment samples:
the enrolled speaker's 1.5–4 s clips scored 0.12–0.6 (median ≈ 0.34); other voices scored ≤ 0.11.
Raise it for a stricter lock (more "not recognised"), lower it if your own voice is rejected.
Consistent recordings (quiet room, same microphone, normal voice) raise your own scores.
