export type VoiceAccessMode = "standard" | "personal" | "restricted";

export type VoiceDecisionInput = {
  mode: VoiceAccessMode;
  serviceUp: boolean;
  verified: boolean;
  replay: boolean;
  speakerUserId?: number | null;
  currentUserId: number;
};

export type VoiceDecision = {
  allow: boolean;
  code: string;
  error: string;
};

/** Voice check never replaces login. It only gates spoken commands. */
export function decideVoiceAccess(input: VoiceDecisionInput): VoiceDecision {
  if (input.mode === "standard") {
    return { allow: true, code: "STANDARD", error: "" };
  }
  if (!input.serviceUp) {
    return {
      allow: false,
      code: "SPEAKER_SERVICE_UNAVAILABLE",
      error: "Speaker verification is unavailable. Voice commands are blocked.",
    };
  }
  if (input.replay) {
    return {
      allow: false,
      code: "REPLAY_REJECTED",
      error: "Recorded replay was rejected.",
    };
  }
  if (!input.verified) {
    return {
      allow: false,
      code: "UNAUTHORIZED_SPEAKER",
      error: "Unauthorized speaker. The command was not run.",
    };
  }
  if (input.mode === "personal" && input.speakerUserId !== input.currentUserId) {
    return {
      allow: false,
      code: "UNAUTHORIZED_SPEAKER",
      error: "Only your enrolled voice can run voice commands.",
    };
  }
  return { allow: true, code: "SPEAKER_VERIFIED", error: "" };
}

// ── Voice Match: once a user has enrolled their voice, only their voice runs voice commands ──

export type VoiceMatchStrictness = "standard" | "strict";

export type VoiceMatchInput = {
  /** The signed-in user has a learnt voiceprint. */
  enrolled: boolean;
  strictness: VoiceMatchStrictness;
  serviceUp: boolean;
  /** The engine's own decision against this user's voiceprint (its accept threshold). */
  matched: boolean;
  similarity: number | null;
  replay: boolean;
  /** The clip was unusable (silent, too short, clipped). */
  audioError: boolean;
  /** Strict also needs at least this similarity (VOICE_MATCH_STRICT_MIN, default 0.65). */
  strictMin: number;
};

export const IGNORED_VOICE_MESSAGE = "Ignored voice (speaker did not match)";

/**
 * Not enrolled: any voice (voice keeps working until they enrol).
 * Standard: the engine's match decides; if the engine is down or the clip unusable, the command
 * still runs (no lock-out). Strict: a higher score is needed, and down / unusable means blocked.
 * Typed chat is never checked. A matched voice never grants anything beyond the user's login.
 */
export function decideVoiceMatch(input: VoiceMatchInput): VoiceDecision {
  if (!input.enrolled) return { allow: true, code: "NOT_ENROLLED", error: "" };
  if (input.replay) return { allow: false, code: "REPLAY_REJECTED", error: "Recorded replay was rejected." };
  const strict = input.strictness === "strict";
  if (!input.serviceUp) {
    return strict
      ? { allow: false, code: "SPEAKER_SERVICE_UNAVAILABLE", error: "Voice Match (strict) can't check your voice right now, so voice commands are paused." }
      : { allow: true, code: "UNVERIFIED_SERVICE_DOWN", error: "" };
  }
  if (input.audioError) {
    return strict
      ? { allow: false, code: "NO_CLIP", error: "Didn't catch enough of your voice to check it. Please say it again." }
      : { allow: true, code: "UNVERIFIED_SHORT_CLIP", error: "" };
  }
  if (!input.matched) return { allow: false, code: "UNAUTHORIZED_SPEAKER", error: IGNORED_VOICE_MESSAGE };
  if (strict && (input.similarity ?? 0) < input.strictMin) {
    return { allow: false, code: "UNAUTHORIZED_SPEAKER", error: IGNORED_VOICE_MESSAGE };
  }
  return { allow: true, code: "SPEAKER_VERIFIED", error: "" };
}

export function strictMinSimilarity(): number {
  const n = Number(process.env.VOICE_MATCH_STRICT_MIN);
  return Number.isFinite(n) && n > 0 && n < 1 ? n : 0.65;
}
