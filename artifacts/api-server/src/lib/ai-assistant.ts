import crypto from "crypto";
import pg from "pg";
import { companyDbContext, masterPool } from "@workspace/db";
import {
  decideVoiceAccess, decideVoiceMatch, IGNORED_VOICE_MESSAGE, strictMinSimilarity, voiceMatchThreshold,
  type VoiceAccessMode, type VoiceMatchStrictness,
} from "./ai-assistant-policy.js";
import {
  SPEAKER_UNAVAILABLE,
  SpeakerEngineError,
  engineCompare,
  engineEnroll,
  engineIdentify,
  engineVerify,
  parseSealedVoiceprint,
  speakerEngineReadiness,
  type EngineMatch,
  type SealedVoiceprint,
  type EngineSampleResult,
} from "./speaker-recognition-client.js";
import { newSpeakerCheckId, outcomeFromEngine, type SpeakerCheck } from "./veda-speaker-context.js";

/**
 * Voice samples and speaker profiles use the dedicated voice database.
 */
function assistantDatabaseUrl(): string {
  const explicit = String(process.env.AI_ASSISTANT_DATABASE_URL || "").trim();
  if (!explicit) {
    throw new Error("AI_ASSISTANT_DATABASE_URL is required for voice storage.");
  }
  return explicit;
}

let assistantPool: pg.Pool | null = null;

function getAssistantPool(): pg.Pool {
  if (!assistantPool) assistantPool = new pg.Pool({ connectionString: assistantDatabaseUrl(), connectionTimeoutMillis: 1500 });
  return assistantPool;
}

export type AssistantConfig = {
  agentName: string;
  /** What wakes the assistant, e.g. "Hey Veda". Empty means "Hey <agentName>". */
  wakeWord: string;
  aliases: string[];
  speakingVoice: string;
  voiceAccessMode: VoiceAccessMode;
  continuousListening: boolean;
  allowInterruptions: boolean;
  /** How long the user may pause before their words are taken as finished (ms). */
  endOfSpeechMs: number;
};

export const END_OF_SPEECH_MIN_MS = 600;
export const END_OF_SPEECH_MAX_MS = 4000;
export const END_OF_SPEECH_DEFAULT_MS = 1400;

export function normalizeEndOfSpeechMs(value: unknown, fallback = END_OF_SPEECH_DEFAULT_MS): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(Math.min(END_OF_SPEECH_MAX_MS, Math.max(END_OF_SPEECH_MIN_MS, n)));
}

export const ASSISTANT_DEFAULTS: AssistantConfig = {
  agentName: "Veda",
  wakeWord: "",
  aliases: [],
  speakingVoice: "",
  voiceAccessMode: "standard",
  continuousListening: true,
  allowInterruptions: true,
  endOfSpeechMs: END_OF_SPEECH_DEFAULT_MS,
};

function keyMaterial(): Buffer {
  return crypto.createHash("sha256").update(process.env.SESSION_SECRET || "bizone-ai-voice").digest();
}

export function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyMaterial(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, body]).toString("base64");
}

export function decryptJson<T>(payload: string): T {
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const body = raw.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyMaterial(), iv);
  decipher.setAuthTag(tag);
  const text = Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  return JSON.parse(text) as T;
}

const settingsReady = new WeakMap<pg.Pool, Promise<void>>();

function ensureAssistantSettingsTable(pool: pg.Pool): Promise<void> {
  const existing = settingsReady.get(pool);
  if (existing) return existing;
  const pending = pool.query(`
      CREATE TABLE IF NOT EXISTS company_ai_assistants (
        company_id INTEGER PRIMARY KEY,
        agent_name TEXT NOT NULL DEFAULT 'Veda',
        aliases JSONB NOT NULL DEFAULT '[]',
        speaking_voice TEXT NOT NULL DEFAULT '',
        voice_access_mode TEXT NOT NULL DEFAULT 'standard',
        continuous_listening BOOLEAN NOT NULL DEFAULT TRUE,
        allow_interruptions BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE company_ai_assistants ADD COLUMN IF NOT EXISTS wake_word TEXT NOT NULL DEFAULT '';
      ALTER TABLE company_ai_assistants ADD COLUMN IF NOT EXISTS end_of_speech_ms INTEGER NOT NULL DEFAULT 1400;
  `).then(() => undefined).catch((error: unknown) => {
    settingsReady.delete(pool);
    throw error;
  });
  settingsReady.set(pool, pending);
  return pending;
}

let ready: Promise<void> | null = null;

