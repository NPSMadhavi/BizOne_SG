import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle, AudioLines, Bot, Check, Mic, Play, RotateCcw, Save, ShieldCheck, Square, Trash2, UserRound, X,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import {
  displayWakeWord, setAssistantIdentity, type VoiceAccessMode,
} from "@/lib/assistant-identity";
import { recordVoiceSample } from "@/lib/voice-sample";
import { compareVoices } from "@/lib/voice-match";
import { holdMicrophone } from "@/lib/veda-voice-runtime";
import { parseVoiceId } from "@/lib/veda-voice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventoryOutlineButtonClass,
} from "@/pages/inventory/inventory-page-ui";

const aiFieldLabelClass = "text-[13px] font-semibold text-[#334155]";

type Speaker = { id: number; userId: number; displayName: string; model: string; status: string };
type StoredVoice = { userId: number; displayName: string; samples: number; recordedAt: string; enrolled: boolean };
/** One row per person: stored samples and/or a learnt voice. */
type VoiceRow = { userId: number; displayName: string; samples: number; enrolled: boolean };

/** A voice the assistant can speak in, as the TTS service lists it. */
type SpeakingVoiceOption = { voiceId: string; languageCode: string; gender: string; displayName: string; engine: string };

type StepStatus = "empty" | "recording" | "checking" | "review" | "confirmed";
type VoiceStep = {
  status: StepStatus;
  wav?: string;
  samples?: Float32Array;
  /** 0–100 likeness to the previous recording (steps 2 and 3). */
  score?: number;
  match?: boolean;
  method?: "server" | "device";
  /** Saved earlier on the server: playable, but not re-checked. */
  stored?: boolean;
};

const EMPTY = {
  agentName: "Veda",
  wakeWord: "Hey Veda",
  aliases: "",
  speakingVoice: "default",
  voiceAccessMode: "standard" as VoiceAccessMode,
  continuousListening: true,
  allowInterruptions: true,
};

/** Seconds per recording. The same sentence each time makes the three easy to compare. */
const SAMPLE_SECONDS = 3;
/** Voice Match: the three recordings teach the assistant this user's voice. */
const SHOW_VOICE_RECORDING = true;
const EMPTY_STEPS: VoiceStep[] = [{ status: "empty" }, { status: "empty" }, { status: "empty" }];

const STEP_LOOK = [
  { label: "First Voice", ring: "border-emerald-300 bg-emerald-50", icon: "text-teal-700", glow: "rgba(16,185,129,0.35)" },
  { label: "Second Voice", ring: "border-sky-300 bg-sky-50", icon: "text-blue-600", glow: "rgba(59,130,246,0.35)" },
  { label: "Third Voice", ring: "border-violet-300 bg-violet-50", icon: "text-violet-600", glow: "rgba(139,92,246,0.35)" },
];

