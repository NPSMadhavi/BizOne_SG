type Row = { id: number; labels: string[] };
type Selection = { ok: boolean; note: string; ids?: number[]; detailId?: number };
type Selector = (mode: string, rows: string[]) => Selection;
let active: Selector | undefined;

const numbers = "one two three four five six seven eight nine ten".split(" ");
const ordinals = "first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");

export function employeeRowNumber(raw: string): string | undefined {
  const text = raw.toLowerCase().replace(/[.,?!]/g, "").trim().replace(/\s+/g, " ")
    .replace(/^(?:(?:can|could|would) you )?(?:please )?(?:select|choose|pick|open|click)(?: on)? (?:the )?(?:(?:text|check box|checkbox) )?(?:for )?/, "")
    .replace(/ please$/, "");
  const token = /^(?:employee|row) (?:number )?#?(\w+)$/.exec(text)?.[1]
    ?? /^(\w+) (?:employee|row)$/.exec(text)?.[1];
  if (!token) return;
  if (/^[1-9]\d*$/.test(token)) return token;
  const index = Math.max(numbers.indexOf(token), ordinals.indexOf(token));
  return index >= 0 ? String(index + 1) : undefined;
}

export function employeeSelectionCommand(text: string) {
  if (!/^(?:(?:can|could|would) you )?(?:please )?(?:select|choose|pick|open|click)\b/i.test(text.trim())) return;
  return employeeRowNumber(text);
}

export function selectSpokenRow(text: string) {
  const row = employeeSelectionCommand(text);
  if (!row || !active) return;
  return selectTableRows("rows", [row]);
}

export function selectionVerified(result: Selection): boolean {
  if (!result.ok) return false;
  if (result.detailId != null) {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][data-veda-detail-id]:not([aria-hidden="true"])'))
      .some(el => el.dataset.vedaDetailId === String(result.detailId) && el.dataset.state !== "closed");
  }
  const visible = Array.from(document.querySelectorAll<HTMLElement>("[data-veda-payroll-selection]"));
  return visible.length > 0 && visible.every(el =>
    (el.getAttribute("aria-checked") === "true") === result.ids?.includes(Number(el.dataset.vedaPayrollSelection)));
}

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
