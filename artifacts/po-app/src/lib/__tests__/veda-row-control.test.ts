import assert from "node:assert/strict";
import { test } from "node:test";
import { matchScannedControl, normalizeControlText, type ScannedControl } from "../veda-ui.ts";

function edit(id: string): ScannedControl {
  const row = { querySelectorAll: () => [{ textContent: id }] };
  const element = { closest: () => row } as unknown as HTMLElement;
  return { id, name: "Edit asset", kind: "button", section: "", element };
}

test("repeated edit controls require an unambiguous row", () => {
  const rows = [edit("FA10"), edit("FA1")];
  const match = (text: string) => matchScannedControl(text, normalizeControlText(text), rows);
  assert.equal(match("Edit asset").status, "ambiguous");
  const exact = match("Edit asset FA1");
  assert.equal(exact.status, "matched");
  if (exact.status === "matched") assert.equal(exact.control.id, "FA1");
  rows.pop();
  assert.equal(match("Edit asset FA1").status, "none");
});
