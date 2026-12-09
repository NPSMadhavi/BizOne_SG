/**
 * Private REST client for the external Python AI Agent Engine.
 * Communicates over localhost (same server) or Tailscale (remote server) with X-API-Key.
 */
import { getVedaRuntimeConfig } from "./veda-config.js";

export type AgentEngineToolCall = {
  id?: string;
  name?: string;
  arguments?: unknown;
  function?: { name: string; arguments?: unknown };
};

export type AgentEngineResult = {
  request_id: string;
  session_id: string;
  response: string;
  model: string;
  tools_used: Array<{ step: number; tool: string; result: unknown }>;
  tool_calls?: AgentEngineToolCall[];
  usage: { llm_calls: number; llm_latency_sec: number; total_latency_sec: number };
};

export class AgentEngineError extends Error {
  status?: number;
  code: "config" | "auth" | "rate_limit" | "timeout" | "empty" | "http" | "network";

  constructor(
    message: string,
    code: AgentEngineError["code"],
    status?: number,
  ) {
    super(message);
    this.name = "AgentEngineError";
    this.code = code;
    this.status = status;
  }
}

export function isAgentEngineConfigured(): boolean {
  return Boolean(
    (process.env.AGENT_ENGINE_URL || "").trim() &&
    (process.env.AGENT_ENGINE_API_KEY || "").trim()
  );
}

function defaultTimeoutMs(): number {
  const cfg = getVedaRuntimeConfig().engine || {};
  const fallback = Number(cfg.defaultTimeoutMs || 60_000);
  const min = Number(cfg.minTimeoutMs || 5_000);
  const max = Number(cfg.maxTimeoutMs || 180_000);
  const n = Number(process.env.AGENT_ENGINE_TIMEOUT_MS || fallback);
  return Number.isFinite(n) && n >= min ? Math.min(n, max) : fallback;
}

function engineChatPath(): string {
  const configured = (process.env.AGENT_ENGINE_CHAT_PATH || getVedaRuntimeConfig().engine?.chatPath || "/api/v1/agent/run").trim();
  return configured.startsWith("/") ? configured : `/${configured}`;
}

