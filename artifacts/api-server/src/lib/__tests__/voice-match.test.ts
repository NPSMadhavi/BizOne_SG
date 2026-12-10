/** Voice Match decisions. Run: npx tsx src/lib/__tests__/voice-match.test.ts */
import assert from "node:assert/strict";
import { decideVoiceMatch, IGNORED_VOICE_MESSAGE, strictMinSimilarity, voiceMatchThreshold } from "../ai-assistant-policy.ts";
import { voiceTurnAllowed, type SpeakerCheck } from "../veda-speaker-context.ts";

const base = { enrolled: true, strictness: "standard" as const, serviceUp: true, matched: true, similarity: 0.7, replay: false, audioError: false, strictMin: 0.65 };

// Not enrolled: any voice works (fallback until they record).
assert.equal(decideVoiceMatch({ ...base, enrolled: false, matched: false, serviceUp: false }).allow, true);
// Enrolled, own voice.
assert.deepEqual(decideVoiceMatch(base), { allow: true, code: "SPEAKER_VERIFIED", error: "" });
// Another voice: ignored, in both modes.
for (const strictness of ["standard", "strict"] as const) {
  const r = decideVoiceMatch({ ...base, strictness, matched: false, similarity: 0.2 });
  assert.equal(r.allow, false);
  assert.equal(r.code, "UNAUTHORIZED_SPEAKER");
  assert.equal(r.error, IGNORED_VOICE_MESSAGE);
}
// Strict needs a closer match than the engine's own threshold.
assert.equal(decideVoiceMatch({ ...base, strictness: "strict", similarity: 0.6 }).allow, false);
assert.equal(decideVoiceMatch({ ...base, strictness: "strict", similarity: 0.66 }).allow, true);
assert.equal(decideVoiceMatch({ ...base, similarity: 0.55 }).allow, true, "standard trusts the engine's match");
// Engine down / unusable clip: nothing is verified, so no voice runs, in standard or strict
// (another person's voice must never get through because the check could not run).
for (const strictness of ["standard", "strict"] as const) {
  assert.equal(decideVoiceMatch({ ...base, strictness, serviceUp: false, matched: false }).allow, false);
  assert.equal(decideVoiceMatch({ ...base, strictness, serviceUp: false, matched: false }).code, "SPEAKER_SERVICE_UNAVAILABLE");
  assert.equal(decideVoiceMatch({ ...base, strictness, audioError: true, matched: false }).allow, false);
  assert.equal(decideVoiceMatch({ ...base, strictness, audioError: true, matched: false }).code, "NO_CLIP");
}
// A replayed enrolment recording is always refused.
assert.equal(decideVoiceMatch({ ...base, replay: true }).code, "REPLAY_REJECTED");

// Standard with a cosine threshold (0.72): the score decides, not the engine's looser match.
const std = { ...base, minSimilarity: 0.72 };
assert.equal(decideVoiceMatch({ ...std, similarity: 0.74 }).allow, true, "0.74 passes 0.72");
assert.equal(decideVoiceMatch({ ...std, similarity: 0.6, matched: true }).allow, false, "engine match at 0.60 is not enough");
assert.equal(decideVoiceMatch({ ...std, similarity: 0.6 }).error, IGNORED_VOICE_MESSAGE);
assert.equal(decideVoiceMatch({ ...std, similarity: null, matched: true }).allow, true, "no score: engine decides");
// Strict is never looser than standard.
assert.equal(decideVoiceMatch({ ...std, strictness: "strict", strictMin: 0.65, similarity: 0.7 }).allow, false);
// No fallbacks: service down or an unusable clip is never let through.
assert.equal(decideVoiceMatch({ ...std, serviceUp: false, matched: false, similarity: null }).allow, false);
assert.equal(decideVoiceMatch({ ...std, audioError: true, matched: false, similarity: null }).allow, false);

// Thresholds from the environment, with safe defaults.
delete process.env.VOICE_MATCH_STRICT_MIN;
delete process.env.VOICE_MATCH_THRESHOLD;
assert.equal(voiceMatchThreshold(), 0.72);
assert.equal(strictMinSimilarity(), 0.8);
process.env.VOICE_MATCH_THRESHOLD = "0.65";
assert.equal(voiceMatchThreshold(), 0.65);
process.env.VOICE_MATCH_THRESHOLD = "abc";
assert.equal(voiceMatchThreshold(), 0.72);
process.env.VOICE_MATCH_STRICT_MIN = "0.85";
assert.equal(strictMinSimilarity(), 0.85);
process.env.VOICE_MATCH_STRICT_MIN = "0.6"; // below the standard threshold: raised to it
assert.equal(strictMinSimilarity(), 0.72);
process.env.VOICE_MATCH_STRICT_MIN = "7";
assert.equal(strictMinSimilarity(), 0.8);
delete process.env.VOICE_MATCH_STRICT_MIN;
delete process.env.VOICE_MATCH_THRESHOLD;

// The chat request: voice turns of enrolled users need a passed check.
const now = 1_000_000;
const check = (allow: boolean, at = now - 1_000): SpeakerCheck =>
  ({ checkId: "chk-1", at, outcome: allow ? "recognized" : "unknown", speakerId: null, speakerUserId: null, allow });
const turn = (o: Partial<Parameters<typeof voiceTurnAllowed>[0]>) =>
  voiceTurnAllowed({ inputMode: "voice", enrolled: true, strictness: "standard", check: check(true), requestedCheckId: "chk-1", ...o }, now);
assert.equal(turn({}), true, "own voice");
assert.equal(turn({ check: check(false) }), false, "voice did not match");
assert.equal(turn({ inputMode: "text", check: check(false) }), true, "typed chat is never checked");
assert.equal(turn({ enrolled: false, check: null, requestedCheckId: undefined }), true, "not enrolled");
assert.equal(turn({ requestedCheckId: "someone-elses" }), false, "check from elsewhere");
assert.equal(turn({ check: check(true, now - 60_000) }), false, "stale check");
assert.equal(turn({ check: { ...check(true), allow: undefined } }), false, "pre-Voice-Match check");
assert.equal(turn({ check: null, requestedCheckId: undefined }), false, "standard: no check, no run");
assert.equal(turn({ strictness: "strict", check: null, requestedCheckId: undefined }), false, "strict: no check, no run");
console.log("voice-match: ok");
