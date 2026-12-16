/**
 * What the user sees now, on any page, read the way a person reads it: the route, headings and
 * breadcrumbs, the tabs (which one is open), open windows / drawers / menus, the controls (buttons,
 * links, inputs and dropdowns with their labels, values and state), tables and the visible text.
 * Plain DOM and ARIA only: no page names, no per-page selectors. The assistant reasons from this
 * ("what is in Projects?", "what's on this screen?", which button to press).
 */

export type LiveControl = { kind: "button" | "link" | "tab" | "menuitem"; label: string; disabled?: boolean; open?: boolean; selected?: boolean };
export type LiveField = { label: string; type: string; value?: string; placeholder?: string; required?: boolean; disabled?: boolean; options?: string[] };
export type LiveTable = { columns: string[]; rows: string[][]; total: number };
export type LiveScreen = {
  path: string;
  title: string;
  headings: string[];
  breadcrumbs: string[];
  tabs: { label: string; selected: boolean }[];
  /** Open windows, drawers and menus, top-most last. */
  layers: string[];
  controls: LiveControl[];
  fields: LiveField[];
  tables: LiveTable[];
  /** The page's visible text, trimmed (cards, summaries, empty-state messages). */
  text: string;
};

/** Size limits: enough to reason from, small enough to send every turn. */
export const LIMITS = { headings: 8, breadcrumbs: 6, tabs: 20, layers: 4, controls: 60, fields: 40, options: 12, tables: 3, columns: 12, rows: 15, cell: 60, text: 1500, label: 60 };

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Cap every list and string (pure, used on the browser's raw read and by tests). */
export function compactLiveScreen(raw: Partial<LiveScreen>): LiveScreen {
  const uniq = <T,>(list: T[], key: (t: T) => string) => {
    const seen = new Set<string>();
    return list.filter((t) => { const k = key(t); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  };
  return {
    path: clip(raw.path, 200),
    title: clip(raw.title, 100),
    headings: uniq((raw.headings || []).map((h) => clip(h, LIMITS.label)), (h) => h).slice(0, LIMITS.headings),
    breadcrumbs: (raw.breadcrumbs || []).map((b) => clip(b, LIMITS.label)).filter(Boolean).slice(0, LIMITS.breadcrumbs),
    tabs: uniq((raw.tabs || []).map((t) => ({ label: clip(t.label, LIMITS.label), selected: Boolean(t.selected) })), (t) => t.label).slice(0, LIMITS.tabs),
    layers: (raw.layers || []).map((l) => clip(l, 80)).filter(Boolean).slice(-LIMITS.layers),
    controls: uniq((raw.controls || []).map((c) => ({
      kind: c.kind, label: clip(c.label, LIMITS.label),
      ...(c.disabled ? { disabled: true } : {}), ...(c.open ? { open: true } : {}), ...(c.selected ? { selected: true } : {}),
    })), (c) => `${c.kind}:${c.label}`).slice(0, LIMITS.controls),
    fields: (raw.fields || []).filter((f) => f && clip(f.label, LIMITS.label)).slice(0, LIMITS.fields).map((f) => ({
      label: clip(f.label, LIMITS.label), type: clip(f.type || "text", 20),
      ...(f.value ? { value: clip(f.value, 120) } : {}),
      ...(f.placeholder ? { placeholder: clip(f.placeholder, LIMITS.label) } : {}),
      ...(f.required ? { required: true } : {}), ...(f.disabled ? { disabled: true } : {}),
      ...(f.options?.length ? { options: f.options.map((o) => clip(o, 40)).filter(Boolean).slice(0, LIMITS.options) } : {}),
    })),
    tables: (raw.tables || []).slice(0, LIMITS.tables).map((t) => ({
      columns: (t.columns || []).map((c) => clip(c, 40)).slice(0, LIMITS.columns),
      rows: (t.rows || []).slice(0, LIMITS.rows).map((r) => r.map((c) => clip(c, LIMITS.cell)).slice(0, LIMITS.columns)),
      total: Number(t.total) || (t.rows || []).length,
    })),
    text: clip(raw.text, LIMITS.text),
  };
}

// ------------------------------------------------------------------ the page

/** The assistant's own panel, the app's sidebar and top bar are not the page. */
const NOT_PAGE = "[data-veda-panel], [data-veda-ignore], nav, aside";

function shown(el: Element): boolean {
  const h = el as HTMLElement;
  if (!h.isConnected || h.closest('[aria-hidden="true"]')) return false;
  const st = window.getComputedStyle(h);
  if (st.display === "none" || st.visibility === "hidden") return false;
  const r = h.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function textOf(el: Element | null): string {
  return el ? clip((el as HTMLElement).innerText || el.textContent || "", 200) : "";
}

function labelOf(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label");
  if (aria) return clip(aria, LIMITS.label);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((id) => textOf(document.getElementById(id))).filter(Boolean).join(" ");
    if (t) return clip(t, LIMITS.label);
  }
  const id = el.getAttribute("id");
  if (id) {
    const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (lab) return clip(textOf(lab).replace(/\*/g, ""), LIMITS.label);
  }
  const wrap = el.closest("label");
  if (wrap) return clip(textOf(wrap).replace(/\*/g, ""), LIMITS.label);
  // A label just before the control in its field group (shadcn FormItem, plain div + label).
  const group = el.closest("[data-veda-item], .space-y-1, .space-y-1\\.5, .space-y-2, div");
  const near = group?.querySelector("label");
  if (near && !near.contains(el)) return clip(textOf(near).replace(/\*/g, ""), LIMITS.label);
  return clip(el.getAttribute("placeholder") || el.getAttribute("name") || el.getAttribute("title") || "", LIMITS.label);
}

function top(): ParentNode {
  const layers = openLayers();
  return layers[layers.length - 1] || document.querySelector("main") || document.body;
}

function openLayers(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[role='dialog'], [role='alertdialog'], [aria-modal='true'], [role='menu'], [role='listbox']"))
    .filter((el) => shown(el) && !el.closest("[data-veda-panel]"));
}

function readControls(root: ParentNode): LiveControl[] {
  const out: LiveControl[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("button, a[href], [role='button'], [role='tab'], [role='menuitem'], [role='option']"))) {
    if (!shown(el) || el.closest(NOT_PAGE)) continue;
    const role = el.getAttribute("role");
    if (role === "combobox") continue;
    const label = clip(el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "", LIMITS.label);
    if (!label) continue;
    const kind: LiveControl["kind"] = role === "tab" ? "tab" : role === "menuitem" || role === "option" ? "menuitem" : el.tagName === "A" ? "link" : "button";
    out.push({
      kind, label,
      disabled: (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true" || el.hasAttribute("data-disabled"),
      open: el.getAttribute("aria-expanded") === "true",
      selected: el.getAttribute("aria-selected") === "true" || el.getAttribute("data-state") === "active",
    });
  }
  return out;
}

function readFields(root: ParentNode): LiveField[] {
  const out: LiveField[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("input, textarea, select, button[role='combobox'], [role='combobox'], [role='switch'], [role='checkbox']"))) {
    if (!shown(el) || el.closest(NOT_PAGE)) continue;
    const input = el as HTMLInputElement;
    const type = el.tagName === "SELECT" ? "select" : el.getAttribute("role") === "combobox" ? "select"
      : el.getAttribute("role") === "switch" || el.getAttribute("role") === "checkbox" ? "checkbox"
        : el.tagName === "TEXTAREA" ? "textarea" : (input.type || "text");
    if (type === "hidden" || type === "file" || type === "password") continue;
    const value = type === "checkbox" ? (input.checked || el.getAttribute("aria-checked") === "true" ? "on" : "off")
      : el.tagName === "BUTTON" || el.getAttribute("role") === "combobox" ? (el.hasAttribute("data-placeholder") ? "" : textOf(el))
        : String(input.value ?? "");
    out.push({
      label: labelOf(el), type, value,
      placeholder: el.getAttribute("placeholder") || (el.hasAttribute("data-placeholder") ? textOf(el) : ""),
      required: input.required || el.getAttribute("aria-required") === "true",
      disabled: input.disabled || el.getAttribute("aria-disabled") === "true",
      options: el.tagName === "SELECT" ? Array.from((el as HTMLSelectElement).options).map((o) => o.text) : undefined,
    });
  }
  return out;
}

function readTables(root: ParentNode): LiveTable[] {
  return Array.from(root.querySelectorAll<HTMLTableElement>("table")).filter((t) => shown(t) && !t.closest(NOT_PAGE)).map((t) => {
    const body = Array.from(t.querySelectorAll("tbody tr"));
    return {
      columns: Array.from(t.querySelectorAll("thead th")).map((th) => textOf(th)),
      rows: body.slice(0, LIMITS.rows).map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => textOf(td))),
      total: body.length,
    };
  });
}

