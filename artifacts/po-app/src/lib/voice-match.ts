/**
 * "Does this recording sound like the same person as that one?"
 *
 * Preferred: the server's speaker service (POST /api/ai-assistant/compare), the same model the
 * live voice check uses. When it is not running, an on-device voiceprint is used instead:
 * average MFCC timbre plus median pitch. That fallback is a consistency check for enrolment
 * (it catches a different person or a very different way of speaking), not a security check.
 */

export type VoiceMatch = {
  /** 0–100 */
  score: number;
  match: boolean;
  method: "server" | "device";
  /** The server could not use the recording (silent, too noisy, clipped...): say why. */
  problem?: string;
};

const RATE = 16000;
const FRAME = 400; // 25 ms
const HOP = 160; // 10 ms
const NFFT = 512;
const MELS = 26;
const CEPS = 13;
/** On-device score (0–100) needed to count as the same voice. */
export const DEVICE_MATCH_THRESHOLD = 60;

export async function compareVoices(
  reference: { wavBase64: string; samples?: Float32Array },
  candidate: { wavBase64: string; samples?: Float32Array },
): Promise<VoiceMatch> {
  try {
    const res = await fetch("/api/ai-assistant/compare", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference: reference.wavBase64, candidate: candidate.wavBase64 }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.engine && typeof data.similarity === "number") {
      return { score: Math.round(Math.max(0, data.similarity) * 100), match: Boolean(data.match), method: "server" };
    }
    if (res.status === 422 && data.error) {
      return { score: 0, match: false, method: "server", problem: String(data.error) };
    }
  } catch {
    /* fall back to the device check */
  }
  const a = voiceprint(reference.samples || decodeWav(reference.wavBase64));
  const b = voiceprint(candidate.samples || decodeWav(candidate.wavBase64));
  const score = Math.round(similarity(a, b) * 100);
  return { score, match: score >= DEVICE_MATCH_THRESHOLD, method: "device" };
}

type Voiceprint = { mean: number[]; std: number[]; pitchHz: number | null; frames: number };

/** 16-bit mono PCM WAV (base64) → samples in −1..1. */
export function decodeWav(base64: string): Float32Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length <= 44) return new Float32Array(0);
  const view = new DataView(bytes.buffer);
  // Find the "data" chunk (usually at 36, but some encoders add chunks first).
  let at = 12;
  let start = 44;
  let size = bytes.length - 44;
  while (at + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const len = view.getUint32(at + 4, true);
    if (id === "data") {
      start = at + 8;
      size = Math.min(len, bytes.length - start);
      break;
    }
    at += 8 + len + (len % 2);
  }
  const n = Math.floor(size / 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = view.getInt16(start + i * 2, true) / 0x8000;
  return out;
}

