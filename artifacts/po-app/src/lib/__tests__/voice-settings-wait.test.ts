/** Voice check waits for the voice settings after page load. Run with the po-app test runner. */
import assert from "node:assert/strict";
import { waitForVoiceSettings } from "../speaker-gate.ts";

// Settings arrive after 400 ms: waits for them, then decides.
{
  let t = 0;
  const ok = await waitForVoiceSettings(() => t >= 400, 3000, async (ms) => { t += ms; });
  assert.equal(ok, true);
  assert.ok(t >= 400 && t < 600, `waited ${t} ms`);
}
// Already loaded: no wait at all.
{
  let t = 0;
  assert.equal(await waitForVoiceSettings(() => true, 3000, async (ms) => { t += ms; }), true);
  assert.equal(t, 0);
}
// Never loads: gives up at the limit instead of hanging the command.
{
  let t = 0;
  assert.equal(await waitForVoiceSettings(() => false, 3000, async (ms) => { t += ms; }), false);
  assert.equal(t, 3000);
}
console.log("voice-settings-wait: all passed");
