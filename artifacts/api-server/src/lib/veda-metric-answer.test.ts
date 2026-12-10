/**
 * The amount check on model replies: real amounts from tool results pass, made-up ones do not.
 * Run: node --import tsx artifacts/api-server/src/lib/veda-metric-answer.test.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { guardModelText, unavailable } = await import("./veda-metric-answer.ts");

const tool = JSON.stringify([
  { id: 41, tag: "FA-0013", type: "Air Conditioner (ac)", status: "active", cost: "476.00" },
  { id: 34, tag: "FA-0006", type: "Air Conditioner (ac)", cost: "390.00" },
  { id: 33, tag: "FA-0005", type: "Air Conditioner (ac)", cost: "450.00" },
]);
const grounding = ["2026-12-10", "list all the assets with asset name ac", tool].join(" ");
const pass = (reply: string) => assert.equal(guardModelText(reply, grounding), reply, reply);
const block = (reply: string) => assert.equal(guardModelText(reply, grounding), unavailable, reply);

// Numbered lists, counts, tags and dates around real amounts.
pass("I found 3 assets named Air Conditioner (ac):\n1. FA-0013 – S$476.00\n2. FA-0006 – S$390.00\n3. FA-0005 – S$450.00");
pass("- 1) FA-0013: $476.00");
pass("You have 3 assets worth S$476.00, S$390.00 and S$450.00, bought on 16 Jan 2026.");
pass("FA-0013 costs 476 dollars.");

// Amounts the tools never returned.
block("FA-0013 costs S$999.00.");
block("FA-0013 costs S$50.");
block("The total is S$1,316.00.");

// No amount at all: left alone.
pass("I found 3 air conditioners.");

console.log("veda-metric-answer tests passed");
