/** The speaking voice chosen in Settings → AI Assistant decides which TTS voice is requested. */
import assert from "node:assert/strict";
import { setAssistantIdentity } from "../assistant-identity.ts";
import { getSpeechVoicePrefs, parseVoiceId, speakingGender } from "../veda-voice.ts";

assert.deepEqual(parseVoiceId("en-US-female-bella"), { voiceId: "en-US-female-bella", language: "en", gender: "female" });
assert.deepEqual(parseVoiceId("en-US-male"), { voiceId: "en-US-male", language: "en", gender: "male" });
for (const notId of ["", "female", "male", "Bella", "en-US-robot"]) assert.equal(parseVoiceId(notId), null, notId);

const voiceFor = (speakingVoice: string, lang: string) => {
  setAssistantIdentity({ speakingVoice });
  return getSpeechVoicePrefs(lang).ttsVoice;
};

// Nothing chosen (or older saves): female by default, male when chosen.
assert.equal(voiceFor("", "en"), "en-US-female");
assert.equal(voiceFor("male", "en"), "en-US-male");

// A named English voice is used for English...
assert.equal(voiceFor("en-US-female-bella", "en"), "en-US-female-bella");
assert.equal(speakingGender(), "female");
// ...and other languages keep their own voice in the same gender.
assert.equal(voiceFor("en-US-female-bella", "te"), "te-IN-female");
assert.equal(voiceFor("en-US-male-puck", "ta"), "ta-IN-male");
assert.equal(speakingGender(), "male");

console.log("veda voice choice: ok");
