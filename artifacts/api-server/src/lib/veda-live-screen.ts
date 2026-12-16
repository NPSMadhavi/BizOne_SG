/**
 * The browser's generic read of the screen (po-app/src/lib/veda-live-screen.ts): route, headings,
 * tabs, open windows, controls, fields, tables and visible text, for any page. Cleaned here (the
 * browser is not trusted for sizes or types) and written as one block the model reasons from, so
 * "what is in Projects?" or "is there an Export button?" is answered from what is really shown,
 * not from per-page rules.
 */

export type LiveScreen = {
  path: string;
  title: string;
  headings: string[];
  breadcrumbs: string[];
  tabs: { label: string; selected: boolean }[];
  layers: string[];
  controls: { kind: string; label: string; disabled?: boolean; open?: boolean; selected?: boolean }[];
  fields: { label: string; type: string; value?: string; placeholder?: string; required?: boolean; disabled?: boolean; options?: string[] }[];
  tables: { columns: string[]; rows: string[][]; total: number }[];
  text: string;
};

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const list = (v: unknown, n: number): any[] => (Array.isArray(v) ? v.slice(0, n) : []);

export function sanitizeLiveScreen(raw: unknown): LiveScreen | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const s: LiveScreen = {
    path: clip(r.path, 200),
    title: clip(r.title, 100),
    headings: list(r.headings, 8).map((h) => clip(h, 60)).filter(Boolean),
    breadcrumbs: list(r.breadcrumbs, 6).map((h) => clip(h, 60)).filter(Boolean),
    tabs: list(r.tabs, 20).map((t) => ({ label: clip(t?.label, 60), selected: t?.selected === true })).filter((t) => t.label),
    layers: list(r.layers, 4).map((l) => clip(l, 80)).filter(Boolean),
    controls: list(r.controls, 60).map((c) => ({
      kind: clip(c?.kind, 10) || "button", label: clip(c?.label, 60),
      ...(c?.disabled === true ? { disabled: true } : {}), ...(c?.open === true ? { open: true } : {}), ...(c?.selected === true ? { selected: true } : {}),
    })).filter((c) => c.label),
    fields: list(r.fields, 40).map((f) => ({
      label: clip(f?.label, 60), type: clip(f?.type, 20) || "text",
      ...(f?.value ? { value: clip(f.value, 120) } : {}), ...(f?.placeholder ? { placeholder: clip(f.placeholder, 60) } : {}),
      ...(f?.required === true ? { required: true } : {}), ...(f?.disabled === true ? { disabled: true } : {}),
      ...(Array.isArray(f?.options) && f.options.length ? { options: list(f.options, 12).map((o) => clip(o, 40)).filter(Boolean) } : {}),
    })).filter((f) => f.label),
    tables: list(r.tables, 3).map((t) => ({
      columns: list(t?.columns, 12).map((c) => clip(c, 40)),
      rows: list(t?.rows, 15).map((row) => list(row, 12).map((c) => clip(c, 60))),
      total: Math.max(0, Math.min(100000, Number(t?.total) || 0)),
    })),
    text: clip(r.text, 1500),
  };
  return s.path || s.title || s.controls.length || s.fields.length || s.tables.length || s.text ? s : null;
}

/** One compact block for the model: everything a person could read off the screen now. */
export function liveScreenPromptBlock(s: LiveScreen | null): string {
  if (!s) return "";
  const lines = [`## Live screen (what the user sees now; read it, never guess)`, `- Route: ${s.path}${s.title ? ` · "${s.title}"` : ""}`];
  if (s.breadcrumbs.length) lines.push(`- Breadcrumbs: ${s.breadcrumbs.join(" › ")}`);
  if (s.headings.length) lines.push(`- Headings: ${s.headings.join(" | ")}`);
  if (s.layers.length) lines.push(`- Open on top: ${s.layers.join(" › ")} (act inside it first)`);
  if (s.tabs.length) lines.push(`- Tabs: ${s.tabs.map((t) => (t.selected ? `[${t.label}]` : t.label)).join(" · ")} ([x] = open)`);
  if (s.controls.length) {
    lines.push(`- Buttons and links: ${s.controls.filter((c) => c.kind !== "tab").map((c) => `${c.label}${c.disabled ? " (disabled)" : ""}${c.open ? " (open)" : ""}`).join(" · ")}`);
  }
  if (s.fields.length) {
    lines.push(`- Fields: ${s.fields.map((f) => `${f.label}${f.required ? "*" : ""}=${f.value ? `"${f.value}"` : "(empty)"}${f.disabled ? " (disabled)" : ""}${f.options?.length ? ` [${f.options.join("/")}]` : ""}`).join("; ")}`);
  }
  s.tables.forEach((t, i) => {
    lines.push(`- Table ${i + 1} (${t.total} row${t.total === 1 ? "" : "s"} shown${t.rows.length < t.total ? `, first ${t.rows.length} here` : ""}): ${t.columns.join(" | ")}`);
    for (const row of t.rows) lines.push(`  · ${row.join(" | ")}`);
  });
  if (s.text) lines.push(`- Other text on screen: ${s.text}`);
  lines.push("A button, tab or field that is not listed here is not on this screen: say so; never claim to press it.");
  return lines.join("\n");
}
