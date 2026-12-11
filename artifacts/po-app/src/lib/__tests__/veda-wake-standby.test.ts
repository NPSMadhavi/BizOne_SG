/**
 * Waking her at a normal voice, again and again. Run: npx tsx src/lib/__tests__/veda-wake-standby.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  HUNG_TURN_MS, IDLE_THINKING_MS, STALE_BARGE_MS, STALE_SPEAKING_MS,
  standbyRepair, wakeAfterUncheckedCommand, wakeWhileActive, type StandbyState,
} from "../veda-standby-repair.ts";
import { DEFAULT_VAD, evaluateVadFrame, vadConfigForSensitivity } from "../veda-voice-engine.ts";
import { MIN_SPEECH_LEVEL, speechLevel, voicedPart } from "../voice-sample.ts";

// ── 1. A normal voice is loud enough ──
// 8 s microphone buffer, a short command (0.6 s) said at a normal level, silence around it.
const rate = 16000;
const buffer = new Float32Array(rate * 8);
const speechRms = 0.006;
for (let i = rate * 7; i < rate * 7 + rate * 0.6; i++) buffer[i] = speechRms * Math.SQRT2 * Math.sin((2 * Math.PI * 180 * i) / rate);
assert.ok(speechLevel(buffer) >= MIN_SPEECH_LEVEL, `normal speech counts (${speechLevel(buffer).toFixed(4)})`);
assert.ok(speechLevel(buffer) > 0.005, "measured at the speech, not averaged with the silence");
assert.equal(speechLevel(new Float32Array(rate * 8)), 0, "silence stays silence");
// The clip sent for the check is the speech, not 8 s of room noise.
assert.ok(voicedPart(buffer).length < rate * 1.2);

// Recording starts at conversational level (was 0.018: only a raised voice started it).
assert.ok(DEFAULT_VAD.onsetRms <= 0.01);
{
  // A normal voice (0.012 RMS) held for a moment fires onset; at the old 0.018 it never did.
  let st = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  let fired = false;
  for (let t = 1000; t <= 1300; t += 20) {
    const r = evaluateVadFrame(st, 0.012, t, DEFAULT_VAD, 0);
    st = r.state;
    fired = fired || r.onset;
  }
  assert.equal(fired, true, "normal speech starts recording");
  let old = { speechStartedAt: 0, firedOnset: false, lastLoudAt: 0, heard: false };
  let oldFired = false;
  for (let t = 1000; t <= 1300; t += 20) {
    const r = evaluateVadFrame(old, 0.012, t, { ...DEFAULT_VAD, onsetRms: 0.018 }, 0);
    old = r.state;
    oldFired = oldFired || r.onset;
  }
  assert.equal(oldFired, false, "the old threshold missed it");
}
assert.ok(vadConfigForSensitivity(2.5).onsetRms >= 0.005, "never so low that room hum triggers it");

// ── 2. Wake is not blocked by a voice check that could not run ──
assert.equal(wakeAfterUncheckedCommand("NO_CLIP"), true, "too short / too quiet: she still wakes");
assert.equal(wakeAfterUncheckedCommand("SPEAKER_SERVICE_UNAVAILABLE"), true, "403 / service down: she still wakes");
assert.equal(wakeAfterUncheckedCommand("VOICE_NOT_LEARNT"), true);
assert.equal(wakeAfterUncheckedCommand("UNAUTHORIZED_SPEAKER"), false, "another person is still ignored");
assert.equal(wakeAfterUncheckedCommand("REPLAY_REJECTED"), false);

// ── 3. Stuck states are undone so the next wake is heard ──
const base: StandbyState = {
  phase: "IDLE", phaseForMs: 0, recDesired: true, recRunning: true, restartPending: false, micHeld: false,
  bargeListenerActive: false, bargeForMs: 0, speechBusy: false, micBlocked: false, turnBusy: false,
};
assert.equal(standbyRepair(base), "none", "healthy standby");
// THINKING after an utterance nobody picked up: the recogniser never restarted.
assert.equal(standbyRepair({ ...base, phase: "THINKING", recRunning: false, phaseForMs: IDLE_THINKING_MS }), "release_thinking");
assert.equal(standbyRepair({ ...base, phase: "THINKING", recRunning: false, phaseForMs: 2000 }), "none", "a turn is about to start");
assert.equal(standbyRepair({ ...base, phase: "THINKING", turnBusy: true, phaseForMs: 60_000 }), "none", "a long turn is left alone");
assert.equal(standbyRepair({ ...base, phase: "THINKING", turnBusy: true, phaseForMs: HUNG_TURN_MS }), "release_thinking", "a hung turn is not");
// SPEAKING with nothing playing, the barge listener left on.
assert.equal(standbyRepair({ ...base, phase: "SPEAKING", phaseForMs: STALE_SPEAKING_MS }), "release_speaking");
assert.equal(standbyRepair({ ...base, phase: "SPEAKING", speechBusy: true, phaseForMs: 30_000 }), "none", "she is talking");
assert.equal(standbyRepair({ ...base, bargeListenerActive: true, bargeForMs: STALE_BARGE_MS, recRunning: false }), "release_barge");
// The recogniser should run but is not, and nothing will restart it.
assert.equal(standbyRepair({ ...base, recRunning: false }), "restart_recognition");
assert.equal(standbyRepair({ ...base, phase: "LISTENING", recRunning: false }), "restart_recognition");
assert.equal(standbyRepair({ ...base, recRunning: false, restartPending: true }), "none");
assert.equal(standbyRepair({ ...base, recRunning: false, micBlocked: true }), "none", "echo tail: it restarts by itself");
assert.equal(standbyRepair({ ...base, recRunning: false, micHeld: true }), "none", "Settings is recording a sample");

// Her name while a conversation is marked active.
assert.equal(wakeWhileActive({ waitingForSpeech: true, turnBusyForMs: 0, speaking: false, quietForMs: 0 }), "ack");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 0, speaking: false, quietForMs: 5000 }), "restart", "a lost loop is restarted");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 20_000, speaking: false, quietForMs: 20_000 }), "ignore", "she is working on it");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: HUNG_TURN_MS, speaking: false, quietForMs: HUNG_TURN_MS }), "restart", "a hung turn is restarted");
assert.equal(wakeWhileActive({ waitingForSpeech: false, turnBusyForMs: 0, speaking: true, quietForMs: 9000 }), "ignore");

// ── Wiring ──
const runtime = readFileSync(new URL("../veda-voice-runtime.ts", import.meta.url), "utf8");
assert.match(runtime, /_supervisor = setInterval\(superviseStandby, 2000\)/);
assert.match(runtime, /export function startVoiceRuntime[\s\S]*?startStandbySupervisor\(\);/);
assert.match(runtime, /export function stopVoiceRuntime\(\) \{\s*stopStandbySupervisor\(\);/);
assert.match(runtime, /if \(prev !== next\) _phaseAt = Date\.now\(\);/);
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /const loopGen = \+\+loopGenRef\.current;/);
assert.match(panel, /if \(loopGen === loopGenRef\.current\) \{\s*convActiveRef\.current = false;/, "an old loop's cleanup never ends a newer one");
assert.match(panel, /isTurnBusy: \(\) => inFlightRef\.current \|\| isSpeakingRef\.current/);
assert.match(panel, /if \(wakeAfterUncheckedCommand\(lastSpeakerRejectCode\(\)\)\) \{/);
assert.match(panel, /const what = wakeWhileActive\(/);
// A bare wake is never sent to the voice check.
assert.match(panel, /if \(!followOn\) run\(\);/);

console.log("veda-wake-standby: ok");
