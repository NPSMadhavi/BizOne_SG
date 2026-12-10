/**
 * Server-side client for the Central AI Platform Speaker Recognition Engine
 * (llm-model/engines/speaker-recognition, default http://127.0.0.1:8010).
 *
 * The engine URL and key stay on the server: the browser only talks to /api/ai-assistant/*.
 * The engine derives the application ("bizone") from the key; the tenant is the company.
 *
 * No imports on purpose: unit-testable with `node --test` and a stubbed fetch.
 */

export type EngineSampleResult = {
  index: number;
  accepted: boolean;
  code: string | null;
  message: string | null;
  quality: Record<string, number> | null;
};

export type EngineEnrollResult = {
  enrolled: boolean;
  status: "enrolled" | "re_enrolled" | "rejected";
  speakerId: string | null;
  modelName: string;
  modelVersion: string;
  samples: EngineSampleResult[];
  minPairSimilarity: number | null;
  /** The sealed voiceprint to store (client storage mode). */
  voiceprint?: SealedVoiceprint | null;
  error?: { code: string; message: string };
};

export type EngineMatchStatus =
  | "matched"
  | "ambiguous"
  | "uncertain"
  | "unknown_speaker"
  | "no_enrolled_speakers"
  | "replay_detected"
  | "not_matched"
  | "not_enrolled";

export type EngineMatch = {
  matched: boolean;
  status: EngineMatchStatus;
  speakerId: string | null;
  userId: string | null;
  similarity: number | null;
};

export class SpeakerEngineError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = "SpeakerEngineError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const SPEAKER_UNAVAILABLE = "SPEAKER_SERVICE_UNAVAILABLE";
const UNAVAILABLE_MESSAGE = "Voice recognition is not available on the server right now.";

const MATCH_STATUSES = new Set<EngineMatchStatus>([
  "matched", "ambiguous", "uncertain", "unknown_speaker", "no_enrolled_speakers", "replay_detected",
  "not_matched", "not_enrolled",
]);

type Config = { baseUrl: string; apiKey: string; timeoutMs: number; viaGateway: boolean };

/**
 * Where the engine is reached:
 *  - SPEAKER_RECOGNITION_URL (+ SPEAKER_RECOGNITION_API_KEY): the engine itself (same machine / dev).
 *  - otherwise the platform gateway Veda already uses (VEDA_GATEWAY_URL + VEDA_API_KEY), which
 *    forwards /api/v1/speaker/* to the engine with this project's engine key. Production on Plesk
 *    needs no extra settings for voice.
 */
function config(): Config {
  const timeout = Number(process.env.SPEAKER_RECOGNITION_TIMEOUT_MS || 8000);
  const direct = String(process.env.SPEAKER_RECOGNITION_URL || "").trim();
  const viaGateway = !direct && Boolean(String(process.env.VEDA_GATEWAY_URL || "").trim());
  return {
    baseUrl: (direct || String(process.env.VEDA_GATEWAY_URL || "").trim() || "http://127.0.0.1:8010").replace(/\/$/, ""),
    apiKey: String((direct ? process.env.SPEAKER_RECOGNITION_API_KEY : process.env.SPEAKER_RECOGNITION_API_KEY || process.env.VEDA_API_KEY) || "").trim(),
    timeoutMs: Number.isFinite(timeout) && timeout >= 1000 ? Math.min(timeout, 60_000) : 8000,
    viaGateway,
  };
}

/** Engine path → the gateway's (/api/v1/voiceprints/verify → /api/v1/speaker/voiceprints/verify). */
function route(enginePath: string, cfg: Config): string {
  if (!cfg.viaGateway) return enginePath;
  if (enginePath === "/ready") return "/api/v1/speaker/ready";
  return enginePath.replace(/^\/api\/v1\//, "/api/v1/speaker/");
}

/** What BizOne stores for a learnt voice: the engine's sealed voiceprint (only the engine can open it). */
export type SealedVoiceprint = { speaker_id: string; user_id: string; voiceprint: string; model_version: string };

export function parseSealedVoiceprint(raw: unknown): SealedVoiceprint | null {
  let v: any = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return null; } }
  if (!v || typeof v !== "object") return null;
  const ok = ["speaker_id", "user_id", "voiceprint", "model_version"].every((k) => typeof v[k] === "string" && v[k]);
  return ok ? { speaker_id: v.speaker_id, user_id: v.user_id, voiceprint: v.voiceprint, model_version: v.model_version } : null;
}

