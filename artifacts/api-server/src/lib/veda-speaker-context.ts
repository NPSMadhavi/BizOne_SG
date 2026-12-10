/**
 * Who is speaking, as structured context for Veda.
 *
 * The voice check (/api/ai-assistant/verify) stores its outcome in the server session; the
 * next chat turn sends back the check id it got, and only a fresh, matching check becomes
 * `live_context.speaker`. The browser never supplies the identity itself.
 *
 * Speaker recognition is probabilistic: it adds context and can BLOCK voice commands, but it
 * never grants anything. Permissions always come from the signed-in session.
 *
 * No imports on purpose (unit-tested with `node --test`).
 */

export type SpeakerCheckOutcome =
  | "recognized"      // matched an enrolled voice
  | "uncertain"       // close, or two enrolled voices too alike: ask who is speaking
  | "unknown"         // no enrolled voice matched
  | "replay"          // an enrolment file was sent back byte-for-byte
  | "unavailable";    // engine down: nothing is known

export type SpeakerCheck = {
  checkId: string;
  at: number;
  outcome: SpeakerCheckOutcome;
  speakerId: string | null;
  speakerUserId: number | null;
  /** Voice Match decision for this clip (absent on checks made before Voice Match). */
  allow?: boolean;
};

export type VedaSpeakerContext = {
  speaker_id: string | null;
  user_id: string | null;
  status: "recognized" | "recognized_other_user" | "uncertain" | "unknown" | "unavailable";
  /** True only when the voice matched the person signed in on this session. */
  is_signed_in_user: boolean;
};

/** A check older than this does not describe the current turn. */
export const SPEAKER_CHECK_TTL_MS = 30_000;

export function newSpeakerCheckId(): string {
  return `spk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Engine status -> check outcome. Anything not a clean match is not an identity. */
export function outcomeFromEngine(status: string | null | undefined, matched: boolean): SpeakerCheckOutcome {
  if (matched && status === "matched") return "recognized";
  if (status === "uncertain" || status === "ambiguous") return "uncertain";
  if (status === "replay_detected") return "replay";
  if (!status) return "unavailable";
  return "unknown";
}

export function speakerContextForTurn(
  check: SpeakerCheck | null | undefined,
  requestedCheckId: unknown,
  signedInUserId: number,
  now: number = Date.now(),
): VedaSpeakerContext | null {
  if (!check || typeof requestedCheckId !== "string" || !requestedCheckId) return null;
  if (check.checkId !== requestedCheckId) return null;
  if (!(now - check.at >= 0 && now - check.at <= SPEAKER_CHECK_TTL_MS)) return null;

  if (check.outcome === "recognized" && check.speakerId && check.speakerUserId != null) {
    const self = Number(check.speakerUserId) === Number(signedInUserId);
    return {
      speaker_id: check.speakerId,
      user_id: String(check.speakerUserId),
      status: self ? "recognized" : "recognized_other_user",
      is_signed_in_user: self,
    };
  }
  const status = check.outcome === "uncertain" ? "uncertain" : check.outcome === "unavailable" ? "unavailable" : "unknown";
  return { speaker_id: null, user_id: null, status, is_signed_in_user: false };
}

/**
 * System-prompt lines for the speaker context. Names are never included: the model gets
 * whether the voice is the signed-in user, someone else, or unknown, and how to behave.
 */
export function speakerPromptBlock(ctx: VedaSpeakerContext | null): string {
  if (!ctx) return "";
  const rules = "Voice recognition is probabilistic: it never authorises anything. Permissions come only from the signed-in account, and irreversible actions still need the user's explicit confirmation.";
  switch (ctx.status) {
    case "recognized":
      return `SPEAKER: The voice matches the signed-in user. ${rules}`;
    case "recognized_other_user":
      return `SPEAKER: The voice matches a different enrolled person, not the signed-in user. Do not assume the speaker is the account owner and do not reveal the signed-in user's personal information; before any change, ask the signed-in user to confirm on screen. ${rules}`;
    case "uncertain":
      return `SPEAKER: It is uncertain who is speaking. If the request is personal or changes data, first ask briefly who is speaking or ask the signed-in user to confirm on screen. ${rules}`;
    case "unknown":
      return `SPEAKER: The voice does not match any enrolled voice. Do not assume the speaker is the account owner; answer general questions normally, but for personal data or changes ask the signed-in user to confirm on screen. ${rules}`;
    default:
      return "";
  }
}

/**
 * A spoken turn from a user with Voice Match on (a saved voice): it runs only with a voice check
 * named by the request that is this session's, fresh, and passed (verified). No check at all (no
 * audio could be captured) never runs, in standard or strict: otherwise another person's voice
 * would get through whenever the check was skipped.
 * Typed turns and users without an enrolled voice are never checked. Defence in depth: the
 * browser already drops a voice that did not match.
 */
export function voiceTurnAllowed(
  input: {
    inputMode: unknown;
    enrolled: boolean;
    strictness?: "standard" | "strict";
    check: SpeakerCheck | null | undefined;
    requestedCheckId: unknown;
  },
  now: number = Date.now(),
): boolean {
  if (input.inputMode !== "voice" || !input.enrolled) return true;
  const named = typeof input.requestedCheckId === "string" && input.requestedCheckId !== "";
  if (!named) return false;
  const c = input.check;
  if (!c || c.checkId !== input.requestedCheckId) return false;
  if (!(now - c.at >= 0 && now - c.at <= SPEAKER_CHECK_TTL_MS)) return false;
  return c.allow === true;
}
