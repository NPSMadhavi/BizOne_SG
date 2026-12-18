import assert from "node:assert/strict";
import { test } from "node:test";
import { bareNavigationTarget, directPage } from "../veda-instant-command.ts";
import { awaitUiAck, recordUiAck } from "../veda-ui-ack.ts";

test("only unique, known sidebar pages qualify for direct navigation", () => {
  const pages = [{ path: "/licenses", label: "Licenses" }, { path: "/assets/register", label: "Asset Register" }];
  const known = new Set(pages.map(p => p.path));
  const open = (text: string) => directPage(bareNavigationTarget(text), pages, known, []);
  assert.equal(open("Veda, please open Licenses")?.path, "/licenses");
  assert.equal(open("Go to Asset Register")?.path, "/assets/register");
  assert.equal(open("Open licenses and export PDF"), undefined);
  assert.equal(open("Open license 51"), undefined);
  assert.equal(open("Show overdue licenses"), undefined);
  assert.equal(directPage("licenses", pages, known, ["Licenses"]), undefined);
  pages.push({ path: "/unknown", label: "Reports" });
  assert.equal(open("Open reports"), undefined);
  pages.push({ path: "/other", label: "Licenses" });
  assert.equal(open("Open licenses"), undefined);
});

test("UI acknowledgement settles immediately without a polling tick, in its own session", async () => {
  const scope = { companyId: 1, userId: 3, sessionId: "one" };
  const ack = { ...scope, at: Date.now(), action: "navigate", path: "/licenses", ok: true };
  const wait = awaitUiAck(scope, ack.action, { match: a => a.path === ack.path });
  recordUiAck({ ...ack, sessionId: "other" });
  recordUiAck({ ...ack, path: "/other" });
  recordUiAck(ack);
  const first = await Promise.race([wait, new Promise(resolve => setImmediate(() => resolve("late")))]);
  assert.equal(first, ack);
  assert.equal(await awaitUiAck(scope, ack.action, { since: ack.at }), ack);
  assert.equal(await awaitUiAck(scope, ack.action, { since: ack.at + 1, timeoutMs: 5 }), null);
});
