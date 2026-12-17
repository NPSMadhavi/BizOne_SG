// Set VEDA_JSDOM to a directory with jsdom installed, as for veda-journal-entry.dom.test.ts.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { resolveSelection } from "../veda-table-selection.ts";

const base = process.env.VEDA_JSDOM ? path.join(process.env.VEDA_JSDOM, "test.js") : import.meta.url;
const { JSDOM } = createRequire(base)("jsdom");
const w = new JSDOM("<main></main>", { url: "http://localhost/" }).window;
Object.assign(globalThis, { window: w, document: w.document, HTMLAnchorElement: w.HTMLAnchorElement,
  HTMLInputElement: w.HTMLInputElement, HTMLButtonElement: w.HTMLButtonElement, PointerEvent: w.MouseEvent, MouseEvent: w.MouseEvent });
w.HTMLElement.prototype.scrollIntoView = () => {};
w.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 160, height: 40 });
Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
const { runPageAction, confirmStagedImport } = await import("../veda-page-action.ts");

const rows = [{ id: 4, labels: ["Devi"] }, { id: 5, labels: ["Sam"] }, { id: 9, labels: ["Sam"] }];
assert.deepEqual(resolveSelection(rows, "rows", ["devi", "#2"]).ids, [4, 5]);
assert.equal(resolveSelection(rows, "rows", ["Sam"]).ok, false);
assert.equal(resolveSelection(rows, "rows", ["Devi", "unknown"]).ok, false);
assert.deepEqual(resolveSelection(rows, "all", []).ids, [4, 5, 9]);

const main = document.querySelector("main")!;
let wrong = 0;
main.innerHTML = '<button aria-haspopup="menu">Print</button>';
main.querySelector("button")!.onclick = () => {
  main.innerHTML = '<div role="menu"><button role="menuitem">Individual print</button><button role="menuitem">Bulk print</button></div>';
  const options = main.querySelectorAll("button");
  options[0].onclick = () => { wrong++; };
  options[1].onclick = () => { main.innerHTML = '<div role="dialog">Select a month <button>January</button></div>'; };
};
const trigger = main.querySelector("button")!;
trigger.dataset.vedaPrintSelected = "0";
assert.equal((await runPageAction("print", undefined, undefined, "Bulk print")).ok, false);
assert.equal(main.querySelector('[role="menu"]'), null);
trigger.dataset.vedaPrintSelected = "2";
const bulk = await runPageAction("print", undefined, undefined, "Bulk print");
assert.deepEqual(bulk.clicked, ["Print", "Bulk print"]);
assert.match(bulk.result || "", /January/);
assert.match(bulk.note, /Nothing printed/);

main.innerHTML = '<div role="dialog">Delete records?<button>Confirm</button></div>';
main.querySelector("button")!.onclick = () => { wrong++; };
assert.equal((await confirmStagedImport()).ok, false);

main.innerHTML = "<button>Import PDF</button><button>Export PDF</button>";
main.querySelectorAll("button")[0].onclick = () => { wrong++; };
main.querySelectorAll("button")[1].onclick = () => {
  const a = document.createElement("a");
  a.download = "payroll.pdf";
  a.href = "blob:http://localhost/mock";
  a.onclick = e => e.preventDefault();
  a.click();
};
const pdf = await runPageAction("export", "pdf");
assert.equal(pdf.ok, true, pdf.note);
assert.match(pdf.note, /payroll.pdf/);
main.querySelectorAll("button")[1].textContent = "Export Excel";
const wrongFormat = await runPageAction("export", "excel");
assert.equal(wrongFormat.ok, false);
assert.match(wrongFormat.note, /payroll.pdf/);
main.innerHTML = "<button>Import from PDF/Excel</button>";
main.querySelector("button")!.onclick = () => {
  main.innerHTML = '<div role="dialog">Import preview <button>Import (2)</button></div>';
  main.querySelector("button")!.onclick = () => {
    main.innerHTML = '<div role="status">2 rows imported</div>';
  };
};
assert.equal((await runPageAction("import", "excel")).ok, true);
const imported = await confirmStagedImport();
assert.equal(imported.ok, true);
assert.match(imported.result || "", /2 rows imported/);
assert.equal(wrong, 0);
console.log("Bulk print, import, export and selection DOM checks passed");
