/** Reading the voice check's answer. Run with the po-app test runner. */
import assert from "node:assert/strict";
import { readVerifyAnswer } from "../speaker-gate.ts";
import { decideVoiceGate } from "../voice-match-gate.ts";

assert.deepEqual(readVerifyAnswer(200, { allow: true, code: "SPEAKER_VERIFIED" }), { ok: true, code: null });
assert.deepEqual(readVerifyAnswer(200, { allow: true, code: "VOICE_NOT_LEARNT_YET" }), { ok: true, code: null });
assert.deepEqual(readVerifyAnswer(200, { allow: false, code: "NO_CLIP" }), { ok: false, code: "NO_CLIP" });
// An older server's 403 still reads as a refusal with its code; login/server trouble is "unavailable".
assert.deepEqual(readVerifyAnswer(403, { code: "UNAUTHORIZED_SPEAKER" }), { ok: false, code: "UNAUTHORIZED_SPEAKER" });
assert.deepEqual(readVerifyAnswer(401, { error: "Unauthorized" }), { ok: false, code: "SPEAKER_SERVICE_UNAVAILABLE" });
assert.deepEqual(readVerifyAnswer(500, {}), { ok: false, code: "SPEAKER_SERVICE_UNAVAILABLE" });

// Not enrolled: voice runs at once, nothing is checked.
assert.deepEqual(decideVoiceGate({ enrolled: false, strictness: "standard", result: null }), { run: true, code: null });
console.log("speaker-gate-answer: all passed");