/** The company's assistant: name, wake word, and the user's three matching voice recordings. */
export function AiAssistantSettings() {
  const { isAdmin, user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);
  const [voices, setVoices] = useState<VoiceRow[]>([]);
  const [engineReady, setEngineReady] = useState<boolean | null>(null);
  const [settingsUnavailable, setSettingsUnavailable] = useState(false);
  const [steps, setSteps] = useState<VoiceStep[]>(EMPTY_STEPS);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [savingVoice, setSavingVoice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [speakingVoices, setSpeakingVoices] = useState<SpeakingVoiceOption[]>([]);
  const [previewing, setPreviewing] = useState<string | null>(null);
  // Voice Match for the signed-in user: learnt voiceprint, and how strict the check is.
  const [myVoiceEnrolled, setMyVoiceEnrolled] = useState(false);
  const [strictness, setStrictness] = useState<"standard" | "strict">("standard");
  const [savingStrictness, setSavingStrictness] = useState(false);
  const [resetting, setResetting] = useState(false);
  const playing = useRef<HTMLAudioElement | null>(null);

  async function load() {
    const res = await fetch("/api/ai-assistant", { credentials: "include" });
    if (!res.ok) return;
    const data = await res.json();
    setSettingsUnavailable(data.settingsUnavailable === true);
    const agentName = data.agentName || "Veda";
    const next = {
      agentName,
      wakeWord: displayWakeWord({ ...data, agentName }),
      aliases: (data.aliases || []).join(", "),
      speakingVoice: data.speakingVoice || "default",
      voiceAccessMode: (data.voiceAccessMode || "standard") as VoiceAccessMode,
      continuousListening: data.continuousListening !== false,
      allowInterruptions: data.allowInterruptions !== false,
    };
    setForm(next);
    setSaved(next);
    setSpeakingVoices(Array.isArray(data.speakingVoices) ? data.speakingVoices : []);
    const rows = new Map<number, VoiceRow>();
    for (const v of (data.voices || []) as StoredVoice[]) {
      rows.set(v.userId, { userId: v.userId, displayName: v.displayName, samples: v.samples, enrolled: v.enrolled });
    }
    for (const s of (data.speakers || []) as Speaker[]) {
      const row = rows.get(s.userId);
      if (row) row.enrolled = true;
      else rows.set(s.userId, { userId: s.userId, displayName: s.displayName, samples: 0, enrolled: true });
    }
    const list = [...rows.values()];
    setVoices(list);
    setEngineReady(data.voiceEngineReady !== false);
    setMyVoiceEnrolled(data.myVoiceEnrolled === true);
    setStrictness(data.voiceMatchStrictness === "strict" ? "strict" : "standard");
    setAssistantIdentity(data);
    // A voice already on file shows as three finished steps.
    const mine = list.find((row) => row.userId === user?.id);
    setSteps((current) => {
      if (current.some((s) => s.status !== "empty" && !s.stored)) return current;
      // Samples are dropped once the voice is learnt, so a learnt voice counts as recorded too.
      return mine && (mine.samples >= 3 || mine.enrolled)
        ? [0, 1, 2].map(() => ({ status: "confirmed" as const, stored: true, match: true }))
        : EMPTY_STEPS;
    });
  }

  useEffect(() => { void load(); }, [user?.id]);
  // Leaving the page never keeps the assistant's microphone switched off.
  useEffect(() => () => { holdMicrophone(false); playing.current?.pause(); }, []);


  const name = form.agentName.trim() || "Veda";
  const phrase = `${form.wakeWord.trim() || `Hey ${name}`}, open today's invoices.`;
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const recordingIndex = steps.findIndex((s) => s.status === "recording");
  const checking = steps.some((s) => s.status === "checking");
  const activeIndex = steps.findIndex((s) => s.status !== "confirmed");
  const allConfirmed = activeIndex === -1;
  const allStored = steps.every((s) => s.stored);
  const learning = allConfirmed && allStored && !myVoiceEnrolled;

  // Saved but not learnt yet: the server learns stored samples as soon as voice recognition
  // answers (on each settings load), so check back until the badge can say Voice Match is on.
  useEffect(() => {
    if (!learning) return;
    const timer = setInterval(() => { void loadVoicesOnly(); }, 10_000);
    return () => clearInterval(timer);
  }, [learning]);
  const busy = recordingIndex >= 0 || checking || saving || savingVoice || resetting;

  // English voices from the TTS service, female first. "default"/"female"/"male" (older saves)
  // show as the first voice of that gender.
  // Only ids the server accepts (language-REGION-gender[-name]); other ids could not be saved.
  const voiceOptions = speakingVoices
    .filter((v) => v.voiceId !== "en-US-female-nicole") // removed voice, even if an old engine lists it
    .filter((v) => v.languageCode === "en" && parseVoiceId(v.voiceId)?.gender === v.gender)
    .sort((a, b) => (a.gender === b.gender ? 0 : a.gender === "female" ? -1 : 1));
  const chosenGender = form.speakingVoice === "male" || /-male(?:-|$)/.test(form.speakingVoice) ? "male" : "female";
  const selectedVoice = voiceOptions.some((v) => v.voiceId === form.speakingVoice)
    ? form.speakingVoice
    : voiceOptions.find((v) => v.gender === chosenGender)?.voiceId ?? "";

  function voiceLabel(v: SpeakingVoiceOption) {
    const engine = v.engine ? new RegExp(`^${v.engine.replace(/[^\w]/g, "")}\\s+`, "i") : null;
    const plain = v.displayName.replace(/\s*\([^)]*\)\s*$/, "");
    return (engine ? plain.replace(engine, "") : plain) || v.voiceId;
  }

  /** Play a short sentence in one voice (the same server route the assistant speaks through). */
  async function previewVoice(voiceId: string) {
    playing.current?.pause();
    if (previewing === voiceId) {
      setPreviewing(null);
      return;
    }
    setPreviewing(voiceId);
    try {
      const res = await fetch("/api/agent/speak", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: `Hi, I'm ${name}. How can I help you today?`, language: "en", voice: voiceId }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok || !data?.audio) throw new Error(data?.message || "No audio");
      const audio = new Audio(`data:${data.mimeType || "audio/wav"};base64,${data.audio}`);
      playing.current = audio;
      audio.onended = () => setPreviewing((p) => (p === voiceId ? null : p));
      await audio.play();
    } catch {
      setPreviewing(null);
      toast({ title: "Can't play this voice", description: "The voice service didn't answer. Try again in a moment.", variant: "destructive" });
    }
  }

  function patchStep(i: number, patch: Partial<VoiceStep>) {
    setSteps((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  }

  /** Renaming the assistant moves a default wake word along with it ("Hey Veda" → "Hey Nova"). */
  function setAgentName(agentName: string) {
    setForm((f) => {
      const wasDefault = !f.wakeWord.trim() || f.wakeWord.trim().toLowerCase() === `hey ${f.agentName.trim()}`.toLowerCase();
      return { ...f, agentName, wakeWord: wasDefault ? `Hey ${agentName.trim() || "Veda"}` : f.wakeWord };
    });
  }

  function play(wavBase64: string) {
    playing.current?.pause();
    const audio = new Audio(`data:audio/wav;base64,${wavBase64}`);
    playing.current = audio;
    void audio.play().catch(() => toast({ title: "Could not play the recording", variant: "destructive" }));
  }

  async function playStep(i: number) {
    const step = steps[i];
    if (step.wav) return play(step.wav);
    const res = await fetch(`/api/ai-assistant/samples/${i + 1}`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.wavBase64) play(data.wavBase64);
    else toast({ title: "No stored recording", description: data.error || "", variant: "destructive" });
  }

  async function recordStep(i: number) {
    // Every step after the first is checked against the one before it.
    const reference = i > 0 ? steps[i - 1] : null;
    if (reference && !reference.wav) {
      toast({ title: "Record the first voice again", description: "Your saved voice can't be compared, so start from the first recording." });
      return;
    }
    // Recording again from an earlier step clears the later ones: they must match the new take.
    setSteps((list) => list.map((s, j) => (j === i ? { status: "recording" } : j > i ? { status: "empty" } : s)));
    setElapsed(0);
    // The assistant must not hear (or answer) the recording.
    holdMicrophone(true);
    let clip: Awaited<ReturnType<typeof recordVoiceSample>>;
    try {
      clip = await recordVoiceSample(SAMPLE_SECONDS, (time, rms) => {
        setElapsed(time);
        setLevel(Math.min(100, rms * 400));
      }, 2.5);
    } catch (err: any) {
      patchStep(i, { status: "empty" });
      toast({ title: `${STEP_LOOK[i].label} was not recorded`, description: err.message, variant: "destructive" });
      return;
    } finally {
      setLevel(0);
      holdMicrophone(false);
    }
    if (!reference) {
      patchStep(i, { status: "review", wav: clip.wavBase64, samples: clip.samples, match: true, score: undefined });
      return;
    }
    patchStep(i, { status: "checking", wav: clip.wavBase64, samples: clip.samples });
    const result = await compareVoices(
      { wavBase64: reference.wav!, samples: reference.samples },
      { wavBase64: clip.wavBase64, samples: clip.samples },
    );
    patchStep(i, { status: "review", score: result.score, match: result.match, method: result.method });
  }

  async function confirmStep(i: number) {
    const step = steps[i];
    if (!step.wav || !step.match) return;
    const next = steps.map((s, j) => (j === i ? { ...s, status: "confirmed" as const } : s));
    setSteps(next);
    if (i === 2) await saveVoice(next);
  }

  function putConfig(cfg: typeof form) {
    return fetch("/api/ai-assistant", {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...cfg,
        // "Hey <name>" is the default: store it as such so a later rename carries it along.
        wakeWord: cfg.wakeWord.trim().toLowerCase() === `hey ${cfg.agentName.trim()}`.toLowerCase() ? "" : cfg.wakeWord.trim(),
        aliases: cfg.aliases.split(",").map((item) => item.trim()).filter(Boolean),
      }),
    });
  }

  /** The third confirmation stores all three recordings straight away. */
  async function saveVoice(list: VoiceStep[]) {
    const samples = list.map((s) => s.wav).filter(Boolean) as string[];
    if (samples.length !== 3) return;
    setSavingVoice(true);
    try {
      const res = await fetch("/api/ai-assistant/samples", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: user?.username || "Authorized Voice", samples }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ title: "Your voice was not saved", description: data.error || "Please try again.", variant: "destructive" });
        setSteps((s) => s.map((step, j) => (j === 2 ? { ...step, status: "review" } : step)));
        return;
      }
      toast({ title: "Voice saved", description: data.message || "Your voice is saved." });
      setSteps((s) => s.map((step) => ({ ...step, stored: true })));
      await loadVoicesOnly();
    } finally {
      setSavingVoice(false);
    }
  }

  async function loadVoicesOnly() {
    const res = await fetch("/api/ai-assistant", { credentials: "include" });
    if (!res.ok) return;
    const data = await res.json();
    const rows = new Map<number, VoiceRow>();
    for (const v of (data.voices || []) as StoredVoice[]) rows.set(v.userId, { ...v });
    for (const s of (data.speakers || []) as Speaker[]) {
      const row = rows.get(s.userId);
      if (row) row.enrolled = true;
      else rows.set(s.userId, { userId: s.userId, displayName: s.displayName, samples: 0, enrolled: true });
    }
    setVoices([...rows.values()]);
    setEngineReady(data.voiceEngineReady !== false);
    setMyVoiceEnrolled(data.myVoiceEnrolled === true);
    setStrictness(data.voiceMatchStrictness === "strict" ? "strict" : "standard");
    setAssistantIdentity(data);
  }

  /** Remove this user's voice: samples and voiceprint. Voice Match is off until they record again. */
  async function resetVoice() {
    if (!user?.id) return;
    if (!window.confirm(`Delete your recorded voice? ${name} will take any voice again until you record it once more.`)) return;
    setResetting(true);
    try {
      const res = await fetch(`/api/ai-assistant/voices/${user.id}`, { method: "DELETE", credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 404) {
        toast({ title: "Your voice was not removed", description: data.error || "Please try again.", variant: "destructive" });
        return;
      }
      setSteps(EMPTY_STEPS);
      toast({ title: "Voice removed", description: `${name} takes any voice again until you record yours.` });
      await loadVoicesOnly();
    } finally {
      setResetting(false);
    }
  }

  async function chooseStrictness(next: "standard" | "strict") {
    if (next === strictness || savingStrictness) return;
    setSavingStrictness(true);
    try {
      const res = await fetch("/api/ai-assistant/voice-match", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ strictness: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ title: "Not saved", description: data.error || "Please try again.", variant: "destructive" });
        return;
      }
      setStrictness(next);
      await loadVoicesOnly(); // the live voice check picks the new setting up at once
    } finally {
      setSavingStrictness(false);
    }
  }

  async function saveAll() {
    setSaving(true);
    const done: string[] = [];
    const problems: string[] = [];
    try {
      if (isAdmin) {
        const put = putConfig;
        const res = await put(form);
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setAssistantIdentity(data);
          done.push(`${data.agentName} settings saved`);
        } else {
          problems.push(data.error || "Settings could not be saved.");
        }
      }
      await load();
      if (problems.length) {
        toast({
          title: done.length ? "Partly saved" : "Not saved",
          description: [done.length ? `Saved: ${done.join(", ")}.` : "", ...problems].filter(Boolean).join(" "),
          variant: "destructive",
        });
      } else if (done.length) {
        toast({ title: "Saved", description: `${done.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) });
      }
    } finally {
      setSaving(false);
    }
  }

  const statusPill = (() => {
    if (savingVoice) return { tone: "progress", text: "Saving your voice…" };
    if (recordingIndex >= 0) return { tone: "live", text: `Recording ${STEP_LOOK[recordingIndex].label.toLowerCase()} · ${Math.max(0, SAMPLE_SECONDS - elapsed).toFixed(0)}s left` };
    if (checking) return { tone: "progress", text: "Checking that the voices match…" };
    if (allConfirmed && allStored && myVoiceEnrolled) return { tone: "done", text: `Voice Match active — ${name} responds only to your voice` };
    if (learning) {
      return engineReady === false
        ? { tone: "warn", text: "Saved — voice recognition server not reachable yet" }
        : { tone: "progress", text: "Saved — learning your voice…" };
    }
    if (allConfirmed) return { tone: "progress", text: "Saving your voice…" };
    const step = steps[activeIndex];
    if (step.status === "review" && step.match === false) return { tone: "warn", text: "Voices don't match — re-record" };
    if (step.status === "review") return { tone: "progress", text: `Listen back, then confirm the ${STEP_LOOK[activeIndex].label.toLowerCase()}` };
    return { tone: "idle", text: `Step ${activeIndex + 1} of 3 · Record the ${STEP_LOOK[activeIndex].label.toLowerCase()}` };
  })();

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      {/* soft corner wash, as in the design */}
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-96 rounded-full bg-gradient-to-bl from-teal-200/50 via-cyan-100/40 to-transparent blur-2xl" />

      <div className="relative space-y-7 p-6 sm:p-8">
        {/* ── Header ── */}
        <div className="flex items-center gap-5">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-blue-50 ring-1 ring-blue-100">
            <Bot className="h-8 w-8 text-blue-600" />
          </div>
          <div className="h-12 w-px bg-blue-200" />
          <div>
            <h2 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">AI Assistant</h2>
            <p className="mt-1 text-sm text-[#6B7280]">Configure your AI assistant's name, wake word and voice</p>
          </div>
        </div>

        {settingsUnavailable && (
          <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Assistant settings are temporarily unavailable. Reload this page to try again.</span>
          </div>
        )}

        {/* ── Name and wake word ── */}
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-12">
          <div className="space-y-2">
            <Label htmlFor="ai-agent-name" className={aiFieldLabelClass}>AI Agent Name</Label>
            <Input
              id="ai-agent-name"
              className={inventoryFieldClass}
              value={form.agentName}
              disabled={!isAdmin}
              onChange={(e) => setAgentName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ai-wake-word" className={aiFieldLabelClass}>Wake Word</Label>
            <Input
              id="ai-wake-word"
              className={inventoryFieldClass}
              value={form.wakeWord}
              placeholder={`Hey ${name}`}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, wakeWord: e.target.value })}
            />
          </div>
        </div>
        {!isAdmin && <p className="-mt-4 text-xs text-slate-500">Only a company administrator can change the name, wake word and voice.</p>}

        {/* ── Speaking voice ── */}
        <section className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/70 via-white to-violet-50/60 p-5 sm:p-7">
          <div className="flex items-start gap-4">
            <AudioLines className="mt-0.5 h-8 w-8 shrink-0 text-sky-600" />
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Speaking Voice</h3>
              <p className="text-sm text-slate-600">Choose how {name} sounds. Press play to hear a voice before you save.</p>
            </div>
          </div>
          {voiceOptions.length === 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <p className="text-sm text-slate-600">The voice service isn't answering, so only the voice type can be chosen now.</p>
              {(["female", "male"] as const).map((g) => (
                <Button
                  key={g}
                  type="button"
                  size="sm"
                  variant={chosenGender === g ? "default" : "outline"}
                  disabled={!isAdmin || busy}
                  onClick={() => setForm({ ...form, speakingVoice: g })}
                >
                  {g === "female" ? "Female" : "Male"}
                </Button>
              ))}
            </div>
          ) : (
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              {(["female", "male"] as const).map((g) => {
                const list = voiceOptions.filter((v) => v.gender === g);
                if (!list.length) return null;
                return (
                  <div key={g} className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{g === "female" ? "Female" : "Male"}</p>
                    <div role="radiogroup" aria-label={`${g} voices`} className="space-y-2">
                      {list.map((v) => {
                        const selected = v.voiceId === selectedVoice;
                        return (
                          <div
                            key={v.voiceId}
                            className={cn(
                              "flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors",
                              selected ? "border-sky-400 bg-sky-50 ring-1 ring-sky-300" : "border-slate-200 bg-white/80",
                            )}
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={!isAdmin || busy}
                              className="flex flex-1 items-center gap-3 text-left disabled:cursor-default"
                              onClick={() => setForm({ ...form, speakingVoice: v.voiceId })}
                            >
                              <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", selected ? "border-sky-600" : "border-slate-300")}>
                                {selected && <span className="h-2 w-2 rounded-full bg-sky-600" />}
                              </span>
                              <span className="text-sm font-medium text-slate-800">{voiceLabel(v)}</span>
                              {selected && <Check className="h-3.5 w-3.5 text-sky-600" />}
                            </button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 rounded-full px-2.5"
                              aria-label={`${previewing === v.voiceId ? "Stop" : "Play"} ${voiceLabel(v)}`}
                              onClick={() => void previewVoice(v.voiceId)}
                            >
                              {previewing === v.voiceId ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ── Voice recording: Voice Match enrolment ── */}
        {SHOW_VOICE_RECORDING && (
        <section className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/70 via-white to-sky-50/70 p-5 sm:p-7">
          <div className="flex items-start gap-4">
            <AudioLines className="mt-0.5 h-8 w-8 shrink-0 text-teal-600" />
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Voice Recording</h3>
              <p className="text-sm text-slate-600">
                Record 3 samples of your voice saying your wake word so {name} recognizes only you.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Once your voice is learnt, {name} ignores other voices in the room for your voice commands.
                Typing in the chat always works.
              </p>
            </div>
          </div>

          {engineReady === false && (
            <div className="mt-4 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                The server's voice recognition isn't running, so recordings are compared on this device. They are saved
                and learnt as soon as the service runs.
              </span>
            </div>
          )}

          {!allConfirmed && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-center">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Read this aloud each time</p>
              <p className="mt-1 text-base text-slate-800">“{phrase}”</p>
            </div>
          )}

          {/* steps with connectors */}
          <div className="mt-7 flex items-start justify-center">
            {steps.map((step, i) => (
              <div key={i} className="contents">
                {i > 0 && <Connector index={i} done={steps[i - 1].status === "confirmed"} />}
                <StepNode
                  index={i}
                  step={step}
                  active={i === activeIndex}
                  locked={i > 0 && steps[i - 1].status !== "confirmed"}
                  level={i === recordingIndex ? level : 0}
                  busy={busy}
                  onRecord={() => void recordStep(i)}
                  onPlay={() => void playStep(i)}
                  onConfirm={() => void confirmStep(i)}
                />
              </div>
            ))}
          </div>

          <div className="mt-7 flex flex-col items-center gap-3">
            <StatusPill tone={statusPill.tone} text={statusPill.text} />
            {allConfirmed && !busy && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" variant="ghost" size="sm" className="text-slate-500" onClick={() => setSteps(EMPTY_STEPS)}>
                  <RotateCcw className="mr-1 h-3.5 w-3.5" /> Re-record
                </Button>
                {allStored && (
                  <Button type="button" variant="ghost" size="sm" className="text-rose-600 hover:text-rose-700" onClick={() => void resetVoice()}>
                    <Trash2 className="mr-1 h-3.5 w-3.5" /> Reset voice
                  </Button>
                )}
              </div>
            )}
            {myVoiceEnrolled && (
              <div className="mt-2 w-full max-w-md rounded-xl border border-slate-200 bg-white/80 p-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-teal-600" /> Voice Match
                </div>
                <div role="radiogroup" aria-label="Voice Match strictness" className="mt-2 grid grid-cols-2 gap-2">
                  {(["standard", "strict"] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={strictness === option}
                      disabled={savingStrictness || busy}
                      onClick={() => void chooseStrictness(option)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                        strictness === option ? "border-teal-400 bg-teal-50 text-teal-900" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      <span className="block text-sm font-medium">{option === "standard" ? "Standard" : "Strict"}</span>
                      {option === "standard"
                        ? "Ignores other voices. If your voice can't be checked, the command still runs."
                        : "Needs a closer match, and pauses voice commands when your voice can't be checked."}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {allConfirmed && allStored && (
              <p className="text-xs text-slate-500">
                {myVoiceEnrolled
                  ? `Other voices in the room are ignored for your voice commands. Typing always works.`
                  : `Voice commands work as usual meanwhile. ${name} learns your voice automatically once the server's voice recognition answers.`}
              </p>
            )}
          </div>
        </section>
        )}

        {/* ── Save ── */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={busy || settingsUnavailable}
            onClick={() => void saveAll()}
            className={cn("gap-2", inventoryCreateButtonClass)}
            style={inventoryCreateButtonStyle}
          >
            <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save"}
          </Button>
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className={inventoryOutlineButtonClass}
              onClick={() => setForm((f) => ({ ...f, agentName: EMPTY.agentName, wakeWord: EMPTY.wakeWord }))}
            >
              <RotateCcw className="h-4 w-4" /> Restore Defaults
            </Button>
          )}
          {dirty && !saving && <span className="text-xs text-slate-500">Unsaved changes</span>}
        </div>
      </div>
    </div>
  );
}