export function voiceprint(x: Float32Array): Voiceprint {
  const frames: Float32Array[] = [];
  const energies: number[] = [];
  for (let start = 0; start + FRAME <= x.length; start += HOP) {
    const f = x.subarray(start, start + FRAME);
    let e = 0;
    for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    frames.push(f);
    energies.push(Math.sqrt(e / FRAME));
  }
  if (!frames.length) return { mean: [], std: [], pitchHz: null, frames: 0 };
  // Speech frames only: louder than a fraction of the loud end of this recording.
  const sorted = [...energies].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
  const gate = Math.max(0.008, loud * 0.25);

  const filters = melFilters();
  const window = hamming(FRAME);
  const ceps: number[][] = [];
  const pitches: number[] = [];
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  for (let k = 0; k < frames.length; k++) {
    if (energies[k] < gate) continue;
    const f = frames[k];
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < FRAME; i++) re[i] = (f[i] - 0.97 * (i ? f[i - 1] : 0)) * window[i];
    fft(re, im);
    const power = new Float64Array(NFFT / 2 + 1);
    for (let i = 0; i <= NFFT / 2; i++) power[i] = (re[i] * re[i] + im[i] * im[i]) / NFFT;
    const logMel = filters.map((w) => {
      let s = 0;
      for (let i = 0; i < w.length; i++) s += w[i] * power[i];
      return Math.log(s + 1e-10);
    });
    const c: number[] = [];
    for (let n = 1; n < CEPS; n++) {
      let s = 0;
      for (let m = 0; m < MELS; m++) s += logMel[m] * Math.cos((Math.PI * n * (m + 0.5)) / MELS);
      c.push(s);
    }
    ceps.push(c);
    const p = pitchOf(f);
    if (p) pitches.push(p);
  }
  if (!ceps.length) return { mean: [], std: [], pitchHz: null, frames: 0 };
  const dims = ceps[0].length;
  const mean = Array.from({ length: dims }, (_, d) => ceps.reduce((s, c) => s + c[d], 0) / ceps.length);
  const std = Array.from({ length: dims }, (_, d) =>
    Math.sqrt(ceps.reduce((s, c) => s + (c[d] - mean[d]) ** 2, 0) / ceps.length) || 1,
  );
  pitches.sort((a, b) => a - b);
  const pitchHz = pitches.length >= 10 ? pitches[Math.floor(pitches.length / 2)] : null;
  return { mean, std, pitchHz, frames: ceps.length };
}

/** 0–1: timbre (MFCC means, scaled by their spread) and pitch together. */
export function similarity(a: Voiceprint, b: Voiceprint): number {
  if (!a.frames || !b.frames) return 0;
  let sum = 0;
  for (let d = 0; d < a.mean.length; d++) {
    const spread = (a.std[d] + b.std[d]) / 2;
    sum += ((a.mean[d] - b.mean[d]) / spread) ** 2;
  }
  const distance = Math.sqrt(sum / a.mean.length);
  const timbre = clamp01(1 - (distance - 0.3) / 0.6);
  if (!a.pitchHz || !b.pitchHz) return timbre;
  const semitones = 12 * Math.abs(Math.log2(a.pitchHz / b.pitchHz));
  const pitch = clamp01(1 - (semitones - 2) / 4);
  return 0.55 * timbre + 0.45 * pitch;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Autocorrelation pitch (60–400 Hz) of a voiced frame, or null. */
function pitchOf(f: Float32Array): number | null {
  const minLag = Math.floor(RATE / 400);
  const maxLag = Math.min(f.length - 1, Math.floor(RATE / 60));
  let e0 = 0;
  for (let i = 0; i < f.length; i++) e0 += f[i] * f[i];
  if (!e0) return null;
  let best = 0;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i + lag < f.length; i++) s += f[i] * f[i + lag];
    const r = s / e0;
    if (r > best) {
      best = r;
      bestLag = lag;
    }
  }
  return best > 0.45 && bestLag ? RATE / bestLag : null;
}

let _filters: Float64Array[] | null = null;
function melFilters(): Float64Array[] {
  if (_filters) return _filters;
  const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
  const hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
  const lo = mel(80);
  const hi = mel(7600);
  const points = Array.from({ length: MELS + 2 }, (_, i) => Math.floor(((NFFT + 1) * hz(lo + ((hi - lo) * i) / (MELS + 1))) / RATE));
  _filters = Array.from({ length: MELS }, (_, m) => {
    const w = new Float64Array(NFFT / 2 + 1);
    const [l, c, r] = [points[m], points[m + 1], points[m + 2]];
    for (let i = l; i < c; i++) w[i] = (i - l) / Math.max(1, c - l);
    for (let i = c; i <= r && i < w.length; i++) w[i] = (r - i) / Math.max(1, r - c);
    return w;
  });
  return _filters;
}

function hamming(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const ai = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j + len / 2] = re[i + j] - ar;
        im[i + j + len / 2] = im[i + j] - ai;
        re[i + j] += ar;
        im[i + j] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}
