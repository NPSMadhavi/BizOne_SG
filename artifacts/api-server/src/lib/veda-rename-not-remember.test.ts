/** From a live chat: "remember Praveen to Tony" (a misheard rename) was stored as a memory twice, a reply was cut to "If there's", and answers were asked for again. Run: npx tsx src/lib/veda-rename-not-remember.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vedaToolMeta } from "./veda-tool-registry.ts";
import { asksEvenWithSaveAccess } from "./veda-save-access.ts";
import { dropAnythingElse } from "./veda-bulk-fill.ts";
import { memoryTools } from "./veda-memory-tools.ts";
import { formatMemoryHitsForPrompt } from "./veda-memory-vectors.ts";

// ── A lasting memory is never stored without the user's yes, save access or not ──
assert.equal(vedaToolMeta("rememberAboutUser").requires_approval, true);
assert.equal(vedaToolMeta("rememberAboutUser", { preApproved: () => false }).requires_approval, true);
assert.equal(asksEvenWithSaveAccess("rememberAboutUser"), true, "\"don't ask before saving\" covers forms, not memories");
assert.equal(vedaToolMeta("recallMemory").requires_approval, false, "reading memory still runs freely");

// The tool tells the model that "remember X to Y" is a misheard rename, and never after "not remember".
const remember = memoryTools().find((t) => t.function.name === "rememberAboutUser")!.function.description || "";
assert.match(remember, /hears "rename" as "remember"/);
assert.match(remember, /Never call this when the user says not to remember/);
const forget = memoryTools().find((t) => t.function.name === "forgetMemory")!.function.description || "";
assert.match(forget, /just remembered was a mistake/);

// ── The reply is never cut mid-sentence ──
assert.equal(
  dropAnythingElse("The organization “Praveen Stark Industries” has been updated and saved. If there’s anything else you’d like me to do, just let me know."),
  "The organization “Praveen Stark Industries” has been updated and saved.",
);
assert.equal(dropAnythingElse("Saved. If there's anything else you need, let me know."), "Saved.");
assert.equal(dropAnythingElse("Saved. Is there anything else I can help with?"), "Saved.");
assert.equal(dropAnythingElse("Anything else?"), "Anything else?", "never empties a reply");
assert.equal(dropAnythingElse("Saved the organization."), "Saved the organization.");
assert.equal(dropAnythingElse("Anything else on this form is optional. Saved."), "Anything else on this form is optional. Saved.", "only the closing sentence");

// ── Corrections, answers already given, memory as hints ──
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /## Corrections and values already given/);
assert.match(guidance, /hears "rename" as "remember"/);
assert.match(guidance, /remove it with forgetMemory; then do what they asked, with the names they already gave/);
assert.match(guidance, /Never ask for a value the user already gave in this conversation/);
assert.match(guidance, /the user's next message is the answer: use it/);
assert.match(guidance, /When one conflicts with what the user says now, follow what they say now/);
const block = formatMemoryHitsForPrompt([{ id: 1, kind: "turn", content: "previously what I said → navigateTo /dashboard", score: 0.9, tools: ["navigateTo"] } as any]);
assert.match(block, /What the user says now always wins over these/);
assert.match(block, /a past turn's tools are not a pattern to repeat/);
const orch = readFileSync(new URL("./veda-orchestrator.ts", import.meta.url), "utf8");
assert.match(orch, /what the user says now always wins/);

console.log("veda-rename-not-remember: ok");
