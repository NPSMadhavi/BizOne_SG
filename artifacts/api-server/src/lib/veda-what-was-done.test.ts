/** From a live chat: "Tony Stark Industries" ran 7 steps, opened Quotations and said only "Done."; "why did you open Sales Quotations?" got "I didn't". Run: npx tsx src/lib/veda-what-was-done.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { doneStepLabel } from "./veda-step-label.ts";
import { emptyReplyText, stripActionsNote, unverifiedActionClaim } from "./veda-turn-reply.ts";
import { groupsForTurn } from "./veda-tool-select.ts";

// ── "Done." says what was done ──
assert.equal(doneStepLabel("updateOrganization", { name: "Tony Stark Industries" }), 'updated organization "Tony Stark Industries"');
assert.equal(doneStepLabel("navigateTo", { path: "/quotations" }), 'navigated to "/quotations"');
assert.equal(doneStepLabel("sendDocumentEmail", {}), "sent document email");
assert.equal(
  emptyReplyText([
    { tool: "updateOrganization", ok: true, label: 'updated organization "Tony Stark Industries"' },
    { tool: "navigateTo", ok: true, label: 'navigated to "/quotations"' },
  ]),
  'Done: updated organization "Tony Stark Industries"; navigated to "/quotations".',
  "a wrong step is visible to the user",
);
assert.equal(emptyReplyText([{ tool: "submitCurrentForm", ok: true }]), "Done.", "no labels: as before");
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /label: doneStepLabel\(call\.name, args\)/);

// ── The claim check only judges turns that tried to act ──
// "but you said I didn't open sales quotation page": no action this turn, the reply retells an earlier one.
assert.match(route, /!bulkFill && stepResults\.some\(\(s\) => !READ_ONLY_TOOL_NAMES\.has\(s\.tool\) && !isMemoryTool\(s\.tool\)\)\)/);
assert.equal(unverifiedActionClaim("I opened Sales Quotations.", [{ tool: "updateOrganization", ok: true }]), "Nothing was opened, because that step was not done.", "still checked when the turn acted");

// ── The history note is the app's, never part of a reply ──
assert.equal(stripActionsNote("Done.\n[Actions run in this turn: Opened Quotations]"), "Done.");
assert.equal(stripActionsNote("Saved."), "Saved.");
assert.match(route, /text = dedupeReplySentences\(stripActionsNote\(text\)\);/);
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /\[Actions run in this turn: …\]" under one of your earlier replies is the app's record/);

// ── Renaming on Projects > Organizations & Sites gets the organization tools ──
assert.ok(groupsForTurn({ text: "Tony Stark Industries", paths: ["/projects/organizations-sites"] }).includes("organization"));
assert.ok(groupsForTurn({ text: "rename it", paths: ["/settings/organizations"] }).includes("organization"));
assert.ok(!groupsForTurn({ text: "Tony Stark Industries", paths: ["/quotations"] }).includes("organization"));

console.log("veda-what-was-done: ok");
