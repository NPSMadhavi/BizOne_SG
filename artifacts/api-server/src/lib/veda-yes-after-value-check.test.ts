// Employee Work Contract (Test Employee / EMP3): "do it" → "Could you confirm the employee's date of
// birth as 30 December 1989?" → "yes" → "Shall I go ahead and submit current form?". The yes was
// the final word: the fill and the save run on it, with no second question.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { confirmedQuestion, coveredByYes, confirmsValue } from "./veda-confirm-loop.js";

const messages = [
  { role: "user", content: "do it" },
  { role: "assistant", content: "Could you confirm the employee's date of birth as 30 December 1989?" },
  { role: "user", content: "yes" },
];
const yesTo = confirmedQuestion(messages, "yes");
assert.equal(yesTo, "Could you confirm the employee's date of birth as 30 December 1989?");
// What the engine's autoApprove gets for this turn: both run without asking.
const autoApprove = (names: string[]) => names.every((n) => coveredByYes(yesTo, n));
assert.equal(autoApprove(["fillCurrentForm", "submitCurrentForm"]), true, "no 'Shall I go ahead and submit current form?'");

// Same for "Is that correct?" and a bare "Shall I go ahead?".
assert.equal(coveredByYes("Salary 6000 and joining date 14/12/2026. Is that correct?", "submitCurrentForm"), true);
assert.equal(coveredByYes("Shall I go ahead?", "submitCurrentForm"), true);
assert.equal(confirmsValue("Should I use 30 December 1989 for the date of birth?"), true);

// The yes never stretches to sending, posting, deleting or another record.
for (const tool of ["sendDocumentEmail", "deleteRecord", "voidInvoice", "postJournalEntry", "createVendor"]) {
  assert.equal(coveredByYes(yesTo, tool), false, tool);
}
assert.equal(coveredByYes("Shall I go ahead and send it to ravi@x.com?", "submitCurrentForm"), false);
// Not a yes, or not a question: nothing is approved.
assert.equal(confirmedQuestion(messages.slice(0, 2).concat({ role: "user", content: "no, 1990" }), "no, 1990"), "");

// The model is told the same.
const prompt = readFileSync(new URL("./veda-system-prompt.ts", import.meta.url), "utf8");
const guide = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
for (const text of [prompt, guide]) assert.match(text, /is the final word: fill that value and save the open form now/);
// agent.ts passes the yes to the engine's approval check.
const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /autoApprove: \(names\) => names\.every\(\(n\) => approves\(n\) \|\| coveredByYes\(yesTo, n\)\)/);

console.log("veda-yes-after-value-check: ok");
