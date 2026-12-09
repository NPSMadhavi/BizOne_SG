/**
 * VEDA_BRAIN=engine: the AI Agent Engine plans each turn; BizOne executes tools.
 *
 * The engine (Python, /api/v2/agent/runs) reads the conversation, decides which
 * tools to use, checks real results and decides what to do next. Every tool
 * still runs here, as the logged-in user, through the same executor, RBAC and
 * orchestrator checks as before. The engine never touches the database.
 *
 * A run can pause for the user (approval of a consequential action, or a
 * question). That pause is kept in the user's session, so their next message
 * continues the same run instead of starting over.
 *
 * Off unless VEDA_BRAIN=engine and AGENT_ENGINE_URL / AGENT_ENGINE_API_KEY are set.
 */
import {
  AgentEngineError,
  AgentRunConflict,
  continueAgentRun,
  isAgentEngineConfigured,
  type AgentRunView,
} from "./agent-engine-client.js";
import { getVedaRuntimeConfig } from "./veda-config.js";
import { vedaToolMeta } from "./veda-tool-registry.js";

type BrainMessageKey = "askFallback" | "tooManySteps" | "lostConnection" | "doneFallback" | "notChanged";

/** User-facing fallback wording lives in config/veda/agent-config.json ("brain.messages"). */
export function brainMessage(key: BrainMessageKey): string {
  return String(getVedaRuntimeConfig().brain?.messages?.[key] || "").trim();
}

/**
 * True when the reply says a change was made ("I've updated…", "it has been saved").
 * Used only when no change tool succeeded this turn, so the claim cannot be true.
 * The pattern is config "brain.changeClaimPattern"; without it this check is off.
 */
export function claimsChange(text: string): boolean {
  const pattern = String(getVedaRuntimeConfig().brain?.changeClaimPattern || "").trim();
  if (!pattern) return false;
  try {
    return new RegExp(pattern, "i").test(String(text || ""));
  } catch {
    return false;
  }
}

function phraseIn(text: string, phrases: string[]): boolean {
  return phrases.some((p) => {
    const w = String(p || "").trim().toLowerCase();
    if (!w) return false;
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    return new RegExp(`(?:^|[^a-z'])${esc}(?:$|[^a-z'])`, "i").test(text);
  });
}

/**
 * While a run waits for approval, turn a clear natural answer ("Yes, yes, bro, yes", "save this")
 * into a plain "yes" (or "no"), so the engine is not left guessing. Anything mixed or unclear
 * ("yes but change the code first") is passed through unchanged.
 * Word lists are config "brain.approvalWords" (yes / no / mixed); without them nothing changes.
 */
export function normalizeApprovalReply(message: string, pendingStatus: string | undefined): string {
  if (pendingStatus !== "awaiting_approval") return message;
  const words = getVedaRuntimeConfig().brain?.approvalWords;
  if (!words?.yes?.length && !words?.no?.length) return message;
  const t = String(message || "").toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  const maxWords = Number(words.maxWords) > 0 ? Number(words.maxWords) : Infinity;
  if (!t || t.split(" ").length > maxWords) return message;
  const yes = phraseIn(t, words.yes || []);
  const no = phraseIn(t, words.no || []);
  const mixed = phraseIn(t, words.mixed || []);
  if (yes && !no && !mixed) return "yes";
  if (no && !yes) return "no";
  return message;
}

function brainMaxRounds(): number {
  const n = Number(getVedaRuntimeConfig().brain?.maxToolRounds);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : 12;
}

export function vedaBrainEnabled(): boolean {
  return (process.env.VEDA_BRAIN || "").trim().toLowerCase() === "engine" && isAgentEngineConfigured();
}

/** Runs belong to one user in one company; the engine refuses to continue them for anyone else. */
export function brainOwner(companyId: number | string, userId: number | string): string {
  return `bizone:${companyId}:${userId}`;
}

/** Tools with their safety metadata. The engine strips x_veda before the model sees them. */
export function brainTools<T extends { function: { name: string } }>(tools: readonly T[]): Array<T & { x_veda: ReturnType<typeof vedaToolMeta> }> {
  return tools.map((t) => ({ ...t, x_veda: vedaToolMeta(t.function.name) }));
}