export function ensureAiAssistantTables(): Promise<void> {
  if (!ready) {
    const pending = getAssistantPool().query(`
      CREATE TABLE IF NOT EXISTS ai_speaker_profiles (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        display_name TEXT NOT NULL,
        embedding_enc TEXT NOT NULL,
        model TEXT NOT NULL,
        sample_count INTEGER NOT NULL DEFAULT 3,
        consent_retain_audio BOOLEAN NOT NULL DEFAULT FALSE,
        audio_enc TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS ai_voice_samples (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        display_name TEXT NOT NULL,
        sample_no INTEGER NOT NULL,
        audio_enc TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, user_id, sample_no)
      );
      -- Voiceprints now live in the Speaker Recognition Engine. This table only maps a user
      -- to the engine's speaker_id; embedding_enc of older rows is cleared on re-enrolment.
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS engine_speaker_id UUID;
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
      ALTER TABLE ai_speaker_profiles ALTER COLUMN embedding_enc DROP NOT NULL;
      -- Voice Match strictness chosen by the user on their own voice ("standard" | "strict").
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS match_strictness TEXT NOT NULL DEFAULT 'standard';
      -- The engine's sealed voiceprint (engine SPEAKER_STORAGE=client): only the engine can open it,
      -- and only for this company and user. A row without one has no learnt voice.
      ALTER TABLE ai_speaker_profiles ADD COLUMN IF NOT EXISTS voiceprint_sealed TEXT;
      -- Explicit consent recorded with the samples; samples without it are never enrolled.
      ALTER TABLE ai_voice_samples ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
      ALTER TABLE ai_voice_samples ADD COLUMN IF NOT EXISTS retain_audio BOOLEAN NOT NULL DEFAULT FALSE;
      CREATE TABLE IF NOT EXISTS ai_assistant_audit (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        user_id INTEGER,
        action TEXT NOT NULL,
        detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `).then(() => undefined).catch((error: unknown) => {
      // Let the next request retry initialization after a database failure.
      ready = null;
      throw error;
    });
    ready = pending;
    return pending;
  }
  return ready;
}

function asConfig(row: any): AssistantConfig {
  const aliases = Array.isArray(row?.aliases) ? row.aliases : [];
  return {
    agentName: String(row?.agent_name || "Veda").slice(0, 40),
    wakeWord: String(row?.wake_word || "").slice(0, 60),
    aliases: aliases.map((item: unknown) => String(item)).slice(0, 12),
    // A voice since removed from the speech engine (Nicole) speaks as the default voice.
    speakingVoice: isRemovedSpeakingVoice(row?.speaking_voice) ? "" : String(row?.speaking_voice || ""),
    // The voice lock was removed: spoken commands are never blocked by voice, whatever was saved.
    voiceAccessMode: "standard",
    continuousListening: row?.continuous_listening !== false,
    allowInterruptions: row?.allow_interruptions !== false,
    endOfSpeechMs: normalizeEndOfSpeechMs(row?.end_of_speech_ms),
  };
}

/**
 * For built-in command matching only: the company's assistant name (or an alias) where the user
 * addresses her — at the start ("Nova, open invoices") or after stop/close — becomes "veda", the
 * word the fast paths already understand. Inside a sentence the name is data ("customer Nova Tech").
 * Same rule as canonicalAssistantText in the app (po-app/src/lib/assistant-identity.ts).
 */
export function canonicalAssistantText(raw: string, config: Pick<AssistantConfig, "agentName" | "aliases"> & { wakeWord?: string }): string {
  const text = String(raw || "");
  const core = String(config.wakeWord || "").toLowerCase().replace(/^(?:(?:hey|hi|hello|ok|okay|yo|oye)\s+)+/, "").trim();
  if (!text || (String(config.agentName || "").trim().toLowerCase() === "veda" && (!core || core === "veda"))) return text;
  const terms = [config.agentName, ...(config.aliases || []), core]
    .map((t) => String(t || "").trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-_\s]+/g, "[-_\\s]*"));
  if (!terms.length) return text;
  const name = `(?:${terms.join("|")})(?![\\p{L}\\p{N}])`;
  const lead = new RegExp(`^(\\s*(?:(?:hey|hi|hello|ok|okay|yo|oye|please)[,\\s]+)*)${name}`, "iu");
  let out = text;
  for (let i = 0; i < 3 && lead.test(out); i++) {
    out = out.replace(lead, "$1veda");
    const again = new RegExp(`^(\\s*(?:(?:hey|hi|hello|ok|okay|yo|oye|please)[,\\s]+)*(?:veda[,.!?\\s]+)+)${name}`, "iu");
    if (!again.test(out)) break;
    out = out.replace(again, "$1veda");
  }
  return out.replace(new RegExp(`(\\b(?:stop|close|hide|minimi[sz]e)\\s+)${name}`, "giu"), "$1veda");
}

