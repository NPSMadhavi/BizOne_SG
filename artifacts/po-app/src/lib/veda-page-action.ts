/**
 * The page's own Export, Import and Print features, used by the assistant (tool pageAction).
 * Each page builds these itself (Excel/CSV writers, import dialogs, print views), so the
 * assistant presses the page's button rather than re-implementing them. Nothing is deleted here.
 */
import { noteFilePickerOpened } from "./veda-voice-text";

export type PageActionKind = "export" | "import" | "print";
export type PageActionFormat = "excel" | "csv" | "pdf";
/** Where an import's rows come from: the computer's file window, or the page's built-in sample. */
export type PageActionSource = "file" | "sample";

/** A page's built-in sample import: loads the sample into its import preview. */
export type SampleImportResult = { ok: boolean; rows: number; label: string; note?: string };
type SampleImportHandler = () => Promise<SampleImportResult>;
let _sampleImport: SampleImportHandler | null = null;

/** The mounted page offers a built-in sample import. Returns the unregister function. */
export function registerSampleImport(handler: SampleImportHandler): () => void {
  _sampleImport = handler;
  return () => { if (_sampleImport === handler) _sampleImport = null; };
}

export function hasSampleImport(): boolean {
  return _sampleImport !== null;
}

/** What the assistant is told after a sample import (pure, for tests). */
export function sampleImportNote(r: SampleImportResult): string {
  if (!r.ok) return r.note || "The sample file could not be loaded into the import preview.";
  return `Loaded the built-in ${r.label} (${r.rows} rows) into the import preview; no file window was opened and nothing is saved yet. `
    + `To add them, press "Import (${r.rows})" with clickUiControl (ask first unless save access is on).`;
}

export type PageActionResult = {
  ok: boolean;
  action: PageActionKind;
  format?: PageActionFormat;
  /** Buttons pressed, in order ("Export", then "Excel"). */
  clicked: string[];
  /** When nothing fitted: the buttons this page does have, so the assistant can say so honestly. */
  available?: string[];
  note: string;
};

const ACTION_WORDS: Record<PageActionKind, RegExp> = {
  export: /\b(?:export|download|excel|xlsx|xls|csv|spreadsheet)\b/i,
  import: /\b(?:import|upload|bulk upload)\b/i,
  print: /\bprint\b/i,
};

const FORMAT_WORDS: Record<PageActionFormat, RegExp> = {
  excel: /\b(?:excel|xlsx|xls|spreadsheet)\b/i,
  csv: /\bcsv\b/i,
  pdf: /\bpdf\b/i,
};

/** Never pressed by this tool, whatever its label also says. */
const NEVER = /\b(?:delete|remove|void|discard|clear all)\b/i;

/**
 * Which label to press for this action: the one naming both the action and the format best,
 * else the action alone. Pure, so it can be tested without a page. -1 when none fits.
 */
export function choosePageControl(action: PageActionKind, format: PageActionFormat | undefined, labels: string[]): number {
  let best = -1;
  let bestScore = 0;
  labels.forEach((raw, i) => {
    const label = String(raw || "").replace(/\s+/g, " ").trim();
    if (!label || label.length > 60 || NEVER.test(label)) return;
    const forAction = ACTION_WORDS[action].test(label);
    const forFormat = format ? FORMAT_WORDS[format].test(label) : false;
    // A template download is not the data ("Download Template", "Sample file").
    if (action === "export" && /\b(?:template|sample)\b/i.test(label)) return;
    let score = 0;
    if (forAction) score += 10;
    if (forFormat) score += 5;
    if (format && !forFormat && Object.entries(FORMAT_WORDS).some(([f, re]) => f !== format && re.test(label))) score -= 8;
    if (/^(?:export|import|print)\b/i.test(label)) score += 1; // the plain button over a look-alike
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return bestScore >= 10 || (format && bestScore >= 5 && action === "export") ? best : -1;
}

/** The format item in a menu that opened after the first press. */
export function chooseFormatItem(format: PageActionFormat, labels: string[]): number {
  return labels.findIndex((l) => FORMAT_WORDS[format].test(String(l || "")) && !NEVER.test(String(l || "")));
}

// ------------------------------------------------------------------ the page

function visible(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function nameOf(el: HTMLElement): string {
  return (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
}

/** Pressable things on the page and in open dialogs or menus, not in the assistant or the app's menus. */
function pageControls(): Array<{ el: HTMLElement; label: string }> {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(
    'button, a[href], [role="button"], [role="menuitem"], [role="option"]',
  ));
  const out: Array<{ el: HTMLElement; label: string }> = [];
  for (const el of nodes) {
    if (!visible(el) || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") continue;
    if (el.closest("[data-veda-panel], [data-veda-ignore='true'], nav, aside")) continue;
    const header = el.closest("header");
    if (header && !header.closest("main, [role='dialog']")) continue; // the app bar, not the page
    const label = nameOf(el);
    if (label) out.push({ el, label });
  }
  return out;
}

function press(el: HTMLElement): void {
  el.scrollIntoView({ block: "center" });
  el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  el.click();
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runPageAction(action: PageActionKind, format?: PageActionFormat, source?: PageActionSource): Promise<PageActionResult> {
  if (action === "import" && source === "sample") {
    if (!_sampleImport) {
      return { ok: false, action, clicked: [], note: "This page has no built-in sample file. Open the Employees page (its Import offers a sample), or import a file the person picks." };
    }
    try {
      const r = await _sampleImport();
      return { ok: r.ok, action, clicked: r.ok ? ["Use Sample Employee CSV"] : [], note: sampleImportNote(r) };
    } catch {
      return { ok: false, action, clicked: [], note: "The sample file could not be loaded into the import preview." };
    }
  }
  const controls = pageControls();
  const i = choosePageControl(action, format, controls.map((c) => c.label));
  if (i < 0) {
    if (action === "print") {
      // No print button: the browser prints the page as it is.
      window.setTimeout(() => window.print(), 50);
      return { ok: true, action, clicked: [], note: "This page has no Print button, so the browser's print window was opened for the page." };
    }
    const available = [...new Set(controls.map((c) => c.label))].slice(0, 25);
    return { ok: false, action, format, clicked: [], available, note: `This page has no ${action} button.` };
  }
  const first = controls[i];
  press(first.el);
  const clicked = [first.label];
  // "Export" may open a menu of formats: pick the one asked for.
  if (format && !FORMAT_WORDS[format].test(first.label)) {
    await wait(350);
    const after = pageControls().filter((c) => c.el !== first.el);
    const j = chooseFormatItem(format, after.map((c) => c.label));
    if (j >= 0) {
      press(after[j].el);
      clicked.push(after[j].label);
    } else {
      const offered = after.map((c) => c.label).filter((l) => Object.values(FORMAT_WORDS).some((re) => re.test(l)));
      if (offered.length) {
        return { ok: false, action, format, clicked, available: offered, note: `Pressed ${first.label}; it offers ${offered.join(", ")}, not ${format}.` };
      }
    }
  }
  // The file window is the computer's own: "open" / "select it" next is about it (veda-voice-text).
  if (action === "import") noteFilePickerOpened();
  const note = action === "import"
    ? `Pressed ${clicked.join(" → ")}. The person chooses the file themselves in the window that opened (browser security); do not press Import again when they say "open" or "select it".`
    : `Pressed ${clicked.join(" → ")}.`;
  return { ok: true, action, format, clicked, note };
}