function StepNode(props: {
  index: number;
  step: VoiceStep;
  active: boolean;
  locked: boolean;
  level: number;
  busy: boolean;
  onRecord: () => void;
  onPlay: () => void;
  onConfirm: () => void;
}) {
  const { index, step, active, locked, level, busy } = props;
  const look = STEP_LOOK[index];
  const recording = step.status === "recording";
  const mismatch = step.status === "review" && step.match === false;
  const Icon = index === 0 ? UserRound : AudioLines;
  const canRecord = !locked && !busy;

  return (
    <div className="flex w-40 shrink-0 flex-col items-center text-center sm:w-48">
      <button
        type="button"
        aria-label={`${step.status === "empty" ? "Record" : "Re-record"} ${look.label}`}
        disabled={!canRecord || step.status === "checking"}
        onClick={props.onRecord}
        className={cn(
          "relative flex h-24 w-24 items-center justify-center rounded-full border-2 transition-all sm:h-28 sm:w-28",
          look.ring,
          locked && "opacity-45 grayscale",
          active && !recording && step.status === "empty" && "ring-4 ring-offset-2 ring-offset-transparent ring-teal-200/70 animate-pulse",
          mismatch && "border-rose-300 bg-rose-50",
          canRecord ? "cursor-pointer hover:scale-[1.03]" : "cursor-default",
        )}
        style={recording ? { boxShadow: `0 0 0 ${4 + level / 6}px ${look.glow}` } : undefined}
      >
        {recording ? <Square className="h-7 w-7 fill-rose-500 text-rose-500" /> : <Icon className={cn("h-10 w-10 sm:h-12 sm:w-12", look.icon)} strokeWidth={2.2} />}
        {step.status === "confirmed" && (
          <span className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-green-600 shadow">
            <Check className="h-5 w-5 text-white" strokeWidth={3} />
          </span>
        )}
        {mismatch && (
          <span className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-rose-500 shadow">
            <X className="h-5 w-5 text-white" strokeWidth={3} />
          </span>
        )}
      </button>
      <p className="mt-3 text-base font-semibold text-slate-900">{look.label}</p>

      <div className="mt-2 flex min-h-[64px] flex-col items-center gap-1.5">
        {step.status === "empty" && !locked && (
          <Button type="button" size="sm" className="h-8 rounded-full px-4" disabled={busy} onClick={props.onRecord}>
            <Mic className="mr-1 h-3.5 w-3.5" /> Record
          </Button>
        )}
        {step.status === "empty" && locked && (
          <span className="text-xs text-slate-400">{index === 1 ? "After the first voice" : "After the second voice"}</span>
        )}
        {recording && (
          <>
            <span className="text-xs font-medium text-rose-600">Recording… keep reading</span>
            {/* live microphone level */}
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-rose-100" aria-label="Microphone level">
              <div className="h-full rounded-full bg-rose-500 transition-[width] duration-75" style={{ width: `${Math.max(4, Math.min(100, level))}%` }} />
            </div>
          </>
        )}
        {step.status === "checking" && <span className="text-xs text-slate-500">Comparing voices…</span>}
        {step.status === "review" && (
          <>
            {index > 0 && (
              <span className={cn("text-xs font-medium", step.match ? "text-green-700" : "text-rose-600")}>
                {step.match ? `Matches · ${step.score}%` : `Doesn't match · ${step.score}%`}
              </span>
            )}
            <div className="flex flex-wrap justify-center gap-1">
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={props.onPlay} title="Play">
                <Play className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-2.5" disabled={busy} onClick={props.onRecord}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" /> Re-record
              </Button>
              <Button type="button" size="sm" className="h-7 rounded-full bg-green-600 px-2.5 hover:bg-green-700" disabled={busy || !step.match} onClick={props.onConfirm}>
                <Check className="mr-1 h-3.5 w-3.5" /> Confirm
              </Button>
            </div>
          </>
        )}
        {step.status === "confirmed" && (
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-slate-500" onClick={props.onPlay}>
            <Play className="mr-1 h-3.5 w-3.5" /> Play
          </Button>
        )}
      </div>
    </div>
  );
}

