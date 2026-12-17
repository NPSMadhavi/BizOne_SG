type Row = { id: number; labels: string[] };
type Selection = { ok: boolean; note: string; ids?: number[] };
type Selector = (mode: string, rows: string[]) => Selection;
let active: Selector | undefined;

// Only tables that explicitly expose their row selection may be changed.
// An arbitrary checkbox might instead be an enabled flag or a permission.
export function registerTableSelection(selector: Selector) {
  active = selector;
  return () => { if (active === selector) active = undefined; };
}

export function selectTableRows(mode: string, rows: string[]): Selection {
  if (document.querySelector('[role="dialog"]:not([aria-hidden="true"])'))
    return { ok: false, note: "Close the dialog before changing table selection." };
  return active?.(mode, rows) ?? { ok: false, note: "This table does not expose a safe row selection." };
}

export function resolveSelection(items: Row[], mode: string, rows: string[]): Selection {
  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const ids = new Set<number>();
  if (mode === "all") items.forEach(item => ids.add(item.id));
  else if (mode === "rows") {
    for (const raw of rows) {
      const key = normalize(raw);
      const index = /^#?(\d+)$/.exec(key);
      const matches = index ? [items[Number(index[1]) - 1]].filter(Boolean)
        : items.filter(item => key && item.labels.some(label => normalize(label) === key));
      if (matches.length !== 1) return { ok: false, note: "Row missing or ambiguous. Ask for an exact name or visible row number. Selection unchanged." };
      ids.add(matches[0].id);
    }
  } else if (mode !== "none") return { ok: false, note: "Unknown selection mode." };
  if (!ids.size && mode !== "none") return { ok: false, note: "No matching rows. Selection unchanged." };
  return { ok: true, ids: [...ids], note: "Selected " + ids.size + " row(s)." };
}
