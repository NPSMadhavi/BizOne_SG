/** One reply per turn, history in order, labelled header icons. Run: npx vite-node src/lib/__tests__/veda-panel-chrome.test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { historyForServer } from "../veda-turn-history.ts";

// ── The history sent to the agent: every earlier user turn, in order, one reply per turn ──
const turns = [
  { id: "1", role: "user" as const, content: "open dashboard" },
  { id: "2", role: "assistant" as const, content: "Opening Dashboard." },
  { id: "3", role: "user" as const, content: "previously what I said" },
];
assert.deepEqual(historyForServer(turns).map((m) => `${m.role}:${m.content}`), [
  "user:open dashboard",
  "assistant:Opening Dashboard.",
  "user:previously what I said",
]);

// Each reply carries what it did on screen, so "why did you open Sales Quotations?" can be answered.
const acted = historyForServer([
  { role: "user", content: "Tony Stark Industries" },
  { role: "assistant", content: "Done.", toolCalls: ["updateOrganization", "navigateTo"], stepLabels: ["Updating organization", "Opened Quotations"] },
  { role: "user", content: "why did you open sales quotations" },
]);
assert.equal(acted[1].content, "Done.\n[Actions run in this turn: Updating organization; Opened Quotations]");
assert.equal(acted[0].content, "Tony Stark Industries", "user words unchanged");
assert.equal(historyForServer([{ role: "assistant", content: "Hi." }])[0].content, "Hi.", "no actions, no note");
assert.equal(historyForServer([{ role: "assistant", content: "x", toolCalls: ["navigateTo"], stepLabels: [""] }])[0].content, "x\n[Actions run in this turn: navigateTo]");

const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
// The panel sends that history plus the new message, in order.
assert.match(panel, /const history = historyForServer\(messages\);/);
assert.match(panel, /\[\.\.\.history, \{ role: "user", content: userContent \}\]/);
// No "Standing by" bubble is ever added to the chat.
assert.doesNotMatch(panel, /standbyMessage\(\)/);

// ── Header icons: bigger click area, tooltip and aria-label that agree and follow the state ──
const header = panel.slice(panel.indexOf("onClick={toggleHandsFree}") - 800, panel.indexOf("<X className=\"h-4 w-4\" />") + 40);
assert.match(header, /title=\{voiceLabel\}\s*aria-label=\{voiceLabel\}\s*aria-pressed=\{handsFree\}/);
assert.match(header, /Turn off voice live/);
assert.match(header, /Turn on voice live/);
assert.match(header, /title="New chat"\s*aria-label="New chat"/);
assert.match(header, /title=\{isDocked \? "Undock: float the panel" : "Dock the panel to the side"\}\s*aria-label=\{isDocked \? "Undock: float the panel" : "Dock the panel to the side"\}/);
assert.match(header, /title=\{`Close \$\{assistantName\}`\}\s*aria-label=\{`Close \$\{assistantName\}`\}/);
assert.equal((header.match(/w-8 h-8/g) || []).length, 4, "four icons with the larger click area");
assert.match(header, /flex items-center gap-1\.5/);
// ── Disclaimer ──
assert.match(panel, /<p className="text-\[10px\] text-slate-500 text-center mt-1\.5">\s*\{assistantName\} can make mistakes/);

console.log("veda-panel-chrome: ok");
