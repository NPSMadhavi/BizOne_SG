/**
 * The last word of a turn must match what the tools did.
 * - An empty model reply after tools is "Done." only when a tool worked; when every tool failed
 *   it says what stopped it (was: "Done." after a failed save or send).
 * - A reply claiming a change ("Saved!", "I've updated…") with no change tool that worked this
 *   turn is replaced. The engine path already did this; the fallback gateway loop did not.
 */
import { claimsChange } from "./veda-brain.js";
import { claimsDataChange } from "./veda-verify.js";
import { plainStepError } from "./veda-stop-reason.js";

export type TurnStep = { tool: string; ok: boolean; error?: string; /** What it did, past tense ("updated organization"). */ label?: string };

/** Text for a turn whose model reply came back empty. "" when no tool ran (nothing to say). */
export function emptyReplyText(steps: TurnStep[], done = "Done."): string {
  if (!steps.length) return "";
  // The last step decides: a screen read that worked does not make a failed save "Done."
  const last = steps[steps.length - 1];
  if (last.ok) {
    // Say what was done, not only "Done.": the user then sees a wrong step (a page they did not ask for).
    const did = [...new Set(steps.filter((s) => s.ok && s.label).map((s) => s.label!))];
    return did.length ? `${done.replace(/[.!]\s*$/, "")}: ${did.join("; ")}.` : done;
  }
  const failed = String(last.error || "").trim() ? last : steps.find((s) => String(s.error || "").trim());
  const err = failed ? plainStepError(failed.tool, failed.error) : "";
  return err ? `That didn't work: ${err.replace(/\s+/g, " ").slice(0, 200)}` : "That didn't work, so nothing was changed.";
}

/**
 * A change claim with no change behind it is not said. `screen`: a tool that acts on the app
 * worked (fill, click, open); `stored`: a tool that saves data worked. Same rule as the engine path.
 */
export function honestReply(text: string, changed: { screen: boolean; stored: boolean }, notChanged: string): string {
  if (!text || !notChanged) return text;
  if (!changed.screen && claimsChange(text)) return notChanged;
  if (!changed.stored && claimsDataChange(text)) return notChanged;
  return text;
}

