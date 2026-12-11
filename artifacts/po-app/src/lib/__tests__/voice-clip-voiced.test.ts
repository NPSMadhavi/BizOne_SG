/** The voice check gets the speech, not the silence after it. Run: npx tsx src/lib/__tests__/voice-clip-voiced.test.ts */
import assert from "node:assert/strict";
import { voicedPart } from "../voice-sample.ts";

const RATE = 16000;
const tone = (sec: number, amp = 0.2) => Float32Array.from({ length: Math.round(sec * RATE) }, (_, i) => amp * Math.sin(i / 5));
const hiss = (sec: number) => Float32Array.from({ length: Math.round(sec * RATE) }, (_, i) => 0.001 * Math.sin(i * 1.7));
const join = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

// "Save" (0.7 s of voice) followed by 3 s of silence while it was transcribed: the clip sent is
// about the 0.7 s of voice (plus padding), not 4 s that is mostly silence.
{
  const clip = join(hiss(4), tone(0.7), hiss(3));
  const out = voicedPart(clip, RATE);
  const sec = out.length / RATE;
  assert.ok(sec >= 0.7 && sec <= 1.2, `kept ${sec.toFixed(2)} s`);
}

// A longer command keeps at most the last 4 s of speech, pauses between words dropped.
{
  const clip = join(tone(2), hiss(1), tone(3), hiss(2));
  const sec = voicedPart(clip, RATE).length / RATE;
  assert.ok(sec <= 4.01 && sec >= 3.9, `capped at 4 s of speech (${sec.toFixed(2)} s)`);
}

// Too little speech to pick out (under 0.4 s with padding): passed on unchanged (the server decides).
{
  const clip = join(hiss(3), tone(0.04), hiss(1));
  assert.equal(voicedPart(clip, RATE), clip);
}

// A quick "yes" (about 0.3 s) is now enough to be picked out (the minimum was 0.6 s).
{
  const clip = join(hiss(3), tone(0.3), hiss(2));
  const sec = voicedPart(clip, RATE).length / RATE;
  assert.ok(sec >= 0.3 && sec <= 0.7, `short yes kept as speech (${sec.toFixed(2)} s)`);
}

// Silence only: unchanged too (the caller already refuses a silent buffer).
{
  const clip = hiss(2);
  assert.equal(voicedPart(clip, RATE), clip);
}

console.log("voice-clip-voiced: all passed");
