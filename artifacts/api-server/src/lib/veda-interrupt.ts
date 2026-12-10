/**
 * The user talked over Veda and the browser cancelled that turn. The next request says so
 * (body.previousInterrupted), and she answers the new message directly.
 */
export const INTERRUPTED_MARKER = "[Previous response interrupted by user]";

/** Context line for the turn after an interruption, or "" when there was none. */
export function interruptedContextLine(previousInterrupted: unknown): string {
  if (previousInterrupted !== true && previousInterrupted !== "true") return "";
  return `${INTERRUPTED_MARKER} The user cut off your last reply to say this. Answer this new message directly. Do not mention the interruption, apologise for it, or repeat what was cut off; anything not finished before is not done unless a tool result shows it.`;
}
