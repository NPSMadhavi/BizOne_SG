/**
 * Speaker context handed to Veda: only a fresh, matching, server-side check counts, and
 * nothing but a clean match of the signed-in user is treated as "recognized".
 * Run: node --test artifacts/api-server/src/lib/veda-speaker-context.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SPEAKER_CHECK_TTL_MS,
  outcomeFromEngine,
  speakerContextForTurn,
  speakerPromptBlock,
  type SpeakerCheck,
} from "./veda-speaker-context.ts";

const NOW = 1_000_000;
const check = (over: Partial<SpeakerCheck> = {}): SpeakerCheck => ({
  checkId: "spk-1", at: NOW - 1000, outcome: "recognized", speakerId: "uuid-7", speakerUserId: 7, ...over,
});

test("signed-in user's own voice", () => {
  assert.deepEqual(speakerContextForTurn(check(), "spk-1", 7, NOW), {
    speaker_id: "uuid-7", user_id: "7", status: "recognized", is_signed_in_user: true,
  });
});

test("another enrolled person at this user's session is not the account owner", () => {
  const ctx = speakerContextForTurn(check({ speakerUserId: 9, speakerId: "uuid-9" }), "spk-1", 7, NOW)!;
  assert.equal(ctx.status, "recognized_other_user");
  assert.equal(ctx.is_signed_in_user, false);
  assert.match(speakerPromptBlock(ctx), /not the signed-in user/);
});

test("unknown, uncertain, replay and outage carry no identity", () => {
  for (const [outcome, status] of [["unknown", "unknown"], ["uncertain", "uncertain"], ["replay", "unknown"], ["unavailable", "unavailable"]] as const) {
    assert.deepEqual(
      speakerContextForTurn(check({ outcome, speakerId: null, speakerUserId: null }), "spk-1", 7, NOW),
      { speaker_id: null, user_id: null, status, is_signed_in_user: false },
    );
  }
});

test("no check, wrong id, missing id or stale check gives no speaker context", () => {
  assert.equal(speakerContextForTurn(undefined, "spk-1", 7, NOW), null);
  assert.equal(speakerContextForTurn(check(), "spk-other", 7, NOW), null);
  assert.equal(speakerContextForTurn(check(), undefined, 7, NOW), null);
  assert.equal(speakerContextForTurn(check({ at: NOW - SPEAKER_CHECK_TTL_MS - 1 }), "spk-1", 7, NOW), null);
  assert.equal(speakerContextForTurn(check({ at: NOW + 5000 }), "spk-1", 7, NOW), null);
});

test("engine status mapping never upgrades uncertainty to a match", () => {
  assert.equal(outcomeFromEngine("matched", true), "recognized");
  assert.equal(outcomeFromEngine("matched", false), "unknown");
  assert.equal(outcomeFromEngine("ambiguous", false), "uncertain");
  assert.equal(outcomeFromEngine("uncertain", false), "uncertain");
  assert.equal(outcomeFromEngine("replay_detected", false), "replay");
  assert.equal(outcomeFromEngine("unknown_speaker", false), "unknown");
  assert.equal(outcomeFromEngine("not_matched", false), "unknown");
});

test("prompt lines say recognition never authorises, and never name anyone", () => {
  for (const status of ["recognized", "recognized_other_user", "uncertain", "unknown"] as const) {
    const line = speakerPromptBlock({ speaker_id: "uuid-7", user_id: "7", status, is_signed_in_user: status === "recognized" });
    assert.match(line, /never authorises/);
    assert.doesNotMatch(line, /uuid-7/);
  }
  assert.equal(speakerPromptBlock(null), "");
});
