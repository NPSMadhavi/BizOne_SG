/**
 * What is really on screen after the assistant acted (any page, any form): the page, its heading,
 * an open dialog, and whether an editable form is showing. Sent to the server so a UI action is
 * reported as done only when the screen shows it. No page-specific code: plain DOM.
 */

export type ScreenReport = {
  path: string;
  title: string;
  dialog: string | null;
  formOpen: boolean;
  formFields: number;
  fieldLabels: string[];
};

const PANEL = "[data-veda-panel], [data-veda-ignore]";
const EDITABLE = "input:not([type=hidden]):not([type=search]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, button[role='combobox']";

function visible(el: Element): boolean {
  const h = el as HTMLElement;
  if (h.closest(PANEL)) return false;
  if (h.closest("[aria-hidden='true'], [data-state='closed']")) return false;
  const r = h.getBoundingClientRect?.();
  return Boolean(r && r.width > 0 && r.height > 0);
}

function text(el: Element | null | undefined): string {
  return String(el?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function openDialog(): HTMLElement | null {
  const list = Array.from(document.querySelectorAll<HTMLElement>("[role='dialog'], [aria-modal='true']")).filter(visible);
  return list[list.length - 1] || null;
}

function labelFor(el: HTMLElement): string {
  const id = el.getAttribute("id");
  const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  return text(byFor) || el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || "";
}

/** A box for searching or filtering a list is not a form being filled in. */
function isSearchBox(el: HTMLElement): boolean {
  const hint = `${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""} ${el.getAttribute("name") || ""}`;
  return /\b(search|filter)\b/i.test(hint);
}

export function describeScreen(): ScreenReport {
  const dialog = openDialog();
  const root: ParentNode = dialog || document.querySelector("main") || document.body;
  const fields = Array.from(root.querySelectorAll<HTMLElement>(EDITABLE)).filter((el) => visible(el) && !isSearchBox(el));
  const heading = dialog
    ? dialog.querySelector("h1, h2, h3, [data-dialog-title]")
    : document.querySelector("main h1") || document.querySelector("main h2") || document.querySelector("h1");
  return {
    path: `${window.location.pathname}${window.location.search}`,
    title: text(heading) || String(document.title || "").slice(0, 80),
    dialog: dialog ? text(dialog.querySelector("h1, h2, h3, [data-dialog-title]")) || "dialog" : null,
    // Two or more editable fields: a form (a list page has at most a search box).
    formOpen: fields.length >= 2,
    formFields: fields.length,
    fieldLabels: fields.slice(0, 8).map(labelFor).filter(Boolean),
  };
}

/** Wait until the page stops changing (route change, lazy load, dialog animation), then describe it. */
export async function settledScreen(maxMs = 1800, quietMs = 250): Promise<ScreenReport> {
  const start = Date.now();
  let last = "";
  let stableSince = Date.now();
  await new Promise((r) => setTimeout(r, 120));
  while (Date.now() - start < maxMs) {
    const s = describeScreen();
    const sig = `${s.path}|${s.title}|${s.dialog}|${s.formFields}`;
    if (sig !== last) {
      last = sig;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= quietMs) {
      return s;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  return describeScreen();
}