/** One sentence: ends at . ! or ? (also "printing.The", where the space went missing). */
const SENTENCE_END = /(?<=[.!?])\s*(?=[A-Z"'(])/;
const sameWords = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * A reply never says the same sentence twice ("The invoice is now printing.The invoice is now
 * printing."). Within each line a repeated sentence is dropped and a missing space after a full stop
 * is put back; a line that repeats the line before it (a whole sentence of 4+ words) is dropped.
 * Lists and tables keep their lines: only a line ending like a sentence counts.
 */
export function dedupeReplySentences(text: string): string {
  const raw = String(text ?? "");
  if (!raw.trim()) return raw;
  const out: string[] = [];
  let prevLine = "";
  for (const line of raw.split("\n")) {
    const lead = line.match(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?/)?.[0] ?? "";
    const body = line.slice(lead.length);
    const parts = body.split(SENTENCE_END).filter((p) => p.trim());
    let cleaned = line;
    if (parts.length > 1) {
      const seen = new Set<string>();
      const kept: string[] = [];
      for (const p of parts) {
        const key = sameWords(p);
        if (key.length >= 3 && seen.has(key)) continue;
        seen.add(key);
        kept.push(p.trim());
      }
      cleaned = lead + kept.join(" ");
    }
    const key = sameWords(cleaned);
    if (key && key === prevLine && /[.!?]$/.test(key) && key.split(" ").length >= 4) continue;
    out.push(cleaned);
    prevLine = key;
  }
  return out.join("\n");
}

/** The final reply of the fallback loop, unless it only repeats what was already said this turn. */
export function replyNotYetSaid(reply: string, alreadySaid: string[]): string {
  const said = new Set(alreadySaid.map(sameWords).filter(Boolean));
  const text = dedupeReplySentences(reply);
  if (said.has(sameWords(text))) return "";
  const parts = text.split(SENTENCE_END).filter((p) => p.trim());
  const saidSentences = new Set(alreadySaid.flatMap((s) => dedupeReplySentences(s).split(SENTENCE_END)).map(sameWords));
  const fresh = parts.filter((p) => !saidSentences.has(sameWords(p)) || sameWords(p).length < 3);
  if (!text.includes("\n") && fresh.length && fresh.length < parts.length) return fresh.map((p) => p.trim()).join(" ");
  return fresh.length ? text : "";
}

/** "Open the Create Payroll form to add…", "Go to Payroll", "Click Employees": telling the user to do it. */
const INSTRUCTS_USER = /^\s*(?:please\s+|you can\s+|you(?:'ll| will) need to\s+)?(?:open|go to|navigate to|head (?:over )?to|click(?: on)?|tap(?: on)?|select|choose|use)\b/i;
/** A question or offer about test data / which module, left over from an earlier request. */
const STALE_TOPIC = /\b(?:test|dummy|sample) (?:data|entries|records|values)\b|\bpopulat\w*\b|\bwhich module\b|\bfile picker\b|\bselect the (?:statement )?file\b|\bwhen it'?s loaded\b/i;

/**
 * The reply to a plain "open <page>" says what was done ("Opening Payroll Processing.").
 * - The page opened but the model told the user to open something, or went back to an earlier
 *   topic (test data, which module): "Opening <page>." instead.
 * - Nothing opened but the reply is about that earlier topic: say the page was not opened.
 * Any other reply (the page was not found, the discard question on an unsaved form) is kept.
 */
export function navigationReply(text: string, nav: { target: string; openedLabel: string | null }): string {
  if (!nav.target) return text;
  const reply = String(text ?? "").trim();
  if (nav.openedLabel) {
    // The page opened: the reply is about that page, or it is "Opening <page>." Never an earlier
    // topic ("the Export button only opens the download dialog…" to "open dashboard").
    if (!reply || INSTRUCTS_USER.test(reply) || STALE_TOPIC.test(reply) || OTHER_ACTION.test(reply) || !namesPage(reply, nav)) return `Opening ${nav.openedLabel}.`;
    return text;
  }
  if (reply && (STALE_TOPIC.test(reply) || OTHER_ACTION.test(reply))) return pageNotFoundReply(nav.target);
  return text;
}

/** An "open <page>" turn that opened nothing and has nothing else to say. */
export function pageNotFoundReply(target: string): string {
  return `I couldn't find a page called "${target}". Which page did you mean?`;
}

/** Work that is not opening a page: a reply about it on an "open <page>" turn is left over from earlier. */
const OTHER_ACTION = /\b(?:export\w*|download\w*|import\w*|print\w*|e-?mail\w*|upload\w*|spreadsheet|excel|csv|xlsx|pdf)\b/i;
const words = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2);
/** The reply names the page that opened or the one asked for ("You're now on the Dashboard"). */
function namesPage(reply: string, nav: { target: string; openedLabel: string | null }): boolean {
  const said = new Set(words(reply).map((w) => w.replace(/s$/, "")));
  return [...words(nav.openedLabel || ""), ...words(nav.target)].some((w) => said.has(w.replace(/s$/, "")));
}

/** Tools an "open <page>" turn may run: moving to the page and reading the screen. Nothing else. */
const NAVIGATION_TOOL = /^(?:navigateTo|navigatePath|goBack|closeDialog|getScreenState|openForm|openRecord|clickUiControl)$/;
export function blockedOnNavigationTurn(tool: string, readOnly: boolean): boolean {
  return !NAVIGATION_TOOL.test(tool) && !readOnly;
}
export const NAVIGATION_TURN_BLOCKED = "Not run: the user only asked to open a page. Open it with navigateTo and do nothing else in this turn; earlier requests do not carry over.";

/**
 * "why did you open …", "how come you opened that", "what did you just do": a question about her
 * last action, not a command. It is answered from the conversation; nothing is opened or changed.
 * (It used to get "Sorry, I didn't actually do that yet" (the honesty check saw "I opened…" with no
 * tool this turn) and a fresh navigateTo, whose step card was left spinning.)
 * "why don't you open payroll" is a suggestion to act, so it is not one of these.
 */
export function asksAboutLastAction(text: string): boolean {
  const t = String(text ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  if (!t || t.length > 160) return false;
  if (/^(?:but |so |and |hey |ok(?:ay)? )?(?:why (?:don'?t|do not|not|can'?t|won'?t)|how about)\b/.test(t)) return false;
  // A bare "why?" after a reply ("I couldn't fetch that right now") asks about that reply. It used to
  // run tools (opened a record) or get "Sorry, I didn't actually do that yet".
  if (/^(?:but |so |and |hey |ok(?:ay)? )?(?:why|how come|why is that|why so|what happen|what happened there)[?.! ]*$/.test(t)) return true;
  if (/^(?:but |so |and |hey |ok(?:ay)? )?(?:why|how come)\b.*\b(?:you|u|she)\b/.test(t)) return true;
  if (/^(?:but |so |and )?(?:why|how come) (?:is|are|was|were|did) (?:it|this|that|the|we)\b/.test(t)) return true;
  if (/^(?:why|how come) (?:this|that|the) (?:page|one|screen|module|form)\b/.test(t)) return true;
  return /\bwhat (?:did|have) you (?:just )?(?:do|done|open|opened)\b|\bwhat happened\b|\bwhy (?:this|that) (?:page|one)\b/.test(t);
}

/** The result a tool that acts gets on such a turn (the model then answers instead). */
export const ABOUT_LAST_ACTION_BLOCKED = "Not run: the user asked about your last action. Answer the question from the conversation; do not open, fill or change anything in this turn.";

/** The note sent with a question about her last action. */
export function aboutLastActionMessage(userText: string): string {
  return `${userText}\n\n(The user is asking about what you did on your last turn. Answer in one or two sentences from the conversation: what they asked for, what you opened or did, and why. If it was not what they asked for, say so plainly and name the page that matches what they asked, then ask whether to open it. Do not call tools that act; do not open, fill or change anything in this turn.)`;
}

/** The reply when the model said nothing usable to such a question. */
export function lastActionFallback(previousRequest: string): string {
  const asked = String(previousRequest || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return asked
    ? `That was for your last request, "${asked.replace(/"/g, "'")}". If it isn't the page you wanted, tell me which one and I'll open it.`
    : "That was for your last request. If it isn't the page you wanted, tell me which one and I'll open it.";
}

/**
 * "I've clicked the Export button. The spreadsheet should start downloading" on the Customers page,
 * which had no Export button: the export step had failed, yet the reply said it worked. A reply that
 * says a file was exported / is downloading stands only when a pageAction this turn succeeded (the
 * browser saw the file start). Otherwise the reply becomes what really happened. null = reply is fine.
 */
const DOWNLOAD_CLAIM = /\b(?:clicked|pressed|tapped|hit)\b[^.!?\n]{0,40}\bexport\b|\bexport(?:ed|ing)\b[^.!?\n]{0,60}\b(?:excel|csv|pdf|spreadsheet|file|xlsx)\b|\bshould (?:now )?(?:start |be )?download|\b(?:is|are|has been|have been|was|were|now|started|starting)\s+download(?:ing|ed)\b|\bdownload bar\b|\bdownloaded\b/i;

export function falseDownloadClaim(reply: string, steps: Array<{ tool: string; ok: boolean; error?: string }>): string | null {
  const text = String(reply || "");
  // Only about an export (a backup downloaded through its own button is another matter).
  if (!DOWNLOAD_CLAIM.test(text) || !/\b(?:export\w*|excel|spreadsheet|csv|xlsx)\b/i.test(text)) return null;
  if (steps.some((s) => s.tool === "pageAction" && s.ok)) return null;
  const failed = steps.find((s) => s.tool === "pageAction" && !s.ok && s.error);
  if (!failed) return "Nothing was downloaded: I didn't press this page's Export. Say \"export\" again and I'll do it.";
  const why = String(failed.error || "");
  if (/\bno export button\b/i.test(why)) return "This page has no Export button, so nothing was downloaded.";
  // The browser's note, without the lines meant for the model ("Do not say…", "Tell the user…").
  const plain = why.split(/\s(?=Do not|Tell the user|Say |Ask )/)[0].replace(/^Pressed\s+/i, "I pressed ").trim();
  return `Nothing was downloaded. ${plain}`.trim();
}

/**
 * Each kind of action a reply can say it did, and the tools whose success makes that true. Tool
 * families by name prefix (void, delete, send, create, update, submit), not per page: a new tool of the
 * same kind is covered without a change here.
 */
const ACTION_CLAIMS: { kind: string; verbs: RegExp; tools: RegExp }[] = [
  { kind: "Nothing was voided", verbs: /\bvoided\b/i, tools: /^void/i },
  { kind: "Nothing was deleted", verbs: /\b(?:deleted|removed)\b/i, tools: /^(?:delete|remove)/i },
  { kind: "Nothing was sent", verbs: /\b(?:sent|e-?mailed|mailed)\b/i, tools: /^(?:send|email)/i },
  { kind: "Nothing was saved", verbs: /\b(?:saved|submitted|created|recorded|posted)\b/i, tools: /^(?:submit|create|update|record|post|save|fillAllPages)/i },
  { kind: "No field was filled in", verbs: /\b(?:filled(?: in)?|entered|updated)\b/i, tools: /^(?:fill|update|create|submit|record)/i },
  { kind: "No button was pressed", verbs: /\b(?:pressed|clicked|tapped)\b/i, tools: /^(?:click|pageAction|submit|open(?:Menu|Dialog)|cancelForm)/i },
  { kind: "Nothing was opened", verbs: /\b(?:opened|navigated|took you|switched)\b/i, tools: /^(?:navigate|open|goBack|click|create|pageAction|cancelForm)/i },
];
// A sentence that plans, asks, denies or describes stored data is no claim that something was just done.
const NOT_A_CLAIM = /\?|\b(?:not|never|no|unable|failed|cannot|will|shall|would|should|could|going to|let me|about to|once|if|when|after|before|already|need to|want)\b|n't\b|'ll\b/i;
// Who did it: "I …", "I've …", "has been …", "successfully …", or the verb opening the sentence ("Saved the employee.").
const DONE_NOW = (verbs: RegExp) => new RegExp(
  `(?:^\\s*(?:done[,.:!\\s-]*)?|\\b(?:I|I've|I have|I just|we|we've|has been|have been|successfully|now)\\b[^.!?]{0,40}?)${verbs.source}`,
  "i",
);

/**
 * A reply that says it voided, saved, sent, pressed or opened something when no tool of that kind
 * succeeded this turn. Each such sentence is replaced with what really happened (the step's error,
 * or that the step was not done); the rest of the reply is kept. null when every claim is backed.
 */
export function unverifiedActionClaim(reply: string, steps: TurnStep[]): string | null {
  const text = String(reply || "").replace(/[’`]/g, "'");
  if (!text.trim()) return null;
  let changed = false;
  const said = new Set<string>();
  const lines = text.split("\n").map((line) => line.split(SENTENCE_END).map((sentence) => {
    if (NOT_A_CLAIM.test(sentence)) return sentence;
    const claim = ACTION_CLAIMS.find((c) => DONE_NOW(c.verbs).test(sentence));
    if (!claim || steps.some((s) => s.ok && claim.tools.test(s.tool))) return sentence;
    changed = true;
    const failed = steps.find((s) => !s.ok && claim.tools.test(s.tool) && String(s.error || "").trim());
    const why = failed ? `: ${String(failed.error).replace(/\s+/g, " ").split(/\s(?=Do not|Tell the user|Say |Ask )/)[0].trim().slice(0, 160)}` : ", because that step was not done.";
    const honest = `${claim.kind}${why}`.replace(/([^.!?])$/, "$1.");
    if (said.has(honest)) return "";
    said.add(honest);
    return honest;
  }).filter((p) => p !== "").join(" "));
  return changed ? lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() : null;
}

/** The panel adds "[Actions run in this turn: …]" to earlier replies in the history; it is never part of a reply. */
export function stripActionsNote(text: string): string {
  return String(text ?? "").replace(/\s*\[Actions run in this turn:[^\]]*\]/g, "").trim();
}
