import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import {
  configureVoiceRuntime, endSessionToIdle, getMicPhase, startVoiceRuntime, stopVoiceRuntime,
} from "../veda-voice-runtime";

let current: FakeRecognition;
class FakeRecognition {
  onresult?: (event: unknown) => void;
  results: unknown[] = [];
  start() { current = this; }
  abort() {}
  hear(...words: string[]) {
    const resultIndex = this.results.length;
    for (const transcript of words) this.results.push(Object.assign([{ transcript }], { isFinal: true }));
    this.onresult?.({ resultIndex, results: this.results });
  }
}

async function verify() {
  Object.assign(globalThis, { window: { SpeechRecognition: FakeRecognition } });
  const events: string[] = [];
  configureVoiceRuntime({
    matchWake: text => ({ hit: /^veda\b/i.test(text), followOn: text.slice(4).trim() }),
    onWake: command => events.push(command || "wake"),
    onUtterance: text => {
      events.push(text);
      if (text === "stop") endSessionToIdle();
    },
  });
  startVoiceRuntime();
  try {
    current.hear("Veda");
    for (let i = 0; i < 5; i++) current.hear("stop", "Veda");
    assert.deepEqual(events, ["wake", ...Array(5).fill(["stop", "wake"]).flat()]);
    current.hear("stop");
    assert.equal(getMicPhase(), "IDLE");
    current.hear("unrelated speech", "Veda open assets");
    assert.equal(events.at(-1), "open assets");
    current.hear("pending words");
    endSessionToIdle();
    current.hear("Veda");
    current.hear("open", "invoices");
    await wait(180);
    assert.deepEqual(events.slice(-2), ["wake", "open invoices"]);
    assert.ok(!events.includes("unrelated speech"));
  } finally {
    stopVoiceRuntime();
    Reflect.deleteProperty(globalThis, "window");
  }
}
void verify().then(() => console.log("veda-stop-rewake: ok"));
