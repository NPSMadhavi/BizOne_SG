/** Reasoning from the live screen, corrections that replace a waiting question, and no unbacked "done". Run: npx tsx src/lib/veda-live-screen.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveScreenPromptBlock, sanitizeLiveScreen } from "./veda-live-screen.ts";
import { sanitizeScreen } from "./veda-screen-check.ts";
import { isNewRequestWhilePending } from "./veda-confirm-loop.ts";
import { unverifiedActionClaim } from "./veda-turn-reply.ts";

// ── The Projects page, as the browser sends it ──
const projects = sanitizeLiveScreen({
  path: "/projects",
  title: "Projects",
  headings: ["Projects"],
  breadcrumbs: ["Home", "Projects"],
  tabs: [{ label: "All", selected: false }, { label: "Active", selected: true }, { label: "Closed" }],
  layers: [],
  controls: [{ kind: "button", label: "New Project" }, { kind: "button", label: "Delete", disabled: true }, { kind: "tab", label: "Active", selected: true }],
  fields: [{ label: "Search", type: "search", placeholder: "Search projects" }, { label: "Status", type: "select", value: "Active", options: ["All", "Active", "Closed"] }],
  tables: [{ columns: ["Code", "Name", "Status"], rows: [["P-001", "Marina Tower", "Active"], ["P-002", "Jurong Depot", "Active"]], total: 2 }],
  text: "2 projects",
});
assert.ok(projects);
const block = liveScreenPromptBlock(projects);
assert.match(block, /Route: \/projects · "Projects"/);
assert.match(block, /Tabs: All · \[Active\] · Closed/, "the open tab is marked");
assert.match(block, /Buttons and links: New Project · Delete \(disabled\)/);
assert.doesNotMatch(block, /Buttons and links:[^\n]*Active/, "tabs are not listed as buttons");
assert.match(block, /Status="Active" \[All\/Active\/Closed\]/);
assert.match(block, /Table 1 \(2 rows shown\): Code \| Name \| Status/);
assert.match(block, /· P-002 \| Jurong Depot \| Active/);
// No Export on this page: the block says a missing control is missing, so the model cannot claim it.
assert.doesNotMatch(block, /Export/);
assert.match(block, /not listed here is not on this screen/);

// ── Untrusted input is cleaned: wrong types, huge sizes, nothing useful ──
assert.equal(sanitizeLiveScreen(null), null);
assert.equal(sanitizeLiveScreen("x"), null);
assert.equal(sanitizeLiveScreen({}), null);
const messy = sanitizeLiveScreen({
  path: "/x", controls: Array.from({ length: 400 }, (_, i) => ({ label: `B${i}`, disabled: "yes" })),
  tables: [{ columns: ["A"], rows: Array.from({ length: 99 }, () => ["v"]), total: 1e12 }], text: "y".repeat(9999),
})!;
assert.equal(messy.controls.length, 60);
assert.equal(messy.controls[0].disabled, undefined, "only a real true counts");
assert.equal(messy.tables[0].rows.length, 15);
assert.equal(messy.tables[0].total, 100000);
assert.equal(messy.text.length, 1500);
assert.equal(liveScreenPromptBlock(null), "");

// ── After an action the screen report keeps the live read (getScreenState "live") ──
const after = sanitizeScreen({ path: "/projects", title: "Projects", live: { path: "/projects", title: "Projects", controls: [{ kind: "button", label: "New Project" }] } });
assert.equal(after?.live?.controls[0].label, "New Project");
assert.equal(sanitizeScreen({ path: "/projects", title: "Projects" })?.live, undefined);

// ── The route wires the snapshot into both prompts and the turn's screen state ──
const route = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(route, /sanitizeLiveScreen\(req\.body\?\.screenSnapshot\)/);
assert.match(route, /\.\.\.\(liveNow \? \{ live: liveNow \} : \{\}\)/);
assert.equal((route.match(/liveScreenBlock/g) || []).length >= 3, true, "gateway prompt and engine context both get it");

// ── A correction or new request replaces the waiting question; an answer keeps it ──
for (const t of [
  "no, open payroll instead",
  "actually show me the projects",
  "instead, tell me what is on this screen",
  "I want to see the vendors",
  "let's go to the dashboard",
  "can you export this to excel",
  "rather open the closed projects tab",
]) {
  assert.equal(isNewRequestWhilePending("awaiting_approval", t), true, t);
  assert.equal(isNewRequestWhilePending("awaiting_input", t), true, t);
}
for (const t of ["yes", "no", "no, save it", "go ahead", "cancel", "IT", "Marina Tower", "the second one", "5000", "make it 5000"]) {
  assert.equal(isNewRequestWhilePending("awaiting_approval", t), false, t);
  assert.equal(isNewRequestWhilePending("awaiting_input", t), false, t);
}
// The route tells the model which question was dropped.
assert.match(route, /The user moved on instead of answering: drop that question/);

// ── Never "done" without a tool that did it ──
const opened = [{ tool: "navigateTo", ok: true }];
assert.equal(unverifiedActionClaim("I've voided INV5.", opened), "Nothing was voided, because that step was not done.");
assert.equal(unverifiedActionClaim("Saved the employee.", [{ tool: "fillCurrentForm", ok: true }]), "Nothing was saved, because that step was not done.");
assert.equal(unverifiedActionClaim("I clicked New Project. The form is open.", opened), "No button was pressed, because that step was not done. The form is open.");
assert.equal(
  unverifiedActionClaim("I sent the invoice to a@b.com.", [{ tool: "sendDocumentEmail", ok: false, error: "No recipient address. Ask the user for one." }]),
  "Nothing was sent: No recipient address.",
  "the real reason, without the note meant for the model",
);
assert.equal(unverifiedActionClaim("I deleted the draft.", []), "Nothing was deleted, because that step was not done.");
// Backed claims, plans, questions, negations and data descriptions stay.
assert.equal(unverifiedActionClaim("Saved the employee.", [{ tool: "submitCurrentForm", ok: true }]), null);
assert.equal(unverifiedActionClaim("I've voided INV5.", [{ tool: "voidInvoice", ok: true }]), null);
assert.equal(unverifiedActionClaim("Opened Projects. It has 2 projects.", opened), null);
assert.equal(unverifiedActionClaim("Shall I save it?", []), null);
assert.equal(unverifiedActionClaim("I haven't saved it yet.", []), null);
assert.equal(unverifiedActionClaim("I'll void INV5 once you confirm.", []), null);
assert.equal(unverifiedActionClaim("The invoice status is Voided.", opened), null);
assert.equal(unverifiedActionClaim("Projects lists 2 projects: Marina Tower and Jurong Depot.", []), null);
assert.match(route, /unverifiedActionClaim\(outcome\.text, stepResults\)/);

console.log("veda-live-screen: ok");
