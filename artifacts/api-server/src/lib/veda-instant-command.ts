/**
 * Instant commands: "open invoices", "open INV13", "edit QT13", "go back" are done at once,
 * without waiting for the AI model (which takes seconds even for a plain "open this page").
 *
 * Strict on purpose. Only a whole message that is exactly one of these commands matches, and
 * only against a page the user can see in the menu or a document number that really exists.
 * Anything else ("show overdue invoices", "open the invoice for Acme", a misheard word, a longer
 * sentence) returns null and goes to the model as before, so noisy speech is never guessed at.
 */

export type InstantPage = { path: string; label: string };

export type InstantCommand =
  | { kind: "back" }
  | { kind: "page"; path: string; label: string }
  | { kind: "tab"; label: string }
  | { kind: "record"; docType: InstantDocType | null; prefix: string; digits: string; mode: "view" | "edit"; spoken: string };

/** Documents an instant command can open (they have record pages in the entity registry). */
export type InstantDocType = "inv" | "qt" | "so" | "po" | "do";

const DOC_WORDS: Record<string, InstantDocType> = {
  invoice: "inv", quotation: "qt", quote: "qt", "sales order": "so", "purchase order": "po",
  "delivery order": "do",
};

/** The message as a command: lower case, no punctuation, without "Veda," / "please" / "now". */
export function commandText(text: string, assistantNames: string[] = []): string {
  let t = String(text || "").toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?;:"]+/g, " ").replace(/\s+/g, " ").trim();
  const names = ["veda", ...assistantNames.map((n) => String(n || "").toLowerCase().trim()).filter(Boolean)];
  for (let i = 0; i < 3; i++) {
    const before = t;
    t = t.replace(/^(?:hey|hi|ok|okay)\s+/, "");
    for (const n of names) if (t.startsWith(`${n} `)) t = t.slice(n.length + 1);
    t = t.replace(/^(?:please|kindly|can you|could you|will you)\s+/, "");
    t = t.replace(/\s+(?:please|now|right now|for me)$/, "");
    if (t === before) break;
  }
  return t.trim();
}

function pageKey(label: string): string {
  return String(label || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

function samePageName(said: string, label: string): boolean {
  const a = pageKey(said);
  const b = pageKey(label);
  return Boolean(a && b) && (a === b || `${a}s` === b || a === `${b}s`);
}

const BACK = /^(?:go back|back|go to (?:the )?previous page|previous page)$/;
const RECORD = new RegExp(
  "^(open|show|view|edit|update|modify)(?: up)?(?: the)?"
  + `(?: (${Object.keys(DOC_WORDS).join("|")}|record|document))?`
  + "(?: (?:number|no))? ([a-z]{1,4})?[ -]?(\\d{1,8})$",
);
const PAGE = /^(?:open|go to|show(?: me)?|take me to|navigate to|switch to)(?: the)? (.+?)(?: (?:page|module|list|screen))?$/;
const TAB = /^(?:open|go to|show(?: me)?|switch to|click(?: on)?|select)(?: the)? (.+?)(?: (?:tab|section))?$/;

/**
 * The command in this message, or null when it is anything more than one plain command.
 * tabs: the tabs on screen now ("AI Assistant" on Settings). A tab on screen comes before a page of
 * the same name: it is what the user is looking at ("open AI assistant" there is that tab, never Veda).
 */
export function parseInstantCommand(text: string, pages: InstantPage[], assistantNames: string[] = [], tabs: string[] = []): InstantCommand | null {
  const t = commandText(text, assistantNames);
  if (!t || t.length > 60) return null;
  if (BACK.test(t)) return { kind: "back" };

  const rec = RECORD.exec(t);
  if (rec) {
    const [, verb, word, prefix = "", digits] = rec;
    const docType = word && DOC_WORDS[word] ? DOC_WORDS[word] : null;
    // "open 13" says nothing about which document: leave it to the model.
    if (!prefix && !docType) return null;
    const mode = /^(?:edit|update|modify)$/.test(verb) ? "edit" : "view";
    return { kind: "record", docType, prefix, digits, mode, spoken: prefix ? `${prefix.toUpperCase()}${digits}` : `${word} ${digits}` };
  }

  const tab = TAB.exec(t);
  if (tab) {
    const name = tab[1].trim();
    const hits = [...new Set(tabs.filter((label) => samePageName(name, label)))];
    if (hits.length === 1) return { kind: "tab", label: hits[0] };
  }

  const page = PAGE.exec(t);
  if (page) {
    const name = page[1].trim();
    const hits = new Map<string, InstantPage>();
    for (const p of pages) if (p?.path && samePageName(name, p.label)) hits.set(p.path, p);
    // Exactly one page by that name; two ("Reports" under Sales and under Stock) is the model's call.
    if (hits.size === 1) {
      const [only] = hits.values();
      return { kind: "page", path: only.path, label: only.label };
    }
  }
  return null;
}

/** What Veda says for an instant command (short: it is spoken). */
export function instantReply(cmd: InstantCommand, recordLabel?: string): string {
  if (cmd.kind === "back") return "Going back.";
  if (cmd.kind === "page" || cmd.kind === "tab") return `Opening ${cmd.label}.`;
  return cmd.mode === "edit" ? `Opening ${recordLabel || cmd.spoken} for editing.` : `Opening ${recordLabel || cmd.spoken}.`;
}