/** Wavy gradient line between two steps; fades when the earlier step isn't confirmed yet. */
function Connector({ index, done }: { index: number; done: boolean }) {
  const id = `ai-voice-link-${index}`;
  const [from, to] = index === 1 ? ["#4ade80", "#38bdf8"] : ["#22d3ee", "#818cf8"];
  return (
    <svg
      aria-hidden
      viewBox="0 0 200 40"
      preserveAspectRatio="none"
      className={cn("mt-10 h-8 min-w-[40px] flex-1 transition-opacity sm:mt-12", done ? "opacity-100" : "opacity-30")}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </linearGradient>
      </defs>
      <path d="M0 26 C 40 34, 60 30, 100 20 S 160 6, 200 12" fill="none" stroke={`url(#${id})`} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

function StatusPill({ tone, text }: { tone: string; text: string }): ReactNode {
  const styles: Record<string, string> = {
    done: "bg-green-100 text-green-800",
    live: "bg-rose-50 text-rose-700",
    warn: "bg-amber-50 text-amber-800",
    progress: "bg-sky-50 text-sky-800",
    idle: "bg-slate-100 text-slate-700",
  };
  const dot: Record<string, string> = {
    done: "bg-green-600",
    live: "bg-rose-500 animate-pulse",
    warn: "bg-amber-500",
    progress: "bg-sky-500 animate-pulse",
    idle: "bg-slate-400",
  };
  return (
    <div className={cn("flex items-center gap-3 rounded-full px-6 py-3 text-base font-medium", styles[tone])}>
      <span className={cn("h-2.5 w-2.5 rounded-full", dot[tone])} />
      {text}
      {tone === "done" && (
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-green-600">
          <Check className="h-4 w-4 text-white" strokeWidth={3} />
        </span>
      )}
    </div>
  );
}
