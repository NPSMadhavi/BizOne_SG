import { getAssistantIdentity, voiceMatchOn } from "@/lib/assistant-identity";
import { recentWavBase64 } from "@/lib/voice-sample";
import { decideVoiceGate } from "@/lib/voice-match-gate";

/**
 * Server-side voice check of what was just said (POST /api/ai-assistant/verify).
 *
 * - Personal / restricted voice access: blocks spoken commands from the wrong speaker.
 * - Standard access: never blocks; when the company has learnt voices it tells Veda who is
 *   speaking, waiting at most CONTEXT_WAIT_MS so a slow or missing engine never stalls a turn.
 *
 * The server keeps the result in the session. The browser only remembers the check id and
 * hands it to the next chat request once, so typed messages later on carry no voice context.
 * Login and permissions always apply; a recognised voice never grants anything.
 */

const CONTEXT_WAIT_MS = 1200;
const CHECK_ID_TTL_MS = 25_000;

let inflight: Promise<boolean> | null = null;
let lastCheck: { id: string; at: number } | null = null;
/** Why the last spoken command was refused (server code), for an honest message to the user. */
let lastRejectCode: string | null = null;

export function lastSpeakerRejectCode(): string | null {
  return lastRejectCode;
}

async function runCheck(signal?: AbortSignal): Promise<{ ok: boolean; checkId: string | null } | null> {
  // What was just said, from the rolling microphone buffer. Recording a fresh clip here would
  // capture the silence after the user stopped talking, which never matches anyone.
  const wavBase64 = recentWavBase64(4);
  if (!wavBase64) return null;
  const res = await fetch("/api/ai-assistant/verify", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wavBase64 }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  const checkId = typeof data?.checkId === "string" ? data.checkId : null;
  if (checkId) lastCheck = { id: checkId, at: Date.now() };
  lastRejectCode = res.ok ? null : String(data?.code || (res.status === 403 ? "UNAUTHORIZED_SPEAKER" : "SPEAKER_SERVICE_UNAVAILABLE"));
  return { ok: res.ok, checkId };
}

/**
 * Voice Match: may this spoken command run? Users without a learnt voice: always (nothing is
 * checked, no waiting). Users with one: only their own voice, checked by the server against their
 * voiceprint (strict also blocks when it can't check). Typed chat never comes here.
 */
export function assertSpeakerForVoice(): Promise<boolean> {
  if (!voiceMatchOn()) {
    lastRejectCode = null;
    return Promise.resolve(true);
  }
  const strictness = getAssistantIdentity().voiceMatchStrictness === "strict" ? "strict" : "standard";
  if (inflight) return inflight;
  inflight = (async () => {
    let result: { ok: boolean; checkId: string | null } | null = null;
    let failed = false;
    try {
      result = await runCheck();
    } catch {
      failed = true;
    }
    const gate = decideVoiceGate({ enrolled: true, strictness, result: result && { ok: result.ok, code: lastRejectCode }, failed });
    lastRejectCode = gate.run ? null : gate.code;
    return gate.run;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * Standard access: identify the speaker for Veda's context only. Resolves within
 * CONTEXT_WAIT_MS whatever happens; skipped when nobody in the company has a learnt voice.
 */
export async function noteSpeakerForContext(): Promise<void> {
  if (!getAssistantIdentity().hasEnrolledVoices) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONTEXT_WAIT_MS);
  try {
    await runCheck(controller.signal);
  } catch {
    /* engine slow or down: Veda simply gets no speaker context */
  } finally {
    clearTimeout(timer);
  }
}

/** The fresh voice-check id for the chat request about to be sent (handed out once). */
export function takeSpeakerCheckId(): string | undefined {
  const check = lastCheck;
  lastCheck = null;
  return check && Date.now() - check.at <= CHECK_ID_TTL_MS ? check.id : undefined;
}
