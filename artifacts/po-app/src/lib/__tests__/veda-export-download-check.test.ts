// "export employee data in excel": the agent pressed Export (which only opens a menu), said "check
// your download bar" three times, and nothing downloaded. Now success means a file really started.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { downloadStarted, watchDownloads } from "@/lib/veda-download-watch";
import { chooseFormatItem } from "@/lib/veda-page-action";

function fakeEnv() {
  const calls: string[] = [];
  const anchorProto: any = {
    click() { calls.push("click"); },
    dispatchEvent(_ev: Event) { calls.push("dispatch"); return true; },
  };
  const url: any = { createObjectURL: () => "blob:x" };
  const win: any = { open: () => null };
  const inputProto: any = { click() { calls.push("input"); } };
  return { env: { anchorProto, url, win, inputProto }, calls, anchorProto, url, win, inputProto };
}

// SheetJS XLSX.writeFile: a link with a download name, clicked.
{
  const f = fakeEnv();
  const origClick = f.anchorProto.click;
  const stop = watchDownloads(f.env);
  assert.equal(downloadStarted(stop.peek()), false, "nothing yet");
  f.anchorProto.click.call({ getAttribute: (n: string) => (n === "download" ? "employees-2026-12-16.xlsx" : null), href: "blob:abc" });
  const seen = stop();
  assert.deepEqual(seen.files, ["employees-2026-12-16.xlsx"]);
  assert.equal(downloadStarted(seen), true);
  assert.equal(f.calls[0], "click", "the page's own click still runs");
  assert.equal(f.anchorProto.click, origClick, "restored after stop");
}
// jsPDF / FileSaver: a click event dispatched on a detached link.
{
  const f = fakeEnv();
  const stop = watchDownloads(f.env);
  f.anchorProto.dispatchEvent.call({ getAttribute: () => "employees.pdf" }, { type: "click" } as Event);
  assert.deepEqual(stop().files, ["employees.pdf"]);
}
// Only the menu opened: no file, no success.
{
  const f = fakeEnv();
  const stop = watchDownloads(f.env);
  assert.equal(downloadStarted(stop()), false);
}
// Import: the computer's file window counts as opened; other inputs do not.
{
  const f = fakeEnv();
  const stop = watchDownloads(f.env);
  f.inputProto.click.call({ type: "text" });
  f.inputProto.click.call({ type: "file" });
  assert.equal(stop().fileWindows, 1);
}

// The Employees Export menu: "Excel" is picked when the user asked for Excel, or by default.
assert.equal(chooseFormatItem("excel", ["Excel", "PDF"]), 0);
assert.equal(chooseFormatItem("pdf", ["Excel", "PDF"]), 1);

const src = readFileSync(new URL("../veda-page-action.ts", import.meta.url), "utf8");
assert.match(src, /if \(first\.el\.getAttribute\("aria-expanded"\) !== "true"\) press\(first\.el\);/, "an open menu is not closed again");
assert.match(src, /waited >= PAGE_READY_MS/, "waits for a page still loading");
assert.match(src, /but no file was downloaded/);

console.log("veda-export-download-check: ok");
