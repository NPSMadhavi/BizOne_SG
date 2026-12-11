export function encodeWavBase64(samples: Float32Array, sampleRate: number): string {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  new Int16Array(buffer, 44).set(pcm);
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function sampleRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export async function recordVoiceSample(
  seconds: number,
  onTick?: (elapsed: number, level: number) => void,
  minSeconds = 8,
): Promise<{
  samples: Float32Array;
  wavBase64: string;
  duration: number;
  rms: number;
}> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record audio.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err: any) {
    throw new Error(err?.name === "NotAllowedError"
      ? "Microphone permission is blocked. Allow the microphone for this site and try again."
      : "No microphone found. Connect a microphone and try again.");
  }
  // The device's own rate (forcing 16 kHz fails in some browsers); converted to 16 kHz below.
  const ctx = new AudioContext();
  const chunks: Float32Array[] = [];
  try {
    // Samples 2 and 3 start without a click: a new AudioContext then begins "suspended" and
    // records nothing unless resumed.
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);
    const started = performance.now();
    processor.onaudioprocess = (event) => {
      const data = event.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(data));
      onTick?.((performance.now() - started) / 1000, sampleRms(data));
    };
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    processor.onaudioprocess = null;
    processor.disconnect();
    source.disconnect();
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
  const rate = ctx.sampleRate;
  await ctx.close().catch(() => undefined);
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const raw = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    raw.set(chunk, offset);
    offset += chunk.length;
  }
  const samples = toRate16k(raw, rate);
  const duration = samples.length / 16000;
  const rms = sampleRms(samples);
  if (duration < minSeconds) {
    throw new Error(length === 0
      ? "The microphone sent no audio. Check that no other app is using it, then try again."
      : "Recording is too short.");
  }
  // Judge loudness on the speaking parts only: pauses in a 12 s sample pull the average down.
  if (speechLevel(samples) < 0.01) throw new Error("Recording is silent. Speak closer to the microphone.");
  return { samples, wavBase64: encodeWavBase64(samples, 16000), duration, rms };
}

/** Average-free resample to 16 kHz (box filter + linear pick: fine for speech). */
function toRate16k(x: Float32Array, rate: number): Float32Array {
  if (!rate || rate === 16000) return x;
  const ratio = rate / 16000;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(x.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += x[j];
    out[i] = sum / (end - start);
  }
  return out;
}

/**
 * How loud the person spoke, ignoring pauses: RMS of the loudest 50 ms blocks, about half a
 * second of them (at most a fifth of the clip). The ring holds 8 s; its loudest fifth (1.6 s) was
 * mostly silence around a short command, so normal speech measured as "silent" and only a raised
 * voice got through the Voice Match check.
 */
export function speechLevel(x: Float32Array, rate = 16000): number {
  const block = Math.max(1, Math.floor(rate * 0.05));
  const levels: number[] = [];
  for (let i = 0; i + block <= x.length; i += block) levels.push(sampleRms(x.subarray(i, i + block)));
  if (!levels.length) return sampleRms(x);
  levels.sort((a, b) => b - a);
  const take = Math.max(1, Math.min(10, Math.floor(levels.length * 0.2)));
  const top = levels.slice(0, take);
  return top.reduce((a, b) => a + b, 0) / top.length;
}

/** Below this the buffer holds no speech worth checking. Normal speech is ~0.01 and up. */
export const MIN_SPEECH_LEVEL = 0.0015;

let ringChunks: Float32Array[] = [];
let ringSamples = 0;
let ringProcessor: ScriptProcessorNode | null = null;
let ringSource: MediaStreamAudioSourceNode | null = null;
let ringCtx: AudioContext | null = null;
let ringStream: MediaStream | null = null;
let ringRate = 16000;
/**
 * Seconds of microphone audio kept. The voice check runs only once the words are transcribed
 * (end-of-speech pause, upload, transcription): with 4 s kept, most of it was the silence after
 * the command, and a short "yes" or "save" was refused as "didn't catch enough of your voice".
 */
const RING_SECONDS = 8;

