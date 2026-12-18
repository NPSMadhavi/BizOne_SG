/** Chat of 2026-12-18 ("open transcations", "open general", "what happen").
 * Run: npx tsx src/lib/__tests__/veda-nav-repair.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repairNavArgs } from "../veda-nav-repair.ts";
import { splitJsonObjects } from "../veda-reply-leak.ts";
import { explainStop, isWhyQuestion, stopReasonFor } from "../veda-stop-reason.ts";
import { emptyReplyText } from "../veda-turn-reply.ts";

const pages = [
  { path: "/payroll", label: "Payroll Processing", group: "Payroll" },
  { path: "/quotations", label: "Sales Quotations", group: "Transactions / General" },
  { path: "/invoices", label: "Invoices", group: "Transactions / General" },
  { path: "/manpower/customers/quotations", label: "Quotations", group: "Transactions / Man Power" },
];
const app = { keys: ["invoices", "payroll"], knownPaths: new Set(["/invoices", "/invoices/new", "/payroll"]), pages };
const fix = (a: Record<string, any>) => repairNavArgs(a, app);

// The exact arguments from that chat.
assert.equal(fix({ path: "Transactions" }).path, "/quotations");
assert.equal(fix({ path: "payroll/transactions" }).path, "/quotations");
assert.deepEqual(fix({ key: "general" }), { path: "/quotations" });
assert.deepEqual(fix({ key: "man_power" }), { path: "/manpower/customers/quotations" });
// Calls that were right stay as they are.
for (const a of [{ key: "invoices" }, { key: "invoice", path: "new" }, { path: "/invoices/new" }, { path: "/invoices/12" }, { path: "/invoices/12/edit" }, { path: "/customers?vedaNew=1" }]) {
  assert.deepEqual(fix(a), a);
}
// A bad key with a real path follows the path; a name that matches nothing is never guessed.
assert.deepEqual(fix({ key: "general", path: "/invoices" }), { path: "/invoices" });
assert.deepEqual(fix({ key: "banana" }), { key: "banana" });

// Tool arguments never reach the chat; ordinary braces do.
const leak = splitJsonObjects('{"page":"Transactions"}{"path":"payroll/transactions"}');
assert.equal(leak.rest, "");
assert.equal(leak.objects.length, 2);
assert.equal(splitJsonObjects("Use {name} in the template.").rest, "Use {name} in the template.");
assert.equal(splitJsonObjects('Done. {"a":"}"} Next?').rest, "Done.  Next?");

// "what happen" gets the reason, in plain words, once.
assert.equal(isWhyQuestion("what happen"), true);
assert.equal(isWhyQuestion("what happen your voice is changed"), false);
const error = "Invalid key: expected one of dashboard, invoices, quotations, sales_orders";
const step = { tool: "navigateTo", ok: false, error };
const said = explainStop(stopReasonFor("open general", "failed", [step, step])!);
assert.equal(said, `You asked me to "open general", but I couldn't open the page: that name doesn't match a page in BizOne.`);
assert.doesNotMatch(emptyReplyText([step]), /Invalid|expected one of/);

// Both the agent engine's tool calls and the fallback path repair the page name.
const route = readFileSync(new URL("../../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /\{ \.\.\.withRealPage\(call\.name, call\.arguments \|\| \{\}\) \}/, "engine path");
assert.match(route, /orch\.wrapExecuteTool\(name, withRealPage\(name, args \|\| \{\}\)/, "fallback path");

console.log("veda-nav-repair: ok");
