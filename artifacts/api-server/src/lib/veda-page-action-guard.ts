/**
 * The page's own Export / Import / Print (tool pageAction) runs only for what the user asked now.
 * - A message about e-mailing the file ("send it to premsai688@gmail.com", "import to that e-mail")
 *   is not a request to export again: no tool e-mails an exported file.
 * - The same action on the same page a moment ago is not repeated unless the user says again.
 */

const RECENT_MS = 3 * 60_000;
const recent = new Map<string, { key: string; at: number }>(); // owner -> last page action

const EMAIL_RE = /[a-z0-9._%+-]+\s*(?:@|\bat\b)\s*[a-z0-9-]+\s*(?:\.|\bdot\b)\s*[a-z]{2,}/i;
const MAIL_WORD_RE = /\b(?:e-?\s?mail|gmail|mail (?:it|this|that|the file)|send (?:it|this|that|the file) to)\b/i;
const AGAIN_RE = /\b(?:again|another|once more|re-?export|re-?download|re-?print|one more time)\b/i;

export type PageActionCheck = { ok: true } | { ok: false; error: string; note: string };

export function checkPageAction(
  owner: string,
  action: string,
  format: string | undefined,
  path: string,
  userText: string,
  now = Date.now(),
): PageActionCheck {
  const text = String(userText || "");
  if (action !== "print" && (EMAIL_RE.test(text) || MAIL_WORD_RE.test(text))) {
    return {
      ok: false,
      error: "Not run: the user is asking about e-mail, not to export or import again.",
      note: "No tool e-mails an exported file. Say in one sentence that the file already downloaded can be attached to an e-mail from their mail app (repeat the address they gave, as written). Do not export again unless they ask.",
    };
  }
  const key = `${action}|${format || ""}|${path.split("?")[0]}`;
  const last = recent.get(owner);
  if (last && last.key === key && now - last.at < RECENT_MS && !AGAIN_RE.test(text)) {
    return {
      ok: false,
      error: `Not run: ${action}${format ? ` (${format})` : ""} was already done on this page a moment ago.`,
      note: "Tell the user it was already done; do it again only if they say so.",
    };
  }
  return { ok: true };
}

/** Called when a page action has been sent to the browser. */
export function notePageAction(owner: string, action: string, format: string | undefined, path: string, now = Date.now()): void {
  recent.set(owner, { key: `${action}|${format || ""}|${path.split("?")[0]}`, at: now });
}
