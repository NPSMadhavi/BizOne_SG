import { trustedSpeakerCheck, trustsRecentVerification, verifyHttpAnswer } from "../lib/veda-speaker-context.js";
import { Router } from "express";
import { logAudit } from "../lib/audit.js";
import {
  deleteSpeaker,
  deleteVoice,
  listVoices,
  compareVoiceSamples,
  enrollStoredVoices,
  loadVoiceSample,
  loadVoiceSamples,
  saveVoiceSamples,
  enrollSpeaker,
  getCompanyAssistant,
  listSpeakers,
  saveCompanyAssistant,
  speakerEngineReady,
  verifySpeaker,
  getUserVoiceMatch,
  setUserVoiceMatchStrictness,
  VOICE_ENGINE_MISSING,
  ASSISTANT_DEFAULTS, isRemovedSpeakingVoice } from "../lib/ai-assistant.js";
import { vedaBrainEnabled } from "../lib/veda-brain.js";
import { getVedaRuntimeConfig } from "../lib/veda-config.js";
import { getCachedAvailableVoices } from "../lib/veda-gateway.js";

const router = Router();

function sessionIds(req: any, res: any): { companyId: number; userId: number } | null {
  const companyId = Number(req.session?.companyId || 0);
  const userId = Number(req.session?.userId || 0);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (!companyId) {
    res.status(400).json({ error: "Active company context required" });
    return null;
  }
  return { companyId, userId };
}

/** Per-user limits so one browser cannot use up the shared voice engine. */
const calls = new Map<string, number[]>();
function limited(res: any, key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (calls.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    res.setHeader("Retry-After", String(Math.ceil((windowMs - (now - recent[0])) / 1000)));
    res.status(429).json({ error: "Too many voice requests. Wait a moment and try again.", code: "RATE_LIMITED" });
    return true;
  }
  recent.push(now);
  calls.set(key, recent);
  if (calls.size > 5000) calls.clear();
  return false;
}

function isAdmin(req: any): boolean {
  const role = String(req.session?.userRole || "").toLowerCase();
  return Boolean(req.session?.isAdmin || role === "admin" || role === "administrator");
}

router.get("/ai-assistant", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  let config;
  try {
    config = await getCompanyAssistant(ids.companyId);
  } catch (err: any) {
    console.error("[ai-assistant] settings unavailable:", err?.message || err);
    res.json({ ...ASSISTANT_DEFAULTS, speakers: [], voices: [], voiceEngineReady: false, settingsUnavailable: true, agentBrain: vedaBrainEnabled(), voiceControls: getVedaRuntimeConfig().voiceControls ?? null });
    return;
  }
  // Samples saved while the speaker service was down are learnt now (one at a time).
  await enrollStoredVoices(ids.companyId).catch(() => undefined);
  const [speakers, voices, voiceEngineReady, myVoice] = await Promise.all([
    listSpeakers(ids.companyId).catch(() => []),
    listVoices(ids.companyId).catch(() => []),
    speakerEngineReady().catch(() => false),
    // Voice Match: once learnt, only this user's voice runs their voice commands.
    getUserVoiceMatch(ids.companyId, ids.userId).catch(() => ({ enrolled: false, strictness: "standard" as const })),
  ]);
  // agentBrain: the agent engine decides every turn, so the browser must send each message to it
  // instead of answering from its own shortcuts.
  // The voices the assistant can speak in, straight from the TTS service (nothing listed here).
  const speakingVoices = getCachedAvailableVoices().filter((v) => !isRemovedSpeakingVoice(v.voiceId)).map((v) => ({
    voiceId: v.voiceId, languageCode: v.languageCode, gender: v.gender, displayName: v.displayName, engine: v.engine,
  }));
  res.json({ ...config, speakers, voices, voiceEngineReady, speakingVoices, myVoiceEnrolled: myVoice.enrolled, voiceMatchStrictness: myVoice.strictness, agentBrain: vedaBrainEnabled(), voiceControls: getVedaRuntimeConfig().voiceControls ?? null });
});

router.put("/ai-assistant", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Only a company administrator can change the assistant." });
    return;
  }
  const body = req.body || {};
  const config = await saveCompanyAssistant(ids.companyId, {
    agentName: body.agentName,
    wakeWord: typeof body.wakeWord === "string" ? body.wakeWord : undefined,
    aliases: Array.isArray(body.aliases) ? body.aliases : String(body.aliases || "").split(",").map((item: string) => item.trim()).filter(Boolean),
    speakingVoice: body.speakingVoice,
    voiceAccessMode: "standard", // no voice lock
    continuousListening: body.continuousListening !== false,
    allowInterruptions: body.allowInterruptions !== false,
    endOfSpeechMs: body.endOfSpeechMs,
  });
  logAudit({ req, action: "update", entityType: "ai_assistant", entityId: ids.companyId, entityLabel: config.agentName });
  res.json(config);
});

router.post("/ai-assistant/enroll", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (limited(res, `enroll:${ids.companyId}:${ids.userId}`, 10, 60 * 60_000)) return;
  // Re-learn from the stored samples (the consent they were recorded with applies).
  try {
    const stored = await loadVoiceSamples(ids.companyId, ids.userId);
    const result = await enrollSpeaker({
      companyId: ids.companyId,
      userId: ids.userId,
      displayName: String(req.body?.displayName || "Authorized Voice"),
      samples: stored.samples,
      consentAt: stored.consentAt,
    });
    res.status(result.ok ? 200 : 422).json(result);
  } catch (err: any) {
    res.status(err.status || 503).json({ error: err.message, code: err.code || "ENROLL_FAILED" });
  }
});

