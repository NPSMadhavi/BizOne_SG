/**
 * The last word of a turn must match what the tools did.
 * - An empty model reply after tools is "Done." only when a tool worked; when every tool failed
 *   it says what stopped it (was: "Done." after a failed save or send).
 * - A reply claiming a change ("Saved!", "I've updated…") with no change tool that worked this
 *   turn is replaced. The engine path already did this; the fallback gateway loop did not.
 */
import { claimsChange } from "./veda-brain.js";
import { claimsDataChange } from "./veda-verify.js";

export type TurnStep = { tool: string; ok: boolean; error?: string };

/** Text for a turn whose model reply came back empty. "" when no tool ran (nothing to say). */
export function emptyReplyText(steps: TurnStep[], done = "Done."): string {
  if (!steps.length) return "";
  // The last step decides: a screen read that worked does not make a failed save "Done."
  const last = steps[steps.length - 1];
  if (last.ok) return done;
  const err = String(last.error || "").trim() || steps.map((s) => String(s.error || "").trim()).find(Boolean) || "";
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