export type PendingBrainRun = { runId: string; pendingId: string; status: string; owner: string; at: number };

// Shorter than the engine's run lifetime (AGENT_RUN_TTL_SEC, 30 min by default).
const PENDING_TTL_MS = 25 * 60_000;
const SESSION_KEY = "vedaBrainPending";

export function takePendingBrainRun(session: any, owner: string): PendingBrainRun | null {
  const p = session?.[SESSION_KEY] as PendingBrainRun | undefined;
  if (session) delete session[SESSION_KEY];
  if (!p || p.owner !== owner || Date.now() - Number(p.at || 0) > PENDING_TTL_MS) return null;
  return p;
}

export function savePendingBrainRun(session: any, pending: PendingBrainRun): void {
  if (session) session[SESSION_KEY] = pending;
}

export type BrainToolCall = { id: string; name: string; arguments: Record<string, unknown>; approved: boolean };
export type BrainExecutor = (call: BrainToolCall) => Promise<{ ok: boolean; content: unknown }>;

export type BrainOutcome =
  | { kind: "answer"; status: string; text: string; view: AgentRunView }
  | { kind: "ask"; status: string; text: string; pending: PendingBrainRun; view: AgentRunView };

type ContinueFn = typeof continueAgentRun;

/**
 * One chat turn: continue the user's paused run with what they just said, or
 * start a new one; execute every tool the engine asks for; stop when the run
 * finishes or needs the user.
 */
export async function driveBrainTurn(input: {
  owner: string;
  message: string;
  pending: PendingBrainRun | null;
  requestId: string;
  start: () => Promise<AgentRunView>;
  execute: BrainExecutor;
  maxRounds?: number;
  continueRun?: ContinueFn;
}): Promise<BrainOutcome> {
  const cont = input.continueRun ?? continueAgentRun;
  let view: AgentRunView;
  if (input.pending) {
    try {
      view = await cont(input.pending.runId, {
        owner: input.owner, pendingId: input.pending.pendingId,
        userInput: normalizeApprovalReply(input.message, input.pending.status), requestId: input.requestId,
      });
    } catch (e) {
      // Expired, finished or already answered: treat what they said as a new request.
      const stale = e instanceof AgentRunConflict
        || (e instanceof AgentEngineError && (e.status === 404 || e.status === 422));
      if (!stale) throw e;
      view = await input.start();
    }
  } else {
    view = await input.start();
  }

  const maxRounds = input.maxRounds ?? brainMaxRounds();
  for (let round = 0; view.status === "awaiting_tool_execution" && round < maxRounds; round++) {
    const results: Array<{ id: string; ok: boolean; content: unknown }> = [];
    for (const call of view.tool_calls || []) {
      let out: { ok: boolean; content: unknown };
      try {
        out = await input.execute({
          id: call.id, name: call.name, arguments: call.arguments || {}, approved: Boolean(call.approved),
        });
      } catch (e: any) {
        out = { ok: false, content: { error: String(e?.message || "Tool execution failed").slice(0, 300) } };
      }
      results.push({ id: call.id, ...out });
    }
    try {
      view = await cont(view.run_id, {
        owner: input.owner, pendingId: String(view.pending_id), toolResults: results, requestId: input.requestId,
      });
    } catch (e) {
      if (!(e instanceof AgentRunConflict)) throw e;
      view = e.view; // this step was already applied; carry on from where the run is
    }
  }

  if (view.status === "awaiting_approval" || view.status === "awaiting_input") {
    return {
      kind: "ask",
      status: view.status,
      text: String(view.question || "").trim() || brainMessage("askFallback"),
      pending: { runId: view.run_id, pendingId: String(view.pending_id), status: view.status, owner: input.owner, at: Date.now() },
      view,
    };
  }
  if (view.status === "awaiting_tool_execution") {
    return { kind: "answer", status: "partial", text: brainMessage("tooManySteps"), view };
  }
  return { kind: "answer", status: view.status, text: String(view.response || "").trim(), view };
}

/** Did the tool actually do what was asked? Denials, errors and pending confirmations are not success. */
export function toolSucceeded(result: any): boolean {
  return !(result?.error || result?.denied || result?.needsConfirmation);
}