export async function runAgentEngine(params: {
  message: string;
  systemPrompt?: string;
  history?: Array<{ role: string; content: string }>;
  sessionId?: string;
  requestId?: string;
  liveContext?: Record<string, unknown>;
  tools?: any[];
  timeoutMs?: number;
}): Promise<AgentEngineResult> {
  const baseUrl = (process.env.AGENT_ENGINE_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.AGENT_ENGINE_API_KEY || "").trim();
  if (!baseUrl || !apiKey) {
    throw new AgentEngineError("AGENT_ENGINE_URL or AGENT_ENGINE_API_KEY is not configured", "config");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? defaultTimeoutMs());

  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${engineChatPath()}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-API-Key": apiKey,
        },
        body: JSON.stringify({
          message: params.message,
          system_prompt: params.systemPrompt,
          history: params.history ?? [],
          session_id: params.sessionId,
          request_id: params.requestId,
          ...(params.liveContext ? { live_context: params.liveContext } : {}),
          ...(params.tools ? { tools: params.tools } : {}),
        }),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") {
        throw new AgentEngineError("Agent Engine request timed out", "timeout");
      }
      throw new AgentEngineError(`Agent Engine network error: ${String(e?.message || e).slice(0, 160)}`, "network");
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const code =
        res.status === 401 || res.status === 403 ? "auth"
          : res.status === 429 ? "rate_limit"
            : "http";
      throw new AgentEngineError(
        `Agent Engine HTTP ${res.status}: ${detail.slice(0, 200)}`,
        code,
        res.status,
      );
    }

    const data = (await res.json()) as AgentEngineResult;
    const hasToolCalls = Array.isArray(data?.tool_calls) && data.tool_calls.length > 0;
    if ((!data?.response || !String(data.response).trim()) && !hasToolCalls) {
      throw new AgentEngineError("Agent Engine returned an empty response", "empty");
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ v2 runs
// The engine plans and decides; BizOne executes each tool as the logged-in user
// (RBAC, validation, orchestrator) and sends the results back with continue.

export type AgentRunStatus =
  | "completed" | "partial" | "failed"
  | "awaiting_tool_execution" | "awaiting_approval" | "awaiting_input";

export type AgentRunView = {
  run_id: string;
  request_id?: string;
  session_id: string;
  status: AgentRunStatus;
  model?: string;
  response?: string;
  question?: string;
  pending_id?: string;
  tool_calls?: Array<{ id: string; name: string; arguments: Record<string, unknown>; approved?: boolean }>;
  approval_for?: Array<{ name: string; arguments: Record<string, unknown> }>;
  tools_used?: Array<{ tool: string; ok: boolean }>;
  verification?: Record<string, unknown>;
  usage?: Record<string, number>;
};

/** 409 from continue: the step was already applied (a retry); `view` is where the run is now. */
export class AgentRunConflict extends Error {
  view: AgentRunView;
  constructor(view: AgentRunView) {
    super("Agent run is not waiting for that step");
    this.name = "AgentRunConflict";
    this.view = view;
  }
}

async function enginePost(path: string, body: unknown, timeoutMs?: number): Promise<AgentRunView> {
  const baseUrl = (process.env.AGENT_ENGINE_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.AGENT_ENGINE_API_KEY || "").trim();
  if (!baseUrl || !apiKey) {
    throw new AgentEngineError("AGENT_ENGINE_URL or AGENT_ENGINE_API_KEY is not configured", "config");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? defaultTimeoutMs());
  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "X-API-Key": apiKey },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") throw new AgentEngineError("Agent Engine request timed out", "timeout");
      throw new AgentEngineError(`Agent Engine network error: ${String(e?.message || e).slice(0, 160)}`, "network");
    }
    if (res.status === 409) throw new AgentRunConflict((await res.json()) as AgentRunView);
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const code = res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate_limit" : "http";
      throw new AgentEngineError(`Agent Engine HTTP ${res.status}: ${detail.slice(0, 200)}`, code, res.status);
    }
    const view = (await res.json()) as AgentRunView;
    if (!view?.run_id || !view.status) throw new AgentEngineError("Agent Engine returned an invalid run", "empty");
    return view;
  } finally {
    clearTimeout(timer);
  }
}

export function createAgentRun(params: {
  owner: string;
  message: string;
  /** Instructions that stay the same from request to request (the engine's model server caches them). */
  systemPrompt?: string;
  /** What is true for this request only: screen, open form, memory, today. */
  context?: string;
  history?: Array<{ role: string; content: string }>;
  sessionId?: string;
  requestId?: string;
  liveContext?: Record<string, unknown>;
  tools?: any[];
  /** The company's own name for its assistant (Settings > AI Assistant). */
  agentName?: string;
  timeoutMs?: number;
}): Promise<AgentRunView> {
  return enginePost("/api/v2/agent/runs", {
    owner: params.owner,
    message: params.message,
    system_prompt: params.systemPrompt,
    ...(params.context ? { context: params.context } : {}),
    history: params.history ?? [],
    session_id: params.sessionId,
    request_id: params.requestId,
    ...(params.liveContext ? { live_context: params.liveContext } : {}),
    ...(params.tools ? { tools: params.tools } : {}),
    ...(params.agentName ? { agent_name: params.agentName.slice(0, 40) } : {}),
  }, params.timeoutMs);
}

export function continueAgentRun(runId: string, params: {
  owner: string;
  pendingId: string;
  toolResults?: Array<{ id: string; ok?: boolean; content: unknown }>;
  approved?: boolean;
  userInput?: string;
  requestId?: string;
  timeoutMs?: number;
}): Promise<AgentRunView> {
  return enginePost(`/api/v2/agent/runs/${encodeURIComponent(runId)}/continue`, {
    owner: params.owner,
    pending_id: params.pendingId,
    ...(params.toolResults ? { tool_results: params.toolResults } : {}),
    ...(params.approved !== undefined ? { approved: params.approved } : {}),
    ...(params.userInput !== undefined ? { user_input: params.userInput } : {}),
    request_id: params.requestId,
  }, params.timeoutMs);
}
