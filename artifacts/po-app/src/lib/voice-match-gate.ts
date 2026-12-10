/**
 * Voice Match in the browser: run a spoken command, or ignore it?
 * No app imports on purpose (unit-testable). The server makes the real decision
 * (POST /api/ai-assistant/verify, then again on the chat request); this only reads its answer.
 */

export type GateInput = {
  /** The signed-in user's voice is learnt (Voice Match on). */
  enrolled: boolean;
  strictness: "standard" | "strict";
  /** The server's answer: ok = HTTP 2xx (run it); null = no clip or no answer at all. */
  result: { ok: boolean; code?: string | null } | null;
  /** The request itself failed (network). */
  failed?: boolean;
};

export type GateDecision = { run: boolean; code: string | null };

export function decideVoiceGate(input: GateInput): GateDecision {
  // Not enrolled: any voice works, nothing is checked.
  if (!input.enrolled) return { run: true, code: null };
  // Only a verified voice runs, standard or strict: when the check can't run (no network, no audio
  // captured) the command is ignored, or another person's voice would get through.
  if (input.failed) return { run: false, code: "SPEAKER_SERVICE_UNAVAILABLE" };
  // No audio to check (the microphone buffer was empty).
  if (!input.result) return { run: false, code: "NO_CLIP" };
  return input.result.ok ? { run: true, code: null } : { run: false, code: input.result.code || "UNAUTHORIZED_SPEAKER" };
}

/** The quiet note shown in the panel when a voice was ignored. */
export function ignoredVoiceNotice(code: string | null): string {
  if (code === "SPEAKER_SERVICE_UNAVAILABLE") return "Voice Match can't check voices right now — voice commands are paused. Typing still works.";
  if (code === "VOICE_NOT_LEARNT") return "Your voice is still being set up — voice commands start once it's ready. Typing still works.";
  if (code === "VOICE_NEEDS_RECORDING") return "Your saved voice needs recording again (Settings › AI Assistant). Typing still works.";
  if (code === "NO_CLIP") return "Didn't catch enough of your voice to check it — please say it again.";
  if (code === "REPLAY_REJECTED") return "Ignored a recorded voice";
  return "Ignored voice (speaker did not match)";
}
