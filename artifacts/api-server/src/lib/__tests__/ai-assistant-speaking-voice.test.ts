import assert from "node:assert/strict";
import { isRemovedSpeakingVoice, normalizeSpeakingVoice } from "../ai-assistant.ts";

// Stored in the existing company_ai_assistants.speaking_voice column.
assert.equal(normalizeSpeakingVoice(""), "");
assert.equal(normalizeSpeakingVoice("default"), "");
assert.equal(normalizeSpeakingVoice("female"), "female");
assert.equal(normalizeSpeakingVoice("male"), "male");
assert.equal(normalizeSpeakingVoice("en-US-female"), "en-US-female");
assert.equal(normalizeSpeakingVoice(" en-US-female-bella "), "en-US-female-bella");
assert.equal(normalizeSpeakingVoice("en-US-male-puck"), "en-US-male-puck");

// Anything else keeps what was saved (undefined), never stores junk.
for (const bad of [undefined, null, 42, "Bella", "en-US-robot", "en-US-female-<script>", "EN-us-female", "x".repeat(200)]) {
  assert.equal(normalizeSpeakingVoice(bad), undefined, String(bad));
}

// Nicole was removed: it can't be saved (the saved voice is kept), and is recognised as removed.
assert.equal(normalizeSpeakingVoice("en-US-female-nicole"), undefined);
assert.equal(isRemovedSpeakingVoice("en-US-female-nicole"), true);
assert.equal(isRemovedSpeakingVoice("en-US-female-sarah"), false);
assert.equal(normalizeSpeakingVoice("en-US-female-sarah"), "en-US-female-sarah");

console.log("ai-assistant speaking voice: ok");
