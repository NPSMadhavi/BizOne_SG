/** The live screen read is generic, capped and deduped; replies never bleed across turns. Run: npx vite-node src/lib/__tests__/veda-live-screen.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compactLiveScreen, LIMITS } from "../veda-live-screen.ts";
import { eventForOtherTurn } from "../veda-turn-guard.ts";
import { joinReplyChunk } from "../veda-reply-join.ts";

// ── A Projects page as the browser reads it: nothing in the reader names Projects ──
const projects = compactLiveScreen({
  path: "/projects",
  title: "  Projects  ",
  headings: ["Projects", "Projects", "Active projects"],
  breadcrumbs: ["Home", "Projects"],
  tabs: [{ label: "All", selected: false }, { label: "Active", selected: true }, { label: "Active", selected: false }, { label: "Closed", selected: false }],
  layers: [],
  controls: [
    { kind: "button", label: "New Project" },
    { kind: "button", label: "New Project" },
    { kind: "button", label: "Filter", open: true },
    { kind: "button", label: "Delete", disabled: true },
  ],
  fields: [{ label: "Search", type: "search", placeholder: "Search projects" }, { label: "", type: "text" }],
  tables: [{ columns: ["Code", "Name", "Status"], rows: [["P-001", "Marina Tower", "Active"], ["P-002", "Jurong Depot", "Active"]], total: 2 }],
  text: "2   projects\n shown",
});
assert.equal(projects.title, "Projects");
assert.deepEqual(projects.headings, ["Projects", "Active projects"], "duplicate headings dropped");
assert.deepEqual(projects.tabs.map((t) => `${t.label}${t.selected ? "*" : ""}`), ["All", "Active*", "Closed"], "the open tab stays marked, its duplicate dropped");
assert.deepEqual(projects.controls.map((c) => c.label), ["New Project", "Filter", "Delete"]);
assert.equal(projects.controls[1].open, true);
assert.equal(projects.controls[2].disabled, true);
assert.equal(projects.fields.length, 1, "a field without a label is not reported");
assert.equal(projects.tables[0].rows[1][1], "Jurong Depot");
assert.equal(projects.text, "2 projects shown", "white space collapsed");

// ── Caps: a huge page never makes a huge request ──
const big = compactLiveScreen({
  controls: Array.from({ length: 500 }, (_, i) => ({ kind: "button" as const, label: `Button ${i}` })),
  tables: [{ columns: ["A"], rows: Array.from({ length: 300 }, (_, i) => [`row ${i}`]), total: 300 }],
  text: "x".repeat(10000),
});
assert.equal(big.controls.length, LIMITS.controls);
assert.equal(big.tables[0].rows.length, LIMITS.rows);
assert.equal(big.tables[0].total, 300, "the real row count is kept for \"how many\"");
assert.equal(big.text.length, LIMITS.text);

// ── The reader holds no per-page rules ──
const src = readFileSync(new URL("../veda-live-screen.ts", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // code only, not the comments' examples
for (const page of ["projects", "payroll", "invoice", "employee", "customer"]) {
  assert.ok(!new RegExp(page, "i").test(src), `no page-specific code for ${page}`);
}

// ── Zero stale-reply bleed ──
// An event stamped with another request's id is never joined onto this turn.
assert.equal(eventForOtherTurn("req-old", "req-new"), true);
assert.equal(eventForOtherTurn("req-new", "req-new"), false);
assert.equal(eventForOtherTurn("", "req-new"), false, "unstamped events (older servers) still show");
// Each turn starts from an empty reply: the previous turn's words are not in the new one.
let turn1 = "";
for (const c of ["I opened Projects.", " It has 2 projects."]) turn1 = joinReplyChunk(turn1, c).full;
let turn2 = "";
const events = [
  { turnId: "req-1", content: " It has 2 projects." }, // late text from turn 1
  { turnId: "req-2", content: "Payroll is open." },
];
for (const ev of events) {
  if (eventForOtherTurn(ev.turnId, "req-2")) continue;
  turn2 = joinReplyChunk(turn2, ev.content).full;
}
assert.equal(turn1, "I opened Projects. It has 2 projects.");
assert.equal(turn2, "Payroll is open.");
// The panel resets the reply per turn and checks the turn id on every text event.
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /eventForOtherTurn\(evTurnId, requestId\)\) continue/);
assert.match(panel, /screenSnapshot: liveScreenSnapshot\(\)/);

console.log("veda-live-screen: ok");
