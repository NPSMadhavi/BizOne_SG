/** Form-completeness questions. Run: npx tsx src/lib/veda-form-question.test.ts */
import assert from "node:assert/strict";
import { asksFormCompleteness, checkFormFirstMessage, readLiveScreen } from "./veda-form-question.ts";

for (const q of [
  "are you sure that I have filled all the necessary details in the form",
  "have I filled all the required fields?",
  "is anything missing on the form?",
  "Are all the details filled in?",
  "check if any required field is empty",
  "is the form complete",
  "did I fill everything required?",
]) assert.equal(asksFormCompleteness(q), true, q);
for (const q of ["save it", "open fixed assets", "fill purchase date 20 July 2026", "what is the total of invoice INV13?", "the form is ready, save it"]) {
  assert.equal(asksFormCompleteness(q), false, q);
}
assert.equal(readLiveScreen([{ tool: "fillCurrentForm" }]), false);
assert.equal(readLiveScreen([{ tool: "getScreenState" }]), true);
assert.match(checkFormFirstMessage("is anything missing?"), /getScreenState/);
console.log("veda-form-question tests passed");