export async function getCompanyAssistant(companyId: number): Promise<AssistantConfig> {
  const pool = companyDbContext.getStore() ?? masterPool;
  await ensureAssistantSettingsTable(pool);
  const select = "SELECT * FROM company_ai_assistants WHERE company_id = $1";
  const result = await pool.query(select, [companyId]);
  if (result.rows[0]) return asConfig(result.rows[0]);

  // Copy an existing configuration once when upgrading from dedicated storage.
  if (process.env.AI_ASSISTANT_DATABASE_URL?.trim()) {
    const lookup = { text: select, values: [companyId], query_timeout: 1000 };
    const legacy = await getAssistantPool().query(lookup).catch(() => null);
    if (legacy?.rows[0]) {
      const config = asConfig(legacy.rows[0]);
      const inserted = await pool.query(
        `INSERT INTO company_ai_assistants
          (company_id, agent_name, wake_word, aliases, speaking_voice, voice_access_mode, continuous_listening, allow_interruptions, end_of_speech_ms)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9)
         ON CONFLICT (company_id) DO NOTHING RETURNING *`,
        [companyId, config.agentName, config.wakeWord, JSON.stringify(config.aliases), config.speakingVoice,
          config.voiceAccessMode, config.continuousListening, config.allowInterruptions, config.endOfSpeechMs],
      );
      return asConfig(inserted.rows[0] ?? (await pool.query(select, [companyId])).rows[0]);
    }
  }
  return { ...ASSISTANT_DEFAULTS };
}

/**
 * The assistant's speaking voice as stored in company_ai_assistants.speaking_voice:
 * "" (default), "female", "male", or a TTS voice id such as "en-US-female-bella".
 * Anything else returns undefined, so the saved value is kept.
 */
/** Voices taken out of the speech engine: never offered, saved or spoken in. */
export const REMOVED_SPEAKING_VOICES: ReadonlySet<string> = new Set(["en-US-female-nicole"]);

export function isRemovedSpeakingVoice(value: unknown): boolean {
  return typeof value === "string" && REMOVED_SPEAKING_VOICES.has(value.trim());
}

export function normalizeSpeakingVoice(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (isRemovedSpeakingVoice(v)) return undefined;
  if (v === "" || v === "default") return "";
  if (v === "female" || v === "male") return v;
  return /^[a-z]{2}-[A-Z]{2}-(?:fe)?male(?:-[a-z0-9]{1,30})?$/.test(v) ? v : undefined;
}

