/**
 * The verification badge: read-only turns are verified from the records they read; "Not verified"
 * is kept for changes nothing confirmed.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-verify.test.ts
 */
import assert from "node:assert/strict";
import { goalFromTurn } from "./veda-goal.ts";
import type { ToolObservation } from "./veda-observe.ts";

process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { isReadOnlyTool, verifyTaskOutcome } = await import("./veda-verify.ts");

const obs = (tool: string, ok = true, extra: Partial<ToolObservation> = {}): ToolObservation => ({ tool, ok, summary: "", ...extra });
const verify = (text: string, observations: ToolObservation[], spoken: string) =>
  verifyTaskOutcome({ goal: goalFromTurn(text), observations, spoken });

// The live trace: 10 read steps for full details of 5 assets above $500, one lookup missed.
{
  const steps = [
    obs("getScreenState"), obs("listRecords"), obs("getAsset", false, { error: "Asset not found" }),
    ...["getAsset", "getAsset", "getAsset", "getAsset", "getAsset"].map((t) => obs(t)),
    obs("searchAssets"), obs("openRecord"),
  ];
  const r = verify("fetch full details of fixed assets above $500", steps,
    "Here are the 5 assets above $500: FA-0001 Laptop, S$1,850.00, purchased 16 Jan 2026 ...");
  assert.deepEqual([r.verified, r.claim], [true, "Read from records"]);
}

// Record details that sound like changes ("created on", "status: sent") are not claims.
assert.equal(verify("show invoice INV-12", [obs("getInvoice")], "INV-12 was created on 5 Feb and its status is sent.").claim,
  "Read from records");

// Only looked at the screen.
assert.deepEqual(
  Object.values(verify("what is on this page", [obs("getScreenState"), obs("scrollPage")], "This page lists 3 assets.")).slice(0, 2),
  [true, "Read from the screen"],
);

// Every read failed: not verified, but not "Not verified" either.
assert.deepEqual(
  Object.values(verify("show asset FA-99", [obs("getAsset", false)], "I couldn't find asset FA-99.")).slice(0, 2),
  [false, "Could not read the records"],
);

// A read-only turn whose reply claims a change is still checked as a change.
assert.equal(verify("rename the asset", [obs("getAsset")], "I've renamed the asset to Air Conditioner.").claim, "Not verified");

// A change was attempted (a tool that can save) and failed: "Not verified".
assert.equal(verify("save the asset", [obs("getAsset"), obs("submitCurrentForm", false)], "The asset is ready.").claim, "Not verified");

// A change that worked keeps its existing badge.
assert.deepEqual(
  Object.values(verify("create an asset", [obs("createAsset")], "Asset FA-0014 created.")).slice(0, 2),
  [true, "Completed with tool evidence"],
);

// Tools that can change data never count as read-only.
for (const t of ["fillCurrentForm", "submitCurrentForm", "clickUiControl", "pageAction", "createAsset", "updateAsset", "voidInvoice"]) {
  assert.equal(isReadOnlyTool(t), false, t);
}
for (const t of ["listRecords", "getAsset", "searchAssets", "getScreenState", "navigateTo", "openRecord"]) {
  assert.equal(isReadOnlyTool(t), true, t);
}

console.log("veda-verify tests passed");