/** Visible text of the page area outside tables and form controls (cards, notes, empty states). */
function readText(root: ParentNode): string {
  const node = (root as HTMLElement).cloneNode?.(true) as HTMLElement | undefined;
  if (!node) return "";
  node.querySelectorAll("table, input, textarea, select, script, style, svg, [data-veda-panel], nav, aside").forEach((n) => n.remove());
  return clip(node.innerText || node.textContent || "", LIMITS.text);
}

/** Read the live screen now. */
export function liveScreenSnapshot(): LiveScreen | null {
  if (typeof document === "undefined") return null;
  try {
    const layers = openLayers();
    const root = top();
    const main = document.querySelector("main") || document.body;
    return compactLiveScreen({
      path: `${window.location.pathname}${window.location.search}`,
      title: textOf(main.querySelector("h1")) || document.title,
      headings: Array.from(root.querySelectorAll("h1, h2, h3, [data-dialog-title]")).filter((h) => shown(h) && !h.closest(NOT_PAGE)).map(textOf),
      breadcrumbs: Array.from(document.querySelectorAll("[aria-label*='breadcrumb' i] li, [aria-label*='breadcrumb' i] a")).filter(shown).map(textOf),
      tabs: Array.from(main.querySelectorAll<HTMLElement>("[role='tab']")).filter((t) => shown(t) && !t.closest(NOT_PAGE))
        .map((t) => ({ label: textOf(t), selected: t.getAttribute("aria-selected") === "true" || t.getAttribute("data-state") === "active" })),
      layers: layers.map((l) => textOf(l.querySelector("h1, h2, h3, [data-dialog-title]")) || l.getAttribute("aria-label") || l.getAttribute("role") || "window"),
      controls: readControls(root),
      fields: readFields(root),
      tables: readTables(root),
      text: readText(root),
    });
  } catch {
    return null;
  }
}
