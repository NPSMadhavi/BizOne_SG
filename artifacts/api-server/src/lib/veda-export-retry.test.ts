// "do it it is not downloaded" was refused as "already done a moment ago"; "why" then read out
// "Not run: the user asked about your last action…" to the user.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkPageAction, forgetPageAction, notePageAction } from "./veda-page-action-guard.js";
import { stopReasonFor } from "./veda-stop-reason.js";
import { ABOUT_LAST_ACTION_BLOCKED } from "./veda-turn-reply.js";

const owner = "1:2";
notePageAction(owner, "export", "excel", "/employees");
for (const said of ["do it it is not downloaded", "nothing downloaded", "it didn't work", "the file never came"]) {
  assert.equal(checkPageAction(owner, "export", "excel", "/employees", said).ok, true, said);
}
// A plain repeat a moment later is still held back...
assert.equal(checkPageAction(owner, "export", "excel", "/employees", "export employees to excel").ok, false);
// ...unless the browser said it did not happen.
forgetPageAction(owner);
assert.equal(checkPageAction(owner, "export", "excel", "/employees", "export employees to excel").ok, true);

// Steps held back on a "why" turn are not a reason anything stopped.
const blocked = [
  { tool: "pageAction", ok: false, error: ABOUT_LAST_ACTION_BLOCKED, denied: false },
  { tool: "clickUiControl", ok: false, error: ABOUT_LAST_ACTION_BLOCKED, denied: false },
];
assert.equal(stopReasonFor("why you are misleading to me", "completed", blocked), null);
const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /if \(!aboutLastAction\) saveStopReason\(/);
assert.match(agent, /if \(!ack\?\.ok && ackScope\) forgetPageAction\(/);
const guide = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guide, /Never say a file "should be downloading"/);

console.log("veda-export-retry: ok");
