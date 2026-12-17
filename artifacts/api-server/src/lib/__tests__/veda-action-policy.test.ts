import assert from "node:assert/strict";
import { requestsDeletion, mayCloseAssistant } from "../veda-action-policy.ts";

for (const t of ["delete both", "Delete all employees", "remove these records", "click delete", "please erase the duplicates", "can you delete it?"]) {
  assert.equal(requestsDeletion(t), true, t);
}
assert.equal(requestsDeletion("both", "Which one should I delete?"), true);
for (const t of ["open payroll", "print both", "remove the filter", "show deleted records", "export the selected rows"]) {
  assert.equal(requestsDeletion(t), false, t);
  assert.equal(mayCloseAssistant(t), false);
}
assert.equal(mayCloseAssistant("close the chat"), true);
assert.equal(mayCloseAssistant("don't close the chat"), false);
console.log("Veda action policy passed");
