/**
 * "Have I filled all the necessary details?", "is anything missing on the form?", "are all
 * required fields done?": only the live form can answer that. The answer must come from
 * getScreenState (the fields' values and errors now), never from memory of what was said.
 */

const FORM_WORDS = /\b(?:fields?|details?|form|everything|info(?:rmation)?|entries|values?)\b/i;
const COMPLETE_WORDS = /\b(?:filled|fill(?:ed)?\s+in|complete(?:d)?|done|all\s+set|missing|left|empty|blank|required|necessary|mandatory|enough|ready\s+to\s+save|anything\s+else\s+(?:to|i\s+need))\b/i;
const ASKING = /\?\s*$|^(?:are|is|have|has|did|do|does|can|could|should|was|were|am|what|which|anything|any)\b|\b(?:are\s+you\s+sure|check|tell\s+me|let\s+me\s+know|confirm)\b/i;

export function asksFormCompleteness(text: string): boolean {
  const t = String(text || "").replace(/[’`]/g, "'").trim();
  if (!t || t.length > 300) return false;
  return ASKING.test(t) && FORM_WORDS.test(t) && COMPLETE_WORDS.test(t);
}

/** Did this turn read the live screen? */
export function readLiveScreen(steps: Array<{ tool: string }>): boolean {
  return steps.some((s) => s.tool === "getScreenState");
}

/** Sent back to the model when it answered a form-completeness question without looking. */
export function checkFormFirstMessage(userText: string): string {
  return `${userText}\n\n(Call getScreenState now and answer from the live form: name every required field that is still empty and every error the form shows. Do not answer from memory. Say plainly whether the form is still open and unsaved.)`;
}
