/**
 * gpt-oss sometimes sends its own planning as the reply: "We need to ask confirmation. Use "Are you
 * sure you want to restore …?" "Are you sure …?"". The user should hear only the question.
 *
 * Only a reply that opens with such a note to itself is touched; an ordinary reply that happens to
 * say "We need the GST number first" is left as it is.
 */

// A sentence the model wrote to itself: about the user, the rules, or what to answer.
const SELF_NOTE = /^(?:the user\b|user (?:wants|asks|asked|said|says)\b|let'?s (?:respond|answer|reply|ask|call|check|confirm|say)\b|(?:we|i) (?:need|should|must|have) to (?:ask|respond|reply|answer|confirm|call|use|check|output|produce|tell|say|follow)\b|(?:we|i) (?:should|must|can|will) (?:respond|reply|answer|say|ask for|output)\b|according to (?:the )?(?:rules?|instructions?|policy|guidelines?)\b|(?:per|following) (?:the )?(?:rules?|instructions?|policy)\b|(?:now|next|so),? (?:we|i) (?:need|should|must|will)\b)/i;
// "Use "…"" / "Say: …" / "Reply with "…"": keep what follows, without the quotes.
const SAY_THIS = /^(?:so,? )?(?:use|say|reply|respond|answer|output|ask)(?: with| the user)?\s*[:,]?\s*["“']/i;

function unquote(s: string): string {
  return s.replace(/^["“'\s]+/, "").replace(/["”'\s]+$/, "").trim();
}

/** Whole JSON objects in a text, in order, and the text without them. Braces in ordinary words stay. */
export function splitJsonObjects(text: string): { objects: Record<string, any>[]; rest: string } {
  const raw = String(text ?? "");
  const objects: Record<string, any>[] = [];
  let rest = "";
  for (let i = 0; i < raw.length; i++) {
    let end = -1;
    if (raw[i] === "{") {
      let depth = 0;
      let quoted = false;
      for (let j = i; j < raw.length; j++) {
        const c = raw[j];
        if (quoted) { if (c === "\\") j++; else if (c === '"') quoted = false; }
        else if (c === '"') quoted = true;
        else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) { end = j; break; }
      }
    }
    if (end > i) {
      try {
        objects.push(JSON.parse(raw.slice(i, end + 1)));
        i = end;
        continue;
      } catch { /* not JSON: ordinary text */ }
    }
    rest += raw[i];
  }
  return { objects, rest };
}

export function stripModelPlanning(text: string): string {
  const raw = String(text ?? "").trim();
  if (!raw) return raw;
  const sentences = raw.split(/(?<=[.!?])\s+(?=["“']?[A-Z])/);
  if (!SELF_NOTE.test(unquote(sentences[0])) && !SAY_THIS.test(sentences[0])) return raw;
  const kept: string[] = [];
  let dropping = true;
  for (const s of sentences) {
    const bare = unquote(s);
    if (dropping && SELF_NOTE.test(bare)) continue;
    dropping = false;
    const said = SAY_THIS.test(s) ? unquote(s.replace(SAY_THIS, "")) : bare;
    if (!said || SELF_NOTE.test(said)) continue;
    // The same question written twice ("…MB? "…MB?") is said once.
    if (kept.some((k) => k.toLowerCase() === said.toLowerCase())) continue;
    kept.push(said);
  }
  return kept.join(" ").trim() || raw;
}
