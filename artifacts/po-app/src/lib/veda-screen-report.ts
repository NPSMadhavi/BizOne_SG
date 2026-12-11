/**
 * What is really on screen after the assistant acted (any page, any form): the page, its heading,
 * an open dialog, and whether an editable form is showing. Sent to the server so a UI action is
 * reported as done only when the screen shows it. No page-specific code: plain DOM.
 */
import { visiblePageActions } from "./veda-page-action";

export type ScreenReport = {
  path: string;
  title: string;
  dialog: string | null;
  formOpen: boolean;
  formFields: number;
  fieldLabels: string[];
  /** Validation messages the form is showing ("Salary Type: Invalid enum value…"). */
  fieldErrors: string[];
  /** Summary cards the page shows (Dashboard KPIs): what a person reads off the screen. */
  metrics?: { label: string; value: string }[];
  /** Still loading when the report was sent (spinner, skeleton or data request still open). */
  loading?: boolean;
  /** The Import / Export / Print / Email buttons the page or its open window shows. */
  actions?: string[];
};

/**
 * Data requests the page has open. A page right after navigation renders its headings at once and
 * its numbers only when these return (the Dashboard showed SGD 0.00 cards for a moment, and the
 * assistant read that). The agent's own calls are not the page loading.
 */
let openApiRequests = 0;
export function openPageRequests(): number { return openApiRequests; }
function trackPageRequests() {
  if (typeof window === "undefined" || typeof window.fetch !== "function") return;
  const w = window as unknown as { __vedaFetchTracked?: boolean; fetch: typeof fetch };
  if (w.__vedaFetchTracked) return;
  w.__vedaFetchTracked = true;
  const inner = w.fetch.bind(window);
  w.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const counted = /\/api\//.test(url) && !/\/api\/(?:agent|voice|veda|tts|stt)\b/.test(url);
    if (!counted) return inner(input, init);
    openApiRequests++;
    return inner(input, init).finally(() => { openApiRequests = Math.max(0, openApiRequests - 1); });
  }) as typeof fetch;
}
trackPageRequests();

const PANEL = "[data-veda-panel], [data-veda-ignore]";
const EDITABLE = "input:not([type=hidden]):not([type=search]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, button[role='combobox'], button[data-veda-date-picker]";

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

/** Nearest label text for a field (label[for], aria-label, or a label in the same field block). */
function fieldName(el: HTMLElement): string {
  const own = labelFor(el);
  if (own && own !== el.getAttribute("name")) return own;
  let cur: HTMLElement | null = el.parentElement;
  for (let i = 0; cur && i < 4; i++, cur = cur.parentElement) {
    const lbl = cur.querySelector("label");
    if (lbl && text(lbl)) return text(lbl).replace(/\*/g, "").trim();
  }
  return own;
}

/**
 * Errors the form shows next to its fields, read the standard accessible way: a field marked
 * aria-invalid and the message it points to (aria-describedby / aria-errormessage). Any form.
 */
function visibleFieldErrors(root: ParentNode): string[] {
  const out: string[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[aria-invalid='true']"))) {
    if (!visible(el)) continue;
    const ids = `${el.getAttribute("aria-errormessage") || ""} ${el.getAttribute("aria-describedby") || ""}`
      .split(/\s+/).filter(Boolean);
    const msg = ids.map((id) => document.getElementById(id)).filter((m) => m && visible(m) && text(m))
      .map((m) => text(m)).filter((m, i, a) => a.indexOf(m) === i).slice(-1)[0] || "invalid value";
    const line = `${fieldName(el) || "field"}: ${msg}`.slice(0, 160);
    if (!out.includes(line)) out.push(line);
    if (out.length >= 8) break;
  }
  // Error lines under fields whose control does not carry aria-invalid (custom inputs).
  for (const msg of Array.from(root.querySelectorAll<HTMLElement>("[id$='-form-item-message']"))) {
    if (out.length >= 8) break;
    const t = text(msg);
    if (!t || !visible(msg) || out.some((o) => o.endsWith(t))) continue;
    const label = text(msg.parentElement?.querySelector("label") || null);
    out.push(`${label.replace(/\s*\*\s*$/, "") || "field"}: ${t}`.slice(0, 160));
  }
  for (const alert of Array.from(root.querySelectorAll<HTMLElement>("[role='alert']"))) {
    if (out.length >= 8) break;
    const t = text(alert);
    if (t && visible(alert) && !out.some((o) => o.includes(t))) out.push(t.slice(0, 160));
  }
  return out;
}

const LOADING = "[aria-busy='true'], [data-loading='true'], [role='progressbar'], .animate-spin, .animate-pulse";

/** Is the page still loading: a spinner or skeleton in the page, or its data requests still open. */
export function pageBusy(): boolean {
  if (openApiRequests > 0) return true;
  const main = document.querySelector("main") || document.body;
  return Array.from(main.querySelectorAll(LOADING)).some(visible);
}

/** Summary cards marked data-veda-metric (label) with their shown value. */
function visibleMetrics(root: ParentNode): { label: string; value: string }[] {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-veda-metric]")).filter(visible).slice(0, 20)
    .map((el) => ({
      label: String(el.dataset.vedaMetric || "").slice(0, 60),
      value: text(el.querySelector("[data-veda-metric-value]") || el),
    }))
    .filter((m) => m.label && m.value);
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
    fieldErrors: visibleFieldErrors(root),
    ...(() => { const m = visibleMetrics(root); return m.length ? { metrics: m } : {}; })(),
    ...(() => { const a = visiblePageActions(); return a.length ? { actions: a } : {}; })(),
  };
}

/**
 * Wait until the page has finished: nothing loading and nothing changing for `quietMs`, at most
 * `maxMs`. Pure (clock and sampling passed in) so it is tested without a browser.
 */
export async function settle<T>(opts: {
  sample: () => { sig: string; busy: boolean; value: T };
  maxMs: number;
  quietMs: number;
  stepMs?: number;
  firstDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ value: T; settled: boolean }> {
  const now = opts.now || Date.now;
  const sleep = opts.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = now();
  let last = "";
  let quietSince = now();
  await sleep(opts.firstDelayMs ?? 120);
  for (;;) {
    const s = opts.sample();
    if (s.sig !== last || s.busy) {
      last = s.sig;
      quietSince = now();
    } else if (now() - quietSince >= opts.quietMs) {
      return { value: s.value, settled: true };
    }
    if (now() - start >= opts.maxMs) return { value: s.value, settled: !s.busy };
    await sleep(opts.stepMs ?? 80);
  }
}

/** The page's visible text, short: numbers filling in after a load change it. */
function contentSig(): string {
  const main = document.querySelector("main");
  const t = String((main as HTMLElement | null)?.innerText || "");
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `${t.length}:${h}`;
}

/**
 * Wait until the page stops changing (route change, lazy load, dialog animation) and has finished
 * loading its data (spinners, skeletons, open requests), then describe it. Still loading at the
 * limit: the report says so (loading: true) so the server can look again.
 */
export async function settledScreen(maxMs = 1800, quietMs = 250): Promise<ScreenReport> {
  const out = await settle({
    maxMs,
    quietMs,
    sample: () => {
      const s = describeScreen();
      return {
        sig: `${s.path}|${s.title}|${s.dialog}|${s.formFields}|${s.fieldErrors.join("|")}|${contentSig()}`,
        busy: pageBusy(),
        value: s,
      };
    },
  });
  return out.settled ? out.value : { ...out.value, loading: true };
}
