/**
 * What she does when the user has said nothing for a while in a conversation. The light check-in
 * ("Anything else I can help with?") is for when a task is finished. It used to fire 10 s after
 * she asked "Which employee should we use?" on Create Payroll, before the user had answered.
 * Pure, so each case is tested.
 */

/** She asked the user something and is waiting for the answer. */
export function awaitsAnswer(lastAssistant: string): boolean {
  const t = String(lastAssistant || "").replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/\?["')\]]*$/.test(t)) return true;
  // A question in the reply's last sentence, even without a question mark (speech-to-text replies).
  const last = t.split(/(?<=[.!?])\s+/).pop() || t;
  return /\b(?:which|what|who|whom|when|where|how many|how much|shall i|should i|do you want|would you like|can you (?:tell|give|confirm)|please (?:tell|say|give|confirm|choose|pick|select))\b/i.test(last);
}

/** Silent extra rounds of listening while a question or a form is still open (10 s each). */
export const PATIENT_ROUNDS = 2;

export type IdleDecision = "keep_listening" | "ask" | "standby";

export function idleCheckIn(input: {
  lastAssistant: string;
  /** A form is open on screen (being filled in, not saved yet). */
  formOpen: boolean;
  /** The check-in was already said in this conversation. */
  prompted: boolean;
  /** Quiet rounds already waited through silently. */
  quietRounds: number;
}): IdleDecision {
  const busy = awaitsAnswer(input.lastAssistant) || input.formOpen;
  if (busy) return input.quietRounds < PATIENT_ROUNDS ? "keep_listening" : "standby";
  return input.prompted ? "standby" : "ask";
}
