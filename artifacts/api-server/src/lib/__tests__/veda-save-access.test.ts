/** "Don't ask me, just save": what it covers and what still asks. Run: npx tsx src/lib/__tests__/veda-save-access.test.ts */
import assert from "node:assert/strict";
import { hasSaveAccess, preApprovedBySaveAccess, setSaveAccess } from "../veda-save-access.ts";
import { vedaToolMeta } from "../veda-tool-registry.ts";

const owner = "bizone:1:7";
assert.equal(hasSaveAccess(owner), false);
assert.equal(preApprovedBySaveAccess(owner, "submitCurrentForm"), false, "off by default: saving asks");

setSaveAccess(owner, true);
assert.equal(hasSaveAccess(owner), true);
for (const n of ["submitCurrentForm", "createInvoice", "createEmployee", "createAsset", "confirmDocument"]) {
  assert.equal(preApprovedBySaveAccess(owner, n), true, `${n} runs without asking`);
  assert.equal(vedaToolMeta(n, { preApproved: (t) => preApprovedBySaveAccess(owner, t) }).requires_approval, false, n);
}
for (const n of ["voidInvoice", "sendDocumentEmail", "knockOffInvoice", "forgetMemory", "updateOrganization", "deleteInvoice"]) {
  assert.equal(preApprovedBySaveAccess(owner, n), false, `${n} still asks`);
}
assert.equal(preApprovedBySaveAccess("bizone:1:8", "submitCurrentForm"), false, "only for the user who gave it");
assert.equal(preApprovedBySaveAccess("bizone:2:7", "submitCurrentForm"), false, "only in that company");

// It runs out, and "ask me again" ends it.
assert.equal(hasSaveAccess(owner, Date.now() + 25 * 3_600_000), false, "expires");
setSaveAccess(owner, true);
setSaveAccess(owner, false);
assert.equal(preApprovedBySaveAccess(owner, "submitCurrentForm"), false);
assert.equal(vedaToolMeta("submitCurrentForm").requires_approval, true, "without save access saving asks");
console.log("veda-save-access tests passed");

// The user's own words, in any phrasing, turn it on (same turn) or off.
import { saveAccessIntent } from "../veda-save-access.ts";
for (const on of [
  "What I say, don't ask me to say.", "dont ask me", "Do not ask me again, just do it", "stop asking",
  "no need to ask", "just save it", "go ahead and save everything", "save without asking",
  "I'm giving you access for now", "you have full access",
]) assert.equal(saveAccessIntent(on), "on", on);
for (const off of ["ask me before saving again", "ask me first", "always ask", "keep asking me"]) {
  assert.equal(saveAccessIntent(off), "off", off);
}
for (const none of ["save it", "go for it", "post a journal of 500", "don't check the GST box", "just create an invoice", "ask the customer for their email"]) {
  assert.equal(saveAccessIntent(none), null, none);
}
console.log("veda-save-access phrases passed");
