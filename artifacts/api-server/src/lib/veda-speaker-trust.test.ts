/** Short commands after a passed voice check. Run: npx tsx src/lib/veda-speaker-trust.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SPEAKER_TRUST_MS, trustedSpeakerCheck, trustsRecentVerification, voiceTurnAllowed } from "./veda-speaker-context.ts";

const now = 1_000_000_000;
// Voice passed 2 minutes ago: a "yes" too short to check passes on that.
assert.equal(trustsRecentVerification("NO_CLIP", now - 2 * 60_000, now), true);
// Never verified in this session, or too long ago: still refused.
assert.equal(trustsRecentVerification("NO_CLIP", undefined, now), false);
assert.equal(trustsRecentVerification("NO_CLIP", now - SPEAKER_TRUST_MS - 1, now), false);
// A voice that was checked and did NOT match is never let through on trust.
assert.equal(trustsRecentVerification("UNAUTHORIZED_SPEAKER", now - 1000, now), false);
assert.equal(trustsRecentVerification("REPLAY_REJECTED", now - 1000, now), false);
assert.equal(trustsRecentVerification("SPEAKER_SERVICE_UNAVAILABLE", now - 1000, now), false);
assert.equal(SPEAKER_TRUST_MS, 10 * 60_000);

// The trusted pass is a real check for the chat turn that follows.
const check = trustedSpeakerCheck(7, now);
assert.equal(check.allow, true);
assert.equal(voiceTurnAllowed({ inputMode: "voice", enrolled: true, check, requestedCheckId: check.checkId }, now + 1000), true);

// Saved samples not learnt yet do not switch Voice Match on, and never refuse a command.
const src = readFileSync(new URL("./ai-assistant.ts", import.meta.url), "utf8");
assert.match(src, /return \{ enrolled: learnt, pending,/);
assert.match(src, /code: "VOICE_NOT_LEARNT_YET"/);
assert.ok(!/allow: false, code: "VOICE_NOT_LEARNT"/.test(src));
// The verify route renews trust only on a pass and checks a missing clip against it.
const route = readFileSync(new URL("../routes/ai-assistant.ts", import.meta.url), "utf8");
assert.match(route, /trustsRecentVerification\(result\.code, verifiedAt, now\)/);
assert.match(route, /vedaSpeakerVerifiedAt = now/);

console.log("veda-speaker-trust: all passed");