export function isSpeakerEngineConfigured(): boolean {
  return Boolean(config().apiKey);
}

/** Bizone company -> engine tenant. Stable: changing it orphans every stored voice. */
export function tenantForCompany(companyId: number): string {
  return `company-${Number(companyId)}`;
}

function unavailable(detail?: string): SpeakerEngineError {
  return new SpeakerEngineError(UNAVAILABLE_MESSAGE, 503, SPEAKER_UNAVAILABLE, detail);
}

function wavBlob(base64: string): Blob {
  const buf = Buffer.from(String(base64 || ""), "base64");
  return new Blob([buf], { type: "audio/wav" });
}

async function call(path: string, init: RequestInit & { timeoutMs?: number; auth?: boolean } = {}): Promise<{ status: number; body: any }> {
  const cfg = config();
  // The gateway checks the project key on every route, /ready included.
  const auth = init.auth !== false || cfg.viaGateway;
  if (auth && !cfg.apiKey) throw unavailable("SPEAKER_RECOGNITION_API_KEY / VEDA_API_KEY is not set");
  const headers = new Headers(init.headers);
  if (auth) headers.set("X-API-Key", cfg.apiKey);
  headers.set("Accept", "application/json");
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}${route(path, cfg)}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(init.timeoutMs ?? cfg.timeoutMs),
    });
  } catch (err: any) {
    throw unavailable(err?.name === "TimeoutError" ? "timeout" : "network");
  }
  const body: any = await res.json().catch(() => null);
  if (res.status >= 500 || res.status === 401 || res.status === 404 && !body?.error) {
    // 401: our key is wrong - an operator problem, not the user's. 5xx / bare 404: engine down or wrong URL.
    if (res.status === 401) console.error("[speaker] engine rejected SPEAKER_RECOGNITION_API_KEY");
    throw unavailable(`HTTP ${res.status}`);
  }
  if (!body || typeof body !== "object") throw unavailable("invalid JSON");
  return { status: res.status, body };
}

function engineError(status: number, body: any): SpeakerEngineError {
  const code = String(body?.error?.code || "SPEAKER_ENGINE_ERROR");
  const message = String(body?.error?.message || "Voice recognition rejected the request.");
  return new SpeakerEngineError(message, status === 429 ? 429 : status >= 400 ? status : 502, code, body?.error?.details);
}

function asMatch(body: any, matchedKey: "identified" | "verified"): EngineMatch {
  const status = String(body?.status || "") as EngineMatchStatus;
  if (typeof body?.[matchedKey] !== "boolean" || !MATCH_STATUSES.has(status)) {
    throw unavailable("unexpected response shape");
  }
  const matched = body[matchedKey] === true && status === "matched";
  const speaker = matched ? body.speaker : null;
  if (matched && (typeof speaker?.speaker_id !== "string" || typeof speaker?.user_id !== "string")) {
    throw unavailable("match without speaker");
  }
  return {
    matched,
    status,
    speakerId: matched ? speaker.speaker_id : null,
    userId: matched ? speaker.user_id : null,
    similarity: matched && typeof body.similarity === "number" ? body.similarity : null,
  };
}

/** Engine process up, model loaded, database reachable and migrated. */
export async function speakerEngineReadiness(): Promise<{ ready: boolean; reason?: string }> {
  if (!isSpeakerEngineConfigured()) return { ready: false, reason: "not_configured" };
  try {
    const { status, body } = await call("/ready", { method: "GET", auth: false, timeoutMs: 2000 }).catch((e) => {
      if (e instanceof SpeakerEngineError) return { status: 503, body: null };
      throw e;
    });
    return status === 200 && body?.status === "ready" ? { ready: true } : { ready: false, reason: "not_ready" };
  } catch {
    return { ready: false, reason: "unreachable" };
  }
}

