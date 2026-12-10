/** Voice Match in the browser. Run: npx tsx src/lib/__tests__/voice-match-gate.test.ts */
import assert from "node:assert/strict";
import { decideVoiceGate, ignoredVoiceNotice } from "../voice-match-gate.ts";

// Not enrolled: always runs, nothing checked.
assert.deepEqual(decideVoiceGate({ enrolled: false, strictness: "strict", result: null, failed: true }), { run: true, code: null });
// Enrolled: the server's answer decides.
assert.deepEqual(decideVoiceGate({ enrolled: true, strictness: "standard", result: { ok: true } }), { run: true, code: null });
assert.deepEqual(decideVoiceGate({ enrolled: true, strictness: "standard", result: { ok: false, code: "UNAUTHORIZED_SPEAKER" } }), { run: false, code: "UNAUTHORIZED_SPEAKER" });
assert.equal(decideVoiceGate({ enrolled: true, strictness: "strict", result: { ok: false } }).code, "UNAUTHORIZED_SPEAKER");
// No audio / no answer: nothing was verified, so the command is ignored, standard or strict.
for (const strictness of ["standard", "strict"] as const) {
  assert.deepEqual(decideVoiceGate({ enrolled: true, strictness, result: null }), { run: false, code: "NO_CLIP" });
  assert.deepEqual(decideVoiceGate({ enrolled: true, strictness, result: null, failed: true }), { run: false, code: "SPEAKER_SERVICE_UNAVAILABLE" });
}
// Saved but not learnt yet, or learnt with an older model: ignored with an honest note.
assert.deepEqual(decideVoiceGate({ enrolled: true, strictness: "standard", result: { ok: false, code: "VOICE_NOT_LEARNT" } }), { run: false, code: "VOICE_NOT_LEARNT" });
assert.match(ignoredVoiceNotice("VOICE_NOT_LEARNT"), /being set up/);
assert.match(ignoredVoiceNotice("VOICE_NEEDS_RECORDING"), /recording again/);

assert.equal(ignoredVoiceNotice("UNAUTHORIZED_SPEAKER"), "Ignored voice (speaker did not match)");
assert.equal(ignoredVoiceNotice(null), "Ignored voice (speaker did not match)");
assert.match(ignoredVoiceNotice("NO_CLIP"), /say it again/);
assert.match(ignoredVoiceNotice("SPEAKER_SERVICE_UNAVAILABLE"), /Typing still works/);
console.log("voice-match-gate: ok");
