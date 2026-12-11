/**
 * The user leaves a choice to the assistant ("upto u", "you choose", "fill it yourself"). Two places
 * this went wrong in the stress test:
 * - "Which module do you want to import into?" → "upto u" → the same question again, three times.
 *   Now the assistant picks Employees (it has a built-in sample) and opens its import.
 * - A form with fields left blank → "upto u" / "fill everything yourself" → it asked field by field.
 *   Now it makes up test values for every required and conditional field in one pass.
 * Both are a bracketed note added to the user's words for the agent; the user's words are unchanged.
 */

const norm = (s: string) => String(s ?? "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();

/** A reply that hands the choice over. Whole-reply match: "anything" alone, not "anything else?". */
const DELEGATE = new RegExp(
  "^(?:ok(?:ay)?[,.!\\s]+|well[,.!\\s]+|hmm+[,.!\\s]+)?(?:" + [
    "(?:it'?s\\s+|its\\s+)?(?:up\\s*to|upto)\\s+(?:u|you|yu)(?:rself)?",
    "(?:you|u)\\s+(?:choose|pick|decide|select|can\\s+(?:choose|pick|decide))(?:\\s+(?:one|it|any|anything))?",
    "your\\s+(?:choice|call|wish)",
    "any(?:thing|one|\\s+one|\\s+module|\\s+of\\s+them)?",
    "whatever(?:\\s+you\\s+(?:like|want|think))?",
    "random(?:ly)?(?:\\s+(?:one|module|data|values?))?",
    "(?:it\\s+)?doesn'?t\\s+matter",
    "no\\s+preference",
    "surprise\\s+me",
    "(?:just\\s+)?pick\\s+(?:one|any|something)",
    "(?:just\\s+)?(?:fill|do)\\s+(?:it|them|everything|all(?:\\s+of\\s+it|\\s+the\\s+fields)?|the\\s+rest)\\s+(?:yourself|by\\s+yourself|on\\s+your\\s+own)",
  ].join("|") + ")(?:\\s+(?:please|pls|bro|yaar))?[.!]*$",
  "i",
);

/** Words that ask for made-up values outright ("with test data", "make them up"). */
const MAKE_UP_VALUES = /\b(?:(?:dummy|test|sample|fake|example|random|demo)\s+(?:data|values?|details|info(?:rmation)?|entries)|make\s+(?:it|them|something|the\s+rest)\s+up|fill\s+(?:it|them|everything|all(?:\s+(?:of\s+it|the\s+fields|fields))?|the\s+rest)\s+(?:yourself|by\s+yourself|on\s+your\s+own|with\s+(?:anything|whatever|any\s+values?)))\b/i;

/** The user gave the choice back to the assistant. */
export function isDelegation(text: string): boolean {
  return DELEGATE.test(norm(text));
}

/** The assistant's last message asked which module (page, list) to import into. */
export function asksImportModule(lastAssistant: string): boolean {
  const t = norm(lastAssistant);
  return /\b(?:which|what)\s+(?:module|page|list|section|screen|data|kind\s+of\s+data)\b[^?]*\bimport/i.test(t)
    || /\bimport\b[^?]*\b(?:which|what)\s+(?:module|page|list|section|screen)\b/i.test(t)
    || /\bimport\b[^?]*\binto\s+(?:which|what)\b/i.test(t)
    || /\b(?:which|what)\b[^?.]*\bimport\s+(?:it\s+|them\s+|the\s+data\s+)?into\s*\?/i.test(t)
    || /\bwhere\s+(?:do|would|should)\s+you\s+(?:like|want)\s+to\s+import\b/i.test(t);
}

/** The pages with an Import button, with what users call them. Employees has a built-in sample. */
export const IMPORT_MODULES = [
  { label: "Employees", path: "/employees", sample: true, words: /\b(?:employees?|staff|hr|payroll|workers?)\b/i },
  { label: "Item Master", path: "/stock", sample: false, words: /\b(?:items?|stock|products?|item\s+master|inventory|catalog(?:ue)?)\b/i },
  { label: "Multi Price Level", path: "/multi-price-level", sample: false, words: /\bprice\s*levels?\b|\bmulti\s*price\b/i },
  { label: "Bank Reconciliation", path: "/accounting/bank-reconciliation", sample: false, words: /\bbank(?:\s+(?:statement|recon(?:ciliation)?))?\b/i },
] as const;

export type ImportChoice = { label: string; path: string; sample: boolean; delegated: boolean };

/**
 * The module the user's reply picks after "which module do you want to import into?": a named one,
 * or Employees when they left it to the assistant. null when the reply names none of them.
 */
export function importModuleChoice(userText: string): ImportChoice | null {
  const t = norm(userText);
  if (isDelegation(t) || /^(?:any|some)\s+(?:test|dummy|sample|random)\s+data$/i.test(t)) {
    return { label: "Employees", path: "/employees", sample: true, delegated: true };
  }
  // "Item Master" names items, not employees; check the more specific names first.
  const order = [IMPORT_MODULES[2], IMPORT_MODULES[3], IMPORT_MODULES[1], IMPORT_MODULES[0]];
  const hit = order.find((m) => m.words.test(t));
  if (!hit) return null;
  const wantsSample = hit.sample && /\b(?:sample|test|dummy|demo|random|fake)\b/i.test(t);
  return { label: hit.label, path: hit.path, sample: wantsSample, delegated: false };
}

/** The note for the agent once the module is known (or known to be none of the importable ones). */
export function importChoiceMessage(userText: string, choice: ImportChoice | null): string {
  if (!choice) {
    const names = IMPORT_MODULES.map((m) => m.label).join(", ");
    return `${userText}\n\n(This answers your question about where to import. The pages with an Import button are ${names}. If the user's words name one of them, open that page and run pageAction import now. If they name a page without Import, say in one sentence that it has no import and name these pages. Do not ask the same question again.)`;
  }
  const who = choice.delegated ? `The user left the choice to you: use ${choice.label}.` : `The user chose ${choice.label}.`;
  const how = choice.sample
    ? `run pageAction with action "import" and source "sample" (the built-in sample loads, no file window), then say how many rows are ready and ask once whether to import them (unless save access is on)`
    : `run pageAction with action "import" (the file window opens; the user picks the file)`;
  return `${userText}\n\n(${who} Navigate to ${choice.path} if you are not on it, then ${how}. Do not ask which module again.)`;
}

const ASKS_FOR_VALUES = /\b(?:what|which|provide|enter|give|tell\s+me|need|share|missing|still\s+(?:empty|blank|required))\b[^?]*\b(?:name|e-?mail|phone|mobile|values?|details|salary|gender|date|birth|nationality|department|designation|address|fields?|amount|rate|charge)s?\b/i;

/**
 * The user left the form's values to the assistant: on an open form (or right after it asked for
 * values) "upto u" means "make them up"; "with test data" / "fill it yourself" always does.
 */
export function wantsMadeUpValues(userText: string, opts: { formOpen: boolean; lastAssistant: string }): boolean {
  const t = norm(userText);
  if (MAKE_UP_VALUES.test(t)) return true;
  return isDelegation(t) && (opts.formOpen || ASKS_FOR_VALUES.test(norm(opts.lastAssistant)));
}

export function fillAllMessage(userText: string): string {
  return `${userText}\n\n(The user left the values to you: make up realistic test values. If no create form is open, open the right New form first. Call getScreenState, then fill EVERY required field and every field that a choice made required (for example Gender, Date of Birth, Nationality / PR / FIN, Department, Designation, Salary, Per-Hour Charge) in ONE fillCurrentForm call: a plausible Singapore name, an @example.com email, an 8-digit phone starting 8 or 9, dates as YYYY-MM-DD, amounts as plain numbers, and for each dropdown one of the options the screen lists. Then call getScreenState again: if more required fields appeared or any are still empty, fill them in one more call. Do not ask the user for any value. Then follow the save rule: ask once "Shall I save this <record>?" unless save access is on.)`;
}

/**
 * The note for a reply that hands the choice over, or "" when the reply does not (the user's
 * words then go to the agent as they are).
 */
export function delegatedTurnMessage(input: { userText: string; formOpen: boolean; lastAssistant: string }): string {
  const userText = String(input.userText ?? "");
  // "no", "cancel", "never mind": an answer of its own, not a module or a value choice.
  if (!norm(userText) || /^(?:no|nope|nah|cancel|stop|never\s*mind|forget\s+it|leave\s+it|not\s+now|later)\b/i.test(norm(userText))) return "";
  if (asksImportModule(input.lastAssistant)) {
    const choice = importModuleChoice(userText);
    // A long reply that names no module is a different request: leave it alone.
    if (choice || norm(userText).split(" ").length <= 4) return importChoiceMessage(userText, choice);
  }
  if (wantsMadeUpValues(userText, { formOpen: input.formOpen, lastAssistant: input.lastAssistant })) return fillAllMessage(userText);
  return "";
}
