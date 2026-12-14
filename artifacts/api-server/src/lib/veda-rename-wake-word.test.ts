// Renamed "maya" to "agent": the saved wake word "maya" kept her answering to and showing "maya".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wakeWordFollowsRename } from "./ai-assistant.js";

assert.equal(wakeWordFollowsRename("maya", "agent", "maya"), true);
assert.equal(wakeWordFollowsRename("Maya", "Agent", "Hey Maya"), true);
assert.equal(wakeWordFollowsRename("maya", "agent", "ok maya"), true);
// A wake word of its own is kept; no rename changes nothing.
assert.equal(wakeWordFollowsRename("maya", "agent", "Hey Jarvis"), false);
assert.equal(wakeWordFollowsRename("maya", "maya", "maya"), false);
assert.equal(wakeWordFollowsRename("maya", "agent", ""), false);

const lib = readFileSync(new URL("./ai-assistant.ts", import.meta.url), "utf8");
assert.match(lib, /if \(wakeWordFollowsRename\(current\.agentName, next\.agentName, next\.wakeWord\)\) next\.wakeWord = "";/);
const page = readFileSync(new URL("../../../po-app/src/pages/settings/ai-assistant-settings.tsx", import.meta.url), "utf8");
assert.match(page, /const wasDefault = !core \|\| core === f\.agentName\.trim\(\)\.toLowerCase\(\);/);

console.log("veda-rename-wake-word: ok");
