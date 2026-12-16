// Customers page, no Export button: "I've clicked the Export button. The spreadsheet should start
// downloading…" — the export step had failed. Such a reply is replaced with what happened.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { falseDownloadClaim } from "./veda-turn-reply.js";

const claim = "I’ve clicked the Export button. The spreadsheet should start downloading to your browser’s download bar. Let me know when you see it.";
const noButton = [
  { tool: "navigateTo", ok: true },
  { tool: "pageAction", ok: false, error: "This page has no export button that can be pressed now." },
];
assert.equal(falseDownloadClaim(claim, noButton), "This page has no Export button, so nothing was downloaded.");

// No export run at all (only the page opened, or Export clicked as a plain control).
assert.match(String(falseDownloadClaim(claim, [{ tool: "navigateTo", ok: true }, { tool: "clickUiControl", ok: true }])), /^Nothing was downloaded/);

// Pressed, but no file came: the browser's note, without the lines meant for the model.
const noFile = [{ tool: "pageAction", ok: false, error: "Pressed Export → Excel, but no file was downloaded; the screen says: No data to export. Do not say it is downloading. Tell the user exactly this." }];
assert.equal(falseDownloadClaim(claim, noFile), "Nothing was downloaded. I pressed Export → Excel, but no file was downloaded; the screen says: No data to export.");

// A real download stands (Employees: employees-2026-12-16.xlsx; Customers: customers-…xlsx).
const ok = [{ tool: "navigateTo", ok: true }, { tool: "pageAction", ok: true }];
assert.equal(falseDownloadClaim("The file customers-2026-12-16.xlsx has been downloaded.", ok), null);
assert.equal(falseDownloadClaim("The file employees‑2026‑12‑16.xlsx has been downloaded.", ok), null);
// Replies that do not claim an export are untouched.
assert.equal(falseDownloadClaim("This page has no Export button.", noButton), null);
assert.equal(falseDownloadClaim("The backup was downloaded.", [{ tool: "clickUiControl", ok: true }]), null);

const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /const truth = falseDownloadClaim\(outcome\.text, stepResults\);/);
const guide = readFileSync(new URL("../../config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guide, /do not invent other views or reports to export from/);

console.log("veda-false-download-claim: ok");