export async function saveCompanyAssistant(companyId: number, patch: Partial<AssistantConfig>): Promise<AssistantConfig> {
  const pool = companyDbContext.getStore() ?? masterPool;
  const current = await getCompanyAssistant(companyId);
  const next = {
    ...current,
    ...patch,
    speakingVoice: normalizeSpeakingVoice(patch.speakingVoice) ?? current.speakingVoice,
    agentName: String(patch.agentName || current.agentName || "Veda").slice(0, 40),
    endOfSpeechMs: normalizeEndOfSpeechMs(patch.endOfSpeechMs, current.endOfSpeechMs),
    wakeWord: String(patch.wakeWord ?? current.wakeWord ?? "").replace(/[^\p{L}\p{N} '\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60),
  };
  await pool.query(
    `INSERT INTO company_ai_assistants
      (company_id, agent_name, aliases, speaking_voice, voice_access_mode, continuous_listening, allow_interruptions, wake_word, end_of_speech_ms, updated_at)
     VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,NOW())
     ON CONFLICT (company_id) DO UPDATE SET
      agent_name = EXCLUDED.agent_name,
      wake_word = EXCLUDED.wake_word,
      aliases = EXCLUDED.aliases,
      speaking_voice = EXCLUDED.speaking_voice,
      voice_access_mode = EXCLUDED.voice_access_mode,
      continuous_listening = EXCLUDED.continuous_listening,
      allow_interruptions = EXCLUDED.allow_interruptions,
      end_of_speech_ms = EXCLUDED.end_of_speech_ms,
      updated_at = NOW()`,
    [companyId, next.agentName, JSON.stringify(next.aliases || []), next.speakingVoice || "", next.voiceAccessMode, next.continuousListening, next.allowInterruptions, next.wakeWord, next.endOfSpeechMs],
  );
  return next;
}

async function audit(companyId: number, userId: number | null, action: string, detail: string) {
  await getAssistantPool().query(
    `INSERT INTO ai_assistant_audit (company_id, user_id, action, detail) VALUES ($1,$2,$3,$4)`,
    [companyId, userId, action, detail.slice(0, 300)],
  ).catch(() => undefined);
}

/** Engine ready = process up, model loaded, database reachable. Cached briefly: settings and voice turns ask often. */
let readyCache: { at: number; ready: boolean } | null = null;
export async function speakerEngineReady(): Promise<boolean> {
  if (readyCache && Date.now() - readyCache.at < 5_000) return readyCache.ready;
  const { ready } = await speakerEngineReadiness();
  readyCache = { at: Date.now(), ready };
  return ready;
}

export const VOICE_ENGINE_MISSING =
  "Voice recognition is not running on the server, so your voice was saved but not learnt yet. It will be learnt automatically once the service runs.";

const MAX_SAMPLE_BYTES = 2_000_000; // ~60 s of 16 kHz 16-bit mono

/** Duration in ms of a 16-bit mono WAV given as base64, or an error for anything else. */
function wavDurationMs(base64: string): number {
  const buf = Buffer.from(String(base64 || ""), "base64");
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw Object.assign(new Error("A voice sample is not a WAV recording."), { status: 400 });
  }
  if (buf.length > MAX_SAMPLE_BYTES) throw Object.assign(new Error("A voice sample is too long."), { status: 400 });
  const rate = buf.readUInt32LE(24) || 16000;
  const bytesPerSec = buf.readUInt32LE(28) || rate * 2;
  return Math.round(((buf.length - 44) / bytesPerSec) * 1000);
}

function requireConsent(consent: unknown): Date {
  if (consent !== true) {
    throw Object.assign(new Error("Confirm that you agree to your voice being used for recognition before recording."), {
      status: 400,
      code: "CONSENT_REQUIRED",
    });
  }
  return new Date();
}

/**
 * Store the user's three voice samples (encrypted), replacing any earlier ones. They are kept
 * only until the voice is learnt, unless the user chose to keep them (retainAudio).
 */
export async function saveVoiceSamples(opts: {
  companyId: number; userId: number; displayName: string; samples: string[]; consent: unknown; retainAudio?: boolean;
}) {
  const consentAt = requireConsent(opts.consent);
  const samples = Array.isArray(opts.samples) ? opts.samples.slice(0, 3) : [];
  if (samples.length < 3) throw Object.assign(new Error("Record three voice samples."), { status: 400 });
  const durations = samples.map(wavDurationMs);
  if (durations.some((ms) => ms < 2500)) throw Object.assign(new Error("Each voice sample must be about 3 seconds."), { status: 400 });
  await ensureAiAssistantTables();
  const client = await getAssistantPool().connect();
  try {
    await client.query("BEGIN");
    for (let i = 0; i < samples.length; i++) {
      await client.query(
        `INSERT INTO ai_voice_samples (company_id, user_id, display_name, sample_no, audio_enc, duration_ms, consent_at, retain_audio, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
         ON CONFLICT (company_id, user_id, sample_no) DO UPDATE SET
           display_name = EXCLUDED.display_name, audio_enc = EXCLUDED.audio_enc, duration_ms = EXCLUDED.duration_ms,
           consent_at = EXCLUDED.consent_at, retain_audio = EXCLUDED.retain_audio, created_at = NOW()`,
        [opts.companyId, opts.userId, opts.displayName.slice(0, 80), i + 1, encryptJson(samples[i]), durations[i], consentAt, Boolean(opts.retainAudio)],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
  await audit(opts.companyId, opts.userId, "save_voice_samples", durations.join(","));
  return { saved: samples.length, durationsMs: durations, consentAt };
}

/** The stored samples of one user (decrypted WAV base64, in order) and the consent they were given with. */
export async function loadVoiceSamples(companyId: number, userId: number): Promise<{ samples: string[]; consentAt: Date | null }> {
  await ensureAiAssistantTables();
  const result = await getAssistantPool().query(
    `SELECT audio_enc, consent_at FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2 ORDER BY sample_no`,
    [companyId, userId],
  );
  const consent = result.rows.length && result.rows.every((r: any) => r.consent_at) ? new Date(result.rows[0].consent_at) : null;
  return { samples: result.rows.map((row: any) => decryptJson<string>(row.audio_enc)), consentAt: consent };
}

/** One stored sample (1-3) of one user, or null. */
export async function loadVoiceSample(companyId: number, userId: number, sampleNo: number): Promise<string | null> {
  await ensureAiAssistantTables();
  const result = await getAssistantPool().query(
    `SELECT audio_enc FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2 AND sample_no = $3`,
    [companyId, userId, sampleNo],
  );
  return result.rows[0] ? decryptJson<string>(result.rows[0].audio_enc) : null;
}

/** Everyone in the company with stored samples or a learnt voice. */
export async function listVoices(companyId: number) {
  await ensureAiAssistantTables();
  const result = await getAssistantPool().query(
    `SELECT u.user_id, MAX(u.display_name) AS display_name, MAX(u.samples)::int AS samples, MAX(u.recorded_at) AS recorded_at,
            BOOL_OR(u.enrolled) AS enrolled, BOOL_AND(u.consented) AS consented
       FROM (
         SELECT user_id, display_name, COUNT(*) AS samples, MAX(created_at) AS recorded_at, FALSE AS enrolled,
                BOOL_AND(consent_at IS NOT NULL) AS consented
           FROM ai_voice_samples WHERE company_id = $1 GROUP BY user_id, display_name
         UNION ALL
         SELECT user_id, display_name, 0, updated_at, TRUE, TRUE
           FROM ai_speaker_profiles WHERE company_id = $1 AND voiceprint_sealed IS NOT NULL
       ) u
      GROUP BY u.user_id
      ORDER BY MAX(u.display_name)`,
    [companyId],
  );
  return result.rows.map((row: any) => ({
    userId: row.user_id,
    displayName: row.display_name,
    samples: row.samples,
    recordedAt: row.recorded_at,
    enrolled: Boolean(row.enrolled),
    /** Samples recorded before consent was asked for are never enrolled: record again. */
    needsConsent: !row.enrolled && row.samples > 0 && !row.consented,
  }));
}

/** One user's sealed voiceprint, or null when their voice isn't learnt. */
async function sealedVoiceprint(companyId: number, userId: number): Promise<SealedVoiceprint | null> {
  const r = await getAssistantPool().query(
    `SELECT voiceprint_sealed FROM ai_speaker_profiles WHERE company_id = $1 AND user_id = $2`,
    [companyId, userId],
  );
  return parseSealedVoiceprint(r.rows[0]?.voiceprint_sealed);
}

/** Every learnt voice in the company (for 1:N identification). */
async function companyVoiceprints(companyId: number): Promise<SealedVoiceprint[]> {
  const r = await getAssistantPool().query(
    `SELECT voiceprint_sealed FROM ai_speaker_profiles WHERE company_id = $1 AND voiceprint_sealed IS NOT NULL`,
    [companyId],
  );
  return r.rows.map((row: any) => parseSealedVoiceprint(row.voiceprint_sealed)).filter(Boolean) as SealedVoiceprint[];
}

/**
 * Remove one user's voice: the samples and the profile with its sealed voiceprint. The engine
 * keeps nothing (client storage), so deleting these rows deletes the voice.
 */
export async function deleteVoice(companyId: number, actorId: number, userId: number, isAdmin: boolean) {
  if (!isAdmin && userId !== actorId) {
    throw Object.assign(new Error("You can only remove your own voice."), { status: 403 });
  }
  await ensureAiAssistantTables();
  const a = await getAssistantPool().query(`DELETE FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2`, [companyId, userId]);
  const b = await getAssistantPool().query(`DELETE FROM ai_speaker_profiles WHERE company_id = $1 AND user_id = $2`, [companyId, userId]);
  await audit(companyId, actorId, "delete_voice", String(userId));
  return (a.rowCount || 0) + (b.rowCount || 0) > 0;
}

export type EnrollOutcome = {
  ok: boolean;
  status: "enrolled" | "re_enrolled" | "rejected";
  message: string;
  model?: string;
  samples: EngineSampleResult[];
  minPairSimilarity?: number | null;
  code?: string;
};

/**
 * Learn a voice in the Speaker Recognition Engine from three samples. The engine checks audio
 * quality and that the three sound like the same person; it rejects (and names) bad samples
 * instead of averaging them in. Raw samples are deleted afterwards unless the user kept them.
 */
export async function enrollSpeaker(opts: {
  companyId: number;
  userId: number;
  displayName: string;
  samples: string[];
  consentAt: Date | null;
}): Promise<EnrollOutcome> {
  if (!opts.consentAt) {
    throw Object.assign(new Error("Voice consent is missing. Record your voice again and confirm consent."), { status: 400, code: "CONSENT_REQUIRED" });
  }
  if (!Array.isArray(opts.samples) || opts.samples.length < 3) {
    throw Object.assign(new Error("Record three voice samples."), { status: 400 });
  }
  const result = await engineEnroll({ companyId: opts.companyId, userId: opts.userId, samples: opts.samples.slice(0, 3), consentAt: opts.consentAt });
  if (!result.enrolled || !result.speakerId || !result.voiceprint) {
    await audit(opts.companyId, opts.userId, "enroll_rejected", result.error?.code || "rejected");
    return {
      ok: false,
      status: "rejected",
      code: result.error?.code || "ENROLLMENT_REJECTED",
      message: result.error?.message || "The recordings could not be used.",
      samples: result.samples,
      minPairSimilarity: result.minPairSimilarity,
    };
  }
  await ensureAiAssistantTables();
  await getAssistantPool().query(
    `INSERT INTO ai_speaker_profiles
      (company_id, user_id, display_name, embedding_enc, model, sample_count, consent_retain_audio, audio_enc, engine_speaker_id, consent_at, voiceprint_sealed, updated_at)
     VALUES ($1,$2,$3,NULL,$4,3,FALSE,NULL,$5,$6,$7,NOW())
     ON CONFLICT (company_id, user_id) DO UPDATE SET
      display_name = EXCLUDED.display_name,
      embedding_enc = NULL,
      audio_enc = NULL,
      model = EXCLUDED.model,
      engine_speaker_id = EXCLUDED.engine_speaker_id,
      consent_at = EXCLUDED.consent_at,
      voiceprint_sealed = EXCLUDED.voiceprint_sealed,
      updated_at = NOW()`,
    [opts.companyId, opts.userId, opts.displayName.slice(0, 80), `${result.modelName}@${result.modelVersion}`, result.speakerId, opts.consentAt, JSON.stringify(result.voiceprint)],
  );
  // Data minimisation: the samples were only kept so the voice could be learnt.
  await getAssistantPool().query(
    `DELETE FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2 AND retain_audio = FALSE`,
    [opts.companyId, opts.userId],
  );
  await audit(opts.companyId, opts.userId, result.status, result.modelVersion);
  return {
    ok: true,
    status: result.status,
    model: result.modelVersion,
    message: "Your voice is now recognised.",
    samples: result.samples,
    minPairSimilarity: result.minPairSimilarity,
  };
}

export async function listSpeakers(companyId: number) {
  await ensureAiAssistantTables();
  const result = await getAssistantPool().query(
    `SELECT id, user_id, display_name, model, updated_at FROM ai_speaker_profiles
      WHERE company_id = $1 AND voiceprint_sealed IS NOT NULL ORDER BY display_name`,
    [companyId],
  );
  return result.rows.map((row: any) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    model: row.model,
    updatedAt: row.updated_at,
    status: "Enrolled",
  }));
}

export async function deleteSpeaker(companyId: number, actorId: number, profileId: number, isAdmin: boolean) {
  await ensureAiAssistantTables();
  const existing = await getAssistantPool().query(
    `SELECT user_id FROM ai_speaker_profiles WHERE id = $1 AND company_id = $2`,
    [profileId, companyId],
  );
  const owner = existing.rows[0]?.user_id;
  if (!owner) return false;
  if (!isAdmin && owner !== actorId) {
    throw Object.assign(new Error("You can only remove your own voice profile."), { status: 403 });
  }
  return deleteVoice(companyId, actorId, owner, isAdmin);
}

/** Has anyone in this company a learnt voice? (Skip the engine call for companies with none.) */
async function companyHasVoices(companyId: number): Promise<boolean> {
  await ensureAiAssistantTables();
  const r = await getAssistantPool().query(
    `SELECT 1 FROM ai_speaker_profiles WHERE company_id = $1 AND voiceprint_sealed IS NOT NULL LIMIT 1`,
    [companyId],
  );
  return r.rows.length > 0;
}

/**
 * Who is speaking, and may they give voice commands?
 *  - personal: 1:1 verification against the signed-in user's own voice.
 *  - restricted / standard: 1:N identification among the company's enrolled voices.
 * In standard mode the result is context for Veda only and never blocks anything.
 * The returned `check` is stored in the session so the next chat turn can use it.
 */
/** The signed-in user's Voice Match: is their voice learnt, and how strict is the check? */
/**
 * Voice Match is on for a user once they saved their voice: a learnt voiceprint, or the three
 * samples still waiting to be learnt (pending). Pending counts as on, so a voice saved while the
 * engine was down never leaves voice commands open to anyone; nothing runs until it is learnt.
 */
export async function getUserVoiceMatch(companyId: number, userId: number): Promise<{ enrolled: boolean; pending: boolean; strictness: VoiceMatchStrictness }> {
  await ensureAiAssistantTables();
  const r = await getAssistantPool().query(
    `SELECT voiceprint_sealed, match_strictness FROM ai_speaker_profiles WHERE company_id = $1 AND user_id = $2`,
    [companyId, userId],
  );
  const row = r.rows[0];
  const learnt = Boolean(parseSealedVoiceprint(row?.voiceprint_sealed));
  let pending = false;
  if (!learnt) {
    const s = await getAssistantPool().query(
      `SELECT COUNT(*)::int AS n FROM ai_voice_samples WHERE company_id = $1 AND user_id = $2`,
      [companyId, userId],
    );
    pending = Number(s.rows[0]?.n || 0) >= 3;
  }
  // Enrolled = a voiceprint exists. Samples saved but not learnt yet (pending) do not switch Voice
  // Match on: until the voiceprint is made, voice works as before enrolling, instead of every
  // command being refused as "still being set up" (for ever, when learning kept failing).
  return { enrolled: learnt, pending, strictness: row?.match_strictness === "strict" ? "strict" : "standard" };
}

export async function setUserVoiceMatchStrictness(companyId: number, userId: number, strictness: unknown): Promise<VoiceMatchStrictness> {
  const value: VoiceMatchStrictness = strictness === "strict" ? "strict" : "standard";
  await ensureAiAssistantTables();
  const r = await getAssistantPool().query(
    `UPDATE ai_speaker_profiles SET match_strictness = $3 WHERE company_id = $1 AND user_id = $2`,
    [companyId, userId, value],
  );
  if (!r.rowCount) throw Object.assign(new Error("Record your voice first."), { status: 409 });
  await audit(companyId, userId, "voice_match_strictness", value);
  return value;
}

/**
 * Voice Match: the user has an enrolled voice, so this clip is checked 1:1 against it and a voice
 * that doesn't match is ignored (decideVoiceMatch). Returns verified / score / threshold too.
 */
async function verifyEnrolledSpeaker(
  opts: { companyId: number; userId: number; wavBase64: string },
  strictness: VoiceMatchStrictness,
) {
  let match: EngineMatch | null = null;
  let serviceUp = true;
  let audioError: string | null = null;
  let needsRecording = false;
  try {
    const mine = await sealedVoiceprint(opts.companyId, opts.userId);
    if (!mine) throw new SpeakerEngineError("Voice not learnt.", 422, "NOT_ENROLLED");
    match = await engineVerify(opts.companyId, mine, opts.wavBase64);
    // Learnt with an older model (or the engine's key changed): nothing can be checked until the
    // user records again, so no voice runs (it would let anyone through).
    if (match.status === "not_enrolled") { audioError = "Voice needs recording again."; needsRecording = true; match = null; }
  } catch (err: any) {
    if (err instanceof SpeakerEngineError && err.code !== SPEAKER_UNAVAILABLE && err.status === 422) audioError = err.message;
    else serviceUp = false;
  }
  const strictMin = strictMinSimilarity();
  const minSimilarity = voiceMatchThreshold();
  const decision = needsRecording
    ? { allow: false, code: "VOICE_NEEDS_RECORDING", error: "Your saved voice needs recording again in Settings > AI Assistant. Typing works meanwhile." }
    : decideVoiceMatch({
    enrolled: true,
    strictness,
    serviceUp,
    matched: Boolean(match?.matched),
    similarity: match?.similarity ?? null,
    replay: match?.status === "replay_detected",
    audioError: Boolean(audioError),
    strictMin,
    minSimilarity,
  });
  if (!decision.allow) await audit(opts.companyId, opts.userId, "verify_reject", decision.code);
  // Matched here means it passed our threshold, not only the engine's looser one.
  const verified = decision.code === "SPEAKER_VERIFIED";
  const check: SpeakerCheck = {
    checkId: newSpeakerCheckId(),
    at: Date.now(),
    outcome: !serviceUp ? "unavailable" : match ? outcomeFromEngine(match.status, verified) : "unknown",
    speakerId: verified && match ? match.speakerId : null,
    speakerUserId: verified ? opts.userId : null,
    allow: decision.allow,
  };
  return {
    ...decision,
    status: decision.allow ? (verified ? "Speaker Verified" : "Voice check skipped") : IGNORED_VOICE_MESSAGE,
    speaker: check.outcome,
    verified,
    score: match?.similarity ?? null,
    threshold: strictness === "strict" ? strictMin : minSimilarity,
    strictness,
    ...(audioError ? { audioError } : {}),
    checkId: check.checkId,
    check,
  };
}

export async function verifySpeaker(opts: { companyId: number; userId: number; wavBase64: string }) {
  const mine = await getUserVoiceMatch(opts.companyId, opts.userId).catch(() => ({ enrolled: false, pending: false, strictness: "standard" as const }));
  if (mine.pending && !mine.enrolled) {
    // Saved but not learnt yet: learn it now in the background. Meanwhile the voice is not checked
    // (as before enrolling): it is never refused for a setup step the user cannot finish.
    void enrollStoredVoices(opts.companyId).catch(() => undefined);
    const check: SpeakerCheck = { checkId: newSpeakerCheckId(), at: Date.now(), outcome: "unknown", speakerId: null, speakerUserId: null, allow: true };
    return { allow: true, code: "VOICE_NOT_LEARNT_YET", error: "", status: "Voice check skipped", speaker: check.outcome, verified: false, checkId: check.checkId, check };
  }
  if (mine.enrolled) return verifyEnrolledSpeaker(opts, mine.strictness);
  const config = await getCompanyAssistant(opts.companyId);
  let match: EngineMatch | null = null;
  let serviceUp = true;
  let audioError: string | null = null;
  const hasVoices = await companyHasVoices(opts.companyId);
  if (hasVoices || config.voiceAccessMode !== "standard") {
    try {
      match = config.voiceAccessMode === "personal"
        ? await (async () => {
          const mine = await sealedVoiceprint(opts.companyId, opts.userId);
          if (!mine) throw new SpeakerEngineError("Voice not learnt.", 422, "NOT_ENROLLED");
          return engineVerify(opts.companyId, mine, opts.wavBase64);
        })()
        : await engineIdentify(opts.companyId, await companyVoiceprints(opts.companyId), opts.wavBase64);
    } catch (err: any) {
      if (err instanceof SpeakerEngineError && err.code !== SPEAKER_UNAVAILABLE && err.status === 422) {
        audioError = err.message; // silent / too short / noisy clip: the voice is simply unknown
      } else {
        serviceUp = false;
      }
    }
  }
  const matchedUserId = match?.matched ? Number(match.userId) : null;
  const decision = decideVoiceAccess({
    mode: config.voiceAccessMode,
    serviceUp,
    verified: Boolean(match?.matched),
    replay: match?.status === "replay_detected",
    speakerUserId: matchedUserId,
    currentUserId: opts.userId,
  });
  if (!decision.allow) {
    await audit(opts.companyId, opts.userId, "verify_reject", decision.code);
  }
  const check: SpeakerCheck = {
    checkId: newSpeakerCheckId(),
    at: Date.now(),
    outcome: !serviceUp ? "unavailable" : match ? outcomeFromEngine(match.status, match.matched) : "unknown",
    speakerId: match?.matched ? match.speakerId : null,
    speakerUserId: matchedUserId,
  };
  return {
    ...decision,
    status: decision.allow ? (match?.matched ? "Speaker Verified" : "Voice check not required") : "Unauthorized Speaker",
    speaker: check.outcome,
    ...(audioError ? { audioError } : {}),
    checkId: check.checkId,
    check,
  };
}

/**
 * How alike two recordings sound (same speaker?), using the engine. Null when the engine is
 * not running: the app then falls back to its own on-device comparison.
 */
export async function compareVoiceSamples(reference: string, candidate: string): Promise<{ similarity: number; match: boolean; model: string } | null> {
  wavDurationMs(reference);
  wavDurationMs(candidate);
  if (!(await speakerEngineReady())) return null;
  try {
    const r = await engineCompare(reference, candidate);
    return { similarity: Number(r.similarity.toFixed(3)), match: r.sameSpeaker, model: "ecapa" };
  } catch (err: any) {
    if (err instanceof SpeakerEngineError && err.status === 422) {
      throw Object.assign(new Error(err.message), { status: 422, code: err.code });
    }
    return null;
  }
}

const enrolling = new Set<number>();
/**
 * Voices saved while the engine was down have samples but no voiceprint. Once the engine runs,
 * learn them from the stored samples (in the background, once per company). Samples recorded
 * without consent are skipped.
 */
export async function enrollStoredVoices(companyId: number): Promise<void> {
  if (enrolling.has(companyId)) return;
  enrolling.add(companyId);
  try {
    if (!(await speakerEngineReady())) return;
    const voices = await listVoices(companyId);
    for (const voice of voices) {
      if (voice.enrolled || voice.samples < 3 || voice.needsConsent) continue;
      const { samples, consentAt } = await loadVoiceSamples(companyId, voice.userId);
      try {
        const r = await enrollSpeaker({ companyId, userId: voice.userId, displayName: voice.displayName, samples, consentAt });
        if (!r.ok) console.warn("[ai-assistant] stored voice rejected by the engine", { companyId, userId: voice.userId, code: r.code });
      } catch (err: any) {
        console.warn("[ai-assistant] could not learn stored voice", { companyId, userId: voice.userId, error: err?.message });
      }
    }
  } finally {
    enrolling.delete(companyId);
  }
}
