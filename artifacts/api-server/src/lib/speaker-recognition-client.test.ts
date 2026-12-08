/**
 * Speaker Recognition Engine client: auth header, tenant mapping, response validation,
 * timeouts / outages (never thrown as raw fetch errors).
 * Run: node --test artifacts/api-server/src/lib/speaker-recognition-client.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  SPEAKER_UNAVAILABLE,
  SpeakerEngineError,
  engineDeleteSpeaker,
  engineEnroll,
  engineIdentify,
  engineVerify,
  speakerEngineReadiness,
  tenantForCompany,
} from "./speaker-recognition-client.ts";

const WAV = Buffer.from("RIFF....WAVEfmt ").toString("base64");
const realFetch = globalThis.fetch;
let seen: { url: string; init: RequestInit }[] = [];

function stub(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  globalThis.fetch = (async (url: any, init: any) => {
    seen.push({ url: String(url), init });
    return handler(String(url), init);
  }) as typeof fetch;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  seen = [];
  process.env.SPEAKER_RECOGNITION_URL = "http://engine.test:8010/";
  process.env.SPEAKER_RECOGNITION_API_KEY = "test-key";
  process.env.SPEAKER_RECOGNITION_TIMEOUT_MS = "1000";
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("tenant is derived from the company", () => {
  assert.equal(tenantForCompany(42), "company-42");
});

test("identify sends key and tenant, returns a validated match", async () => {
  stub(() => json(200, { success: true, identified: true, status: "matched", similarity: 0.71, speaker: { speaker_id: "s-1", user_id: "7" } }));
  const m = await engineIdentify(42, WAV);
  assert.deepEqual(m, { matched: true, status: "matched", speakerId: "s-1", userId: "7", similarity: 0.71 });
  const { url, init } = seen[0];
  assert.equal(url, "http://engine.test:8010/api/v1/identify");
  assert.equal(new Headers(init.headers).get("X-API-Key"), "test-key");
  assert.equal((init.body as FormData).get("tenant_id"), "company-42");
});

test("unknown speaker is not a match", async () => {
  stub(() => json(200, { success: true, identified: false, speaker: null, status: "unknown_speaker" }));
  const m = await engineIdentify(1, WAV);
  assert.equal(m.matched, false);
  assert.equal(m.userId, null);
});

test("a malformed engine reply is treated as unavailable, never as a match", async () => {
  stub(() => json(200, { success: true, identified: true, status: "matched", speaker: {} }));
  await assert.rejects(engineIdentify(1, WAV), (e: any) => e.code === SPEAKER_UNAVAILABLE);
  stub(() => json(200, { identified: "yes", status: "weird" }));
  await assert.rejects(engineIdentify(1, WAV), (e: any) => e.code === SPEAKER_UNAVAILABLE);
});

test("network failure, timeout, 5xx and bad key all map to SPEAKER_SERVICE_UNAVAILABLE", async () => {
  for (const handler of [
    () => { throw new TypeError("fetch failed"); },
    () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); },
    () => json(503, { success: false, error: { code: "DATABASE_UNAVAILABLE", message: "x" } }),
    () => json(401, { success: false, error: { code: "UNAUTHORIZED", message: "x" } }),
    () => json(404, { detail: "Not Found" }), // wrong service on that port
  ]) {
    stub(handler as any);
    await assert.rejects(engineVerify(1, 2, WAV), (e: any) => e instanceof SpeakerEngineError && e.status === 503 && e.code === SPEAKER_UNAVAILABLE);
  }
});

test("missing API key fails fast without a request", async () => {
  process.env.SPEAKER_RECOGNITION_API_KEY = "";
  stub(() => json(200, {}));
  await assert.rejects(engineIdentify(1, WAV), (e: any) => e.code === SPEAKER_UNAVAILABLE);
  assert.equal(seen.length, 0);
  assert.deepEqual(await speakerEngineReadiness(), { ready: false, reason: "not_configured" });
});

test("bad audio is a 422 with the engine's code, not an outage", async () => {
  stub(() => json(422, { success: false, error: { code: "AUDIO_SILENT", message: "No voice was heard." } }));
  await assert.rejects(engineIdentify(1, WAV), (e: any) => e.status === 422 && e.code === "AUDIO_SILENT");
});

test("verify sends the user id", async () => {
  stub(() => json(200, { success: true, verified: false, speaker: null, status: "not_matched" }));
  const m = await engineVerify(3, 9, WAV);
  assert.equal(m.matched, false);
  assert.equal((seen[0].init.body as FormData).get("user_id"), "9");
});

test("enrolment success and per-sample rejection", async () => {
  stub(() => json(201, {
    success: true, enrolled: true, status: "enrolled",
    speaker: { speaker_id: "s-9", model_name: "m", model_version: "v1" },
    samples: [1, 2, 3].map((i) => ({ index: i, accepted: true, code: null, message: null, quality: {} })),
    consistency: { min_pair_similarity: 0.8 },
  }));
  const ok = await engineEnroll({ companyId: 1, userId: 2, samples: [WAV, WAV, WAV], consentAt: new Date(0) });
  assert.equal(ok.enrolled, true);
  assert.equal(ok.speakerId, "s-9");
  const form = seen[0].init.body as FormData;
  assert.equal(form.getAll("samples").length, 3);
  assert.equal(form.get("consent_confirmed"), "true");

  stub(() => json(422, {
    success: false, enrolled: false, status: "rejected",
    error: { code: "NOT_ENOUGH_CONSISTENT_SAMPLES", message: "Re-record sample 3." },
    samples: [
      { index: 1, accepted: false, code: null }, { index: 2, accepted: false, code: null },
      { index: 3, accepted: false, code: "INCONSISTENT_SAMPLE", message: "does not match" },
    ],
  }));
  const bad = await engineEnroll({ companyId: 1, userId: 2, samples: [WAV, WAV, WAV], consentAt: new Date(0) });
  assert.equal(bad.enrolled, false);
  assert.equal(bad.samples[2].code, "INCONSISTENT_SAMPLE");
  assert.equal(bad.error?.code, "NOT_ENOUGH_CONSISTENT_SAMPLES");
});

test("delete treats 'already gone' as success but an outage as failure", async () => {
  stub(() => json(404, { success: false, error: { code: "SPEAKER_NOT_FOUND", message: "x" } }));
  assert.equal(await engineDeleteSpeaker(1, "s-1"), true);
  assert.match(seen[0].url, /speakers\/s-1\?tenant_id=company-1$/);
  stub(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(engineDeleteSpeaker(1, "s-1"), (e: any) => e.code === SPEAKER_UNAVAILABLE);
});

test("readiness reflects /ready", async () => {
  stub(() => json(200, { status: "ready" }));
  assert.deepEqual(await speakerEngineReadiness(), { ready: true });
  stub(() => json(503, { status: "not_ready" }));
  assert.equal((await speakerEngineReadiness()).ready, false);
  stub(() => { throw new TypeError("down"); });
  assert.equal((await speakerEngineReadiness()).ready, false);
});