/** Keep the last few seconds of microphone audio while voice listening is on. */
export function startVoiceRing(): void {
  if (ringProcessor || typeof navigator === "undefined" || !navigator.mediaDevices) return;
  // Echo cancellation on: a command said over her replies is checked without her own voice in it.
  void navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  }).then((stream) => {
    if (ringProcessor) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    ringStream = stream;
    ringCtx = new AudioContext();
    ringRate = ringCtx.sampleRate || 16000;
    if (ringCtx.state === "suspended") void ringCtx.resume().catch(() => undefined);
    ringSource = ringCtx.createMediaStreamSource(stream);
    ringProcessor = ringCtx.createScriptProcessor(4096, 1, 1);
    ringProcessor.onaudioprocess = (event) => {
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      ringChunks.push(data);
      ringSamples += data.length;
      while (ringSamples > ringRate * RING_SECONDS && ringChunks.length > 1) {
        ringSamples -= ringChunks[0].length;
        ringChunks.shift();
      }
    };
    const mute = ringCtx.createGain();
    mute.gain.value = 0;
    ringSource.connect(ringProcessor);
    ringProcessor.connect(mute);
    mute.connect(ringCtx.destination);
  }).catch(() => undefined);
}

export function stopVoiceRing(): void {
  try { ringProcessor?.disconnect(); } catch { /* ignore */ }
  try { ringSource?.disconnect(); } catch { /* ignore */ }
  ringStream?.getTracks().forEach((track) => track.stop());
  void ringCtx?.close();
  ringProcessor = null;
  ringSource = null;
  ringCtx = null;
  ringStream = null;
  ringChunks = [];
  ringSamples = 0;
}

/**
 * Only the speech in a clip (16 kHz): 50 ms blocks louder than a quarter of the speaker's level,
 * with a little padding, the last `maxSeconds` of them. The silence after a command (and the
 * pauses in it) is left out, so even a short command reaches the voice check as voice.
 * Too little speech in it: the whole clip, unchanged (the server then decides).
 */
export function voicedPart(clip: Float32Array, rate = 16000, maxSeconds = 4, minSeconds = 0.4): Float32Array {
  const block = Math.max(1, Math.floor(rate * 0.05));
  const n = Math.floor(clip.length / block);
  if (n === 0) return clip;
  const levels = Array.from({ length: n }, (_, i) => sampleRms(clip.subarray(i * block, (i + 1) * block)));
  const top = [...levels].sort((a, b) => b - a).slice(0, Math.max(1, Math.floor(n * 0.2)));
  const loud = top.reduce((a, b) => a + b, 0) / top.length;
  const threshold = Math.max(MIN_SPEECH_LEVEL, loud * 0.25);
  const keep = levels.map((l) => l >= threshold);
  // Pad each spoken stretch by 3 blocks (150 ms) so word edges are not cut.
  const padded = keep.map((_, i) => keep.slice(Math.max(0, i - 3), i + 4).some(Boolean));
  const chosen: number[] = [];
  for (let i = n - 1; i >= 0 && chosen.length * block < rate * maxSeconds; i--) if (padded[i]) chosen.unshift(i);
  if (chosen.length * block < rate * minSeconds) return clip;
  const out = new Float32Array(chosen.length * block);
  chosen.forEach((b, j) => out.set(clip.subarray(b * block, (b + 1) * block), j * block));
  return out;
}

export function recentWavBase64(seconds = 2.4): string | null {
  if (ringSamples < ringRate * 0.5) return null;
  const need = Math.min(ringSamples, Math.floor(ringRate * Math.max(seconds, RING_SECONDS)));
  const samples = new Float32Array(need);
  let filled = 0;
  for (let i = ringChunks.length - 1; i >= 0 && filled < need; i--) {
    const chunk = ringChunks[i];
    const take = Math.min(chunk.length, need - filled);
    samples.set(chunk.subarray(chunk.length - take), need - filled - take);
    filled += take;
  }
  const all = toRate16k(samples, ringRate);
  // Softer than the enrolment check: a quietly spoken command must still be checked.
  if (speechLevel(all) < MIN_SPEECH_LEVEL) return null;
  // The speech in the whole buffer (up to `seconds` of it), not the last seconds of silence.
  return encodeWavBase64(voicedPart(all, 16000, Math.max(seconds, 1.5)), 16000);
}

export async function captureVerifyClip(): Promise<string | null> {
  try {
    const clip = await recordVoiceSample(1.8, undefined, 1.2);
    return clip.wavBase64;
  } catch {
    return null;
  }
}
