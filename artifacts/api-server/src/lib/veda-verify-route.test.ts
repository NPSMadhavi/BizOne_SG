/** POST /api/ai-assistant/verify: answers, auth, un-enrolled users. Run: npx tsx src/lib/veda-verify-route.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyHttpAnswer, voiceTurnAllowed } from "./veda-speaker-context.ts";
import { decideVoiceMatch } from "./ai-assistant-policy.ts";

// A refused voice is a 200 with allow:false and its code (it was a 403 "Forbidden" in the console).
for (const code of ["NO_CLIP", "UNAUTHORIZED_SPEAKER", "VOICE_NEEDS_RECORDING", "SPEAKER_SERVICE_UNAVAILABLE"]) {
  const a = verifyHttpAnswer({ allow: false, code, error: "x", check: { secret: 1 } });
  assert.equal(a.status, 200, code);
  assert.equal(a.body.allow, false);
  assert.equal(a.body.code, code);
  assert.equal("check" in a.body, false, "the session check never goes to the browser");
}
assert.deepEqual(verifyHttpAnswer({ allow: true, code: "SPEAKER_VERIFIED", checkId: "c1" }).body, { allow: true, code: "SPEAKER_VERIFIED", checkId: "c1" });

// The route: no 403 for a refusal; a missing login is still 401, a missing company 400.
const route = readFileSync(new URL("../routes/ai-assistant.ts", import.meta.url), "utf8");
const verify = route.slice(route.indexOf('router.post("/ai-assistant/verify"'));
assert.ok(!/status\(403\)|\? 200 : 403/.test(verify.slice(0, verify.indexOf("});"))), "verify never answers 403");
assert.match(route, /if \(!userId\) \{\s*res\.status\(401\)/);
assert.match(route, /Active company context required/);

// Not enrolled: any voice runs, nothing is checked, and the chat turn is not blocked.
assert.deepEqual(
  decideVoiceMatch({ enrolled: false, strictness: "standard", serviceUp: false, matched: false, similarity: null, replay: false, audioError: true, strictMin: 0.8 }),
  { allow: true, code: "NOT_ENROLLED", error: "" },
);
assert.equal(voiceTurnAllowed({ inputMode: "voice", enrolled: false, check: null, requestedCheckId: undefined }), true);

console.log("veda-verify-route: all passed");