export async function engineEnroll(opts: {
  companyId: number;
  userId: number;
  samples: string[];
  consentAt: Date;
}): Promise<EngineEnrollResult> {
  const form = new FormData();
  form.set("tenant_id", tenantForCompany(opts.companyId));
  form.set("user_id", String(opts.userId));
  form.set("consent_confirmed", "true");
  form.set("consent_at", opts.consentAt.toISOString());
  opts.samples.forEach((s, i) => form.append("samples", wavBlob(s), `sample-${i + 1}.wav`));
  // Client storage: the engine keeps nothing and hands back a sealed voiceprint for BizOne to store.
  const { status, body } = await call("/api/v1/voiceprints/enroll", { method: "POST", body: form, timeoutMs: Math.max(config().timeoutMs, 20_000) });
  const samples: EngineSampleResult[] = Array.isArray(body.samples)
    ? body.samples.map((s: any) => ({
      index: Number(s?.index) || 0,
      accepted: s?.accepted === true,
      code: s?.code ? String(s.code) : null,
      message: s?.message ? String(s.message) : null,
      quality: s?.quality && typeof s.quality === "object" ? s.quality : null,
    }))
    : [];
  const base = {
    modelName: String(body?.voiceprint?.model_name || ""),
    modelVersion: String(body?.voiceprint?.model_version || ""),
    samples,
    minPairSimilarity: typeof body?.consistency?.min_pair_similarity === "number" ? body.consistency.min_pair_similarity : null,
  };
  const sealed = parseSealedVoiceprint(body?.voiceprint);
  if ((status === 200 || status === 201) && body.enrolled === true && sealed) {
    return {
      ...base, enrolled: true, status: body.status === "re_enrolled" ? "re_enrolled" : "enrolled",
      speakerId: sealed.speaker_id, voiceprint: sealed,
    };
  }
  if (status === 422 && body.status === "rejected") {
    return { ...base, enrolled: false, status: "rejected", speakerId: null, error: body.error };
  }
  throw engineError(status, body);
}

/** Who of the company's learnt voices is speaking (1:N), using the voiceprints BizOne stores. */
export async function engineIdentify(companyId: number, voiceprints: SealedVoiceprint[], wavBase64: string): Promise<EngineMatch> {
  const form = new FormData();
  form.set("tenant_id", tenantForCompany(companyId));
  form.set("audio", wavBlob(wavBase64), "clip.wav");
  form.set("voiceprints", new Blob([JSON.stringify(voiceprints)], { type: "application/json" }), "voiceprints.json");
  const { status, body } = await call("/api/v1/voiceprints/identify", { method: "POST", body: form });
  if (status !== 200) throw engineError(status, body);
  return asMatch(body, "identified");
}

/** Is this the user whose sealed voiceprint is given (1:1)? */
export async function engineVerify(companyId: number, voiceprint: SealedVoiceprint, wavBase64: string): Promise<EngineMatch> {
  const form = new FormData();
  form.set("tenant_id", tenantForCompany(companyId));
  form.set("voiceprint", JSON.stringify(voiceprint));
  form.set("audio", wavBlob(wavBase64), "clip.wav");
  const { status, body } = await call("/api/v1/voiceprints/verify", { method: "POST", body: form });
  if (status !== 200) throw engineError(status, body);
  return asMatch(body, "verified");
}

export async function engineCompare(first: string, second: string): Promise<{ similarity: number; sameSpeaker: boolean; threshold: number }> {
  const form = new FormData();
  form.set("first", wavBlob(first), "first.wav");
  form.set("second", wavBlob(second), "second.wav");
  const { status, body } = await call("/api/v1/compare", { method: "POST", body: form });
  if (status !== 200 || typeof body.similarity !== "number") throw engineError(status, body);
  return { similarity: body.similarity, sameSpeaker: body.same_speaker === true, threshold: Number(body.threshold) || 0 };
}