/**
 * Save the signed-in user's three voice samples (encrypted) with their explicit consent, and
 * learn the voice in the Speaker Recognition Engine at once. If the engine is down the samples
 * wait and are learnt later. If the engine rejects them (noise, silence, a sample that sounds
 * like someone else) the response names each sample so only those are recorded again.
 */
router.post("/ai-assistant/samples", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (limited(res, `samples:${ids.companyId}:${ids.userId}`, 10, 60 * 60_000)) return;
  const displayName = String(req.body?.displayName || "Authorized Voice");
  const samples = Array.isArray(req.body?.samples) ? req.body.samples.map(String) : [];
  try {
    const stored = await saveVoiceSamples({
      companyId: ids.companyId,
      userId: ids.userId,
      displayName,
      samples,
      consent: req.body?.consent,
      retainAudio: req.body?.retainAudio === true,
    });
    if (!(await speakerEngineReady())) {
      res.json({ ok: true, ...stored, enrolled: false, engine: false, message: VOICE_ENGINE_MISSING });
      return;
    }
    try {
      const result = await enrollSpeaker({ companyId: ids.companyId, userId: ids.userId, displayName, samples, consentAt: stored.consentAt });
      res.status(result.ok ? 200 : 422).json({ ...result, ...stored, enrolled: result.ok, engine: true });
    } catch (err: any) {
      // Engine went away between the readiness check and the call: samples are safe, learnt later.
      res.json({ ok: true, ...stored, enrolled: false, engine: false, message: VOICE_ENGINE_MISSING });
    }
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message || "Voice samples could not be saved.", code: err.code });
  }
});

/** Play back one of your own stored samples (1–3). */
router.get("/ai-assistant/samples/:no", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  const no = Number(req.params.no);
  if (!(no >= 1 && no <= 3)) {
    res.status(400).json({ error: "Sample number must be 1, 2 or 3." });
    return;
  }
  const wav = await loadVoiceSample(ids.companyId, ids.userId, no);
  if (!wav) {
    res.status(404).json({ error: "No stored sample." });
    return;
  }
  res.json({ wavBase64: wav });
});

/** Remove a user's stored samples and learnt voice. */
router.delete("/ai-assistant/voices/:userId", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  try {
    const removed = await deleteVoice(ids.companyId, ids.userId, Number(req.params.userId), isAdmin(req));
    if (!removed) {
      res.status(404).json({ error: "No voice stored for that user." });
      return;
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.delete("/ai-assistant/speakers/:id", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  try {
    const removed = await deleteSpeaker(ids.companyId, ids.userId, Number(req.params.id), isAdmin(req));
    if (!removed) {
      res.status(404).json({ error: "Voice profile not found." });
      return;
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

/** Does the candidate recording sound like the same person as the reference? (Nothing is stored.) */
/** Voice Match strictness for the signed-in user's own voice: "standard" or "strict". */
router.put("/ai-assistant/voice-match", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  try {
    const strictness = await setUserVoiceMatchStrictness(ids.companyId, ids.userId, req.body?.strictness);
    res.json({ ok: true, strictness });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message || "Could not save the setting." });
  }
});

router.post("/ai-assistant/compare", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (limited(res, `compare:${ids.companyId}:${ids.userId}`, 30, 60_000)) return;
  try {
    const result = await compareVoiceSamples(String(req.body?.reference || ""), String(req.body?.candidate || ""));
    if (!result) {
      res.json({ engine: false });
      return;
    }
    // Same threshold as the live voice check, so a pair that passes here also passes there.
    res.json({ engine: true, similarity: result.similarity, match: result.match, model: result.model });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message || "Could not compare the recordings.", code: err.code });
  }
});

router.post("/ai-assistant/verify", async (req: any, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (limited(res, `verify:${ids.companyId}:${ids.userId}`, 40, 60_000)) return;
  const wavBase64 = String(req.body?.wavBase64 || "");
  const verifiedAt = req.session?.vedaSpeakerVerifiedAt;
  const now = Date.now();
  // No clip at all (a one-word reply): only a session whose voice passed recently gets through.
  let result: any = !wavBase64
    ? { allow: false, code: "NO_CLIP", error: "Didn't catch enough of your voice to check it. Please say it again.", check: null }
    : await verifySpeaker({ companyId: ids.companyId, userId: ids.userId, wavBase64 });
  if (trustsRecentVerification(result.code, verifiedAt, now)) {
    const check = trustedSpeakerCheck(ids.userId, now);
    result = { allow: true, code: "SPEAKER_RECENTLY_VERIFIED", error: "", status: "Speaker Verified", verified: true, checkId: check.checkId, check };
  }
  // A passed command (checked or trusted) renews the session's trust; a refusal leaves it as it is.
  if (req.session && (result.code === "SPEAKER_VERIFIED" || result.code === "SPEAKER_RECENTLY_VERIFIED")) {
    req.session.vedaSpeakerVerifiedAt = now;
  }
  // Kept server-side for the next chat turn (see lib/veda-speaker-context.ts); the browser
  // only gets the id back, never a way to claim an identity.
  if (req.session && result.check) req.session.vedaSpeakerCheck = result.check;
  const answer = verifyHttpAnswer(result);
  res.status(answer.status).json(answer.body);
});

export default router;
