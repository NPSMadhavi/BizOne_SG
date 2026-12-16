/** "Open dashboard" never answers an earlier export; "what did I say?" reaches the agent with the history it needs. Run: npx tsx src/lib/veda-turn-isolation.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asksAboutLastAction, blockedOnNavigationTurn, navigationReply } from "./veda-turn-reply.ts";
import { engineHistoryFromMessages } from "./veda-agent-route.ts";
import { bareNavigationTarget } from "./veda-instant-command.ts";

// ── 1. "Open dashboard" after an export conversation ──
const staleExport = "I'm sorry, but the Export button only opens the download dialog; it doesn't automatically start a file transfer. You'll need to confirm the download in your browser's dialog. Let me know once it appears.";
const opened = { target: "dashboard", openedLabel: "Dashboard" };
assert.equal(bareNavigationTarget("Open dashboard"), "dashboard");
assert.equal(navigationReply(staleExport, opened), "Opening Dashboard.", "the old export reply never reaches a dashboard turn");
assert.equal(navigationReply("Done.", opened), "Opening Dashboard.", "a reply that is not about the page becomes what was done");
assert.equal(navigationReply("You're now on the Dashboard. It shows income, expenses and net profit.", opened),
  "You're now on the Dashboard. It shows income, expenses and net profit.", "a reply about the opened page is kept");
assert.equal(navigationReply("Opening Payroll Processing.", { target: "payroll", openedLabel: "Payroll Processing" }), "Opening Payroll Processing.");
// Nothing opened and the reply is the old export topic: say the page was not opened, not the export.
assert.equal(navigationReply(staleExport, { target: "dashbord", openedLabel: null }), 'I couldn\'t find a page called "dashbord". Which page did you mean?');
// The unsaved-form question is about this request: kept.
const discard = "You have unsaved changes on this form. Discard them and open the Dashboard?";
assert.equal(navigationReply(discard, { target: "dashboard", openedLabel: null }), discard);

// On an "open <page>" turn only moving and reading run: the earlier export is never pressed again.
for (const tool of ["navigateTo", "goBack", "getScreenState", "openForm", "openRecord", "closeDialog"]) assert.equal(blockedOnNavigationTurn(tool, false), false, tool);
for (const tool of ["pageAction", "fillCurrentForm", "submitCurrentForm", "createInvoice", "sendDocumentEmail", "voidInvoice"]) assert.equal(blockedOnNavigationTurn(tool, false), true, tool);
assert.equal(blockedOnNavigationTurn("queryMetric", true), false, "read-only tools still run");

const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /if \(navTarget && blockedOnNavigationTurn\(call\.name/);
assert.match(route, /const navText = navigationReply\(text, \{ target: navTarget, openedLabel: openedPageLabel\(\) \}\)/);
// The reply sent is this turn's outcome, stamped with this turn's id.
assert.match(route, /type: "text", content: text, requestId, sessionId, turnId, status: outcome\.status/);

// ── 2. "previously what I said": the agent answers it from the history, no phrase list here ──
// It is not taken for a navigation or a question about her last action: it goes to the model as said.
assert.equal(bareNavigationTarget("previously what I said"), "");
assert.equal(asksAboutLastAction("previously what I said"), false);
// The engine gets the earlier turns in order, with the previous user message; only the message being
// sent now is left out of the history (it goes as the request itself).
const history = [
  { role: "user", content: "export employees to excel" },
  { role: "assistant", content: "Nothing was downloaded." },
  { role: "user", content: "open dashboard" },
  { role: "assistant", content: "Opening Dashboard." },
  { role: "user", content: "previously what I said" },
];
assert.deepEqual(engineHistoryFromMessages(history), history.slice(0, 4));
const users = engineHistoryFromMessages(history).filter((m) => m.role === "user").map((m) => m.content);
assert.deepEqual(users, ["export employees to excel", "open dashboard"], "previous user turns, oldest first");
assert.match(route, /history: engineHistoryFromMessages\(messages, 12\)/);
// The agent is told how: quote the earlier message, call no tool, do not navigate.
const guidance = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /## Questions about the conversation/);
assert.match(guidance, /quote their earlier message word for word, the one before the message they are sending now/);
assert.match(guidance, /call no tool, do not navigate/);
assert.match(guidance, /When there is no earlier user message, say so/);
// No phrase matching for it in the route or the reply helpers.
const reply = readFileSync(new URL("./veda-turn-reply.ts", import.meta.url), "utf8");
assert.doesNotMatch(route + reply, /asksWhatUserSaid|recallReply/);

console.log("veda-turn-isolation: ok");
