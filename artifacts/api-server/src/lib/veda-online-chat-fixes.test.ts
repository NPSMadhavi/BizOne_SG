// Fixes from the online chat log of 14 Dec 2026 (Backup & Restore, Dashboard, "why").
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripModelPlanning } from "./veda-reply-leak.js";
import { focusStillCurrent } from "./veda-record-focus.js";
import { asksAboutLastAction } from "./veda-turn-reply.js";
import { bareNavigationTarget } from "./veda-instant-command.js";
import { guardModelText, unavailable } from "./veda-metric-answer.js";
import { buildVedaLiveContextBlock } from "./veda-system-prompt.js";

// 1. gpt-oss planning sent as the reply.
assert.equal(
  stripModelPlanning(`We need to ask confirmation. Use "Are you sure you want to restore the 11 December 2026 backup of 9.37 MB? "Are you sure you want to restore the 11 December 2026 backup of 9.37 MB?`),
  "Are you sure you want to restore the 11 December 2026 backup of 9.37 MB?",
);
assert.equal(stripModelPlanning(`The user wants the latest backup. Say: "The latest backup is from 14 Dec 2026."`), "The latest backup is from 14 Dec 2026.");
// Ordinary replies are left alone.
for (const ok of [
  "We need the GST number before I can save this vendor.",
  "Opening Backup & Restore.",
  "Use the Restore button next to the backup you want.",
  "The backup from 14 December 2026 is now restored.",
]) assert.equal(stripModelPlanning(ok), ok, ok);

// 2. Anita Raj's record stayed "in focus" on the Dashboard: "read it again" read her record.
const anita = { entity: "employees", name: "Anita Raj" };
assert.equal(focusStillCurrent(anita, "/dashboard", "read all that again"), false);
assert.equal(focusStillCurrent(anita, "/dashboard", "read it 10 times"), false);
assert.equal(focusStillCurrent(anita, "/employees", "read it again"), true);
assert.equal(focusStillCurrent(anita, "/dashboard", "what is Anita's salary"), true);
assert.equal(focusStillCurrent(anita, "/dashboard", "what is her salary"), true);
assert.equal(focusStillCurrent(anita, "/dashboard", "open that employee"), true);
assert.equal(focusStillCurrent(null, "/employees", "it"), false);

// 3. A bare "why" asks about the last reply: no tools, no "I didn't actually do that yet".
for (const q of ["why", "Why?", "so why", "how come"]) assert.equal(asksAboutLastAction(q), true, q);
for (const q of ["why not", "why don't you open payroll"]) assert.equal(asksAboutLastAction(q), false, q);

// 4. "go back to dashboard" is a plain move (it drops the cut-off "close the window").
assert.ok(bareNavigationTarget("go back to dashboard"), "go back to dashboard");
const agent = readFileSync(new URL("../routes/agent.ts", import.meta.url), "utf8");
assert.match(agent, /const interruptedLine = navTarget \? "" : interruptedContextLine\(/);

// 5. Dashboard cards are sent with the message: the model sees them, and the amount check accepts them.
const ctx = buildVedaLiveContextBlock({
  companyId: 1, currentPath: "/dashboard",
  screenContext: { metrics: [{ label: "Total Income", value: "$90,339" }, { label: "Net Profit", value: "-$282,086" }] },
} as any);
assert.match(ctx, /Summary cards on screen now.*Total Income: \$90,339.*Net Profit: -\$282,086/);
assert.match(agent, /pageMetrics/);
const panel = readFileSync(new URL("../../../po-app/src/components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /pageMetrics: .*describeScreen\(\)\.metrics/);
const screenJson = JSON.stringify({ metrics: [{ label: "Total Income", value: "$90,339" }, { label: "Total Expenses", value: "$372,426" }] });
const read = "Total Income $90,339, Total Expenses $372,426.";
assert.equal(guardModelText(read, screenJson), read);
// Rounded from the tool's exact figure is the same amount; a made-up one is still refused.
assert.equal(guardModelText("Total Income is $90,339.", '{"value":90339.47}'), "Total Income is $90,339.");
assert.equal(guardModelText("Total Income is $95,000.", screenJson), unavailable);

assert.equal(bareNavigationTarget("go back to the previous page"), "");
assert.equal(bareNavigationTarget("go back"), "");

console.log("veda-online-chat-fixes: ok");
