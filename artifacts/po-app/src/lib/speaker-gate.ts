import { assistantIdentityLoaded, getAssistantIdentity, voiceMatchOn } from "@/lib/assistant-identity";
import { recentWavBase64, startVoiceRing } from "@/lib/voice-sample";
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
  // Too little audio to check (a one-word "yes"): still asked, without a clip. The server lets it
  // through only if this session's voice passed a real check in the last few minutes.
  const wavBase64 = recentWavBase64(4) || "";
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
  const answer = readVerifyAnswer(res.status, data);
  lastRejectCode = answer.ok ? null : answer.code;
  return { ok: answer.ok, checkId };
}

/**
 * The server's answer: 200 with allow/code in the body (a refusal is not an HTTP error). An older
 * server answered a refusal with 403; a login or server problem is any other non-2xx.
 */
export function readVerifyAnswer(status: number, data: any): { ok: boolean; code: string | null } {
  if (status >= 200 && status < 300) {
    const ok = data?.allow !== false;
    return { ok, code: ok ? null : String(data?.code || "UNAUTHORIZED_SPEAKER") };
  }
  if (status === 403) return { ok: false, code: String(data?.code || "UNAUTHORIZED_SPEAKER") };
  return { ok: false, code: "SPEAKER_SERVICE_UNAVAILABLE" };
}

/**
 * Voice Match: may this spoken command run? Users without a learnt voice: always (nothing is
 * checked, no waiting). Users with one: only their own voice, checked by the server against their
 * voiceprint (strict also blocks when it can't check). Typed chat never comes here.
 */
/** Longest wait for the user's voice settings right after the page loads. */
export const IDENTITY_WAIT_MS = 3000;

/**
 * Wait (briefly) until the voice settings have loaded. Before that "Voice Match on?" is unknown:
 * a command said right after the page loaded went out unchecked and the server then ignored it.
 */
export async function waitForVoiceSettings(
  loaded: () => boolean = assistantIdentityLoaded,
  maxMs = IDENTITY_WAIT_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<boolean> {
  for (let waited = 0; !loaded(); waited += 100) {
    if (waited >= maxMs) return false;
    await sleep(100);
  }
  return true;
}

export async function assertSpeakerForVoice(): Promise<boolean> {
  await waitForVoiceSettings();
  return assertSpeakerNow();
}

function assertSpeakerNow(): Promise<boolean> {
  if (!voiceMatchOn()) {
    lastRejectCode = null;
    return Promise.resolve(true);
  }
  // Settings loaded after listening started: the microphone buffer may not be running yet.
  startVoiceRing();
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
