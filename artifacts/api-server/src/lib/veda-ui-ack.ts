/**
 * Short-lived store for client UI action acknowledgements.
 * Used so the orchestrator does not claim click/fill/navigate success without ACK.
 */
import type { ScreenInfo } from "./veda-screen-check.js";
export type UiAck = {
  action: string;
  ok: boolean;
  path?: string;
  label?: string;
  selector?: string;
  fields?: string[];
  /** action "screen": what the browser really shows after a UI action. */
  screen?: ScreenInfo | null;
  /** action "page_action": what was pressed, or the buttons the page has when nothing fitted. */
  detail?: Record<string, unknown>;
  /** Server receive time (browser clocks can differ from the server's). */
  at: number;
  sessionId?: string;
  companyId?: number | string;
  userId?: number | string;
};

const MAX_AGE_MS = 60_000;
const store = new Map<string, UiAck[]>();
const listeners = new Map<string, Set<(ack: UiAck) => void>>();

function keyOf(input: { companyId?: number | string; userId?: number | string; sessionId?: string }): string {
  return `${input.companyId ?? 0}:${input.userId ?? 0}:${input.sessionId || "anon"}`;
}

function prune(list: UiAck[]): UiAck[] {
  const now = Date.now();
  return list.filter((a) => now - a.at < MAX_AGE_MS);
}

export function recordUiAck(ack: UiAck): void {
  const key = keyOf(ack);
  const next = prune([...(store.get(key) || []), ack]).slice(-40);
  store.set(key, next);
  for (const receive of listeners.get(key) ?? []) receive(ack);
}

export function latestUiAck(
  scope: { companyId?: number | string; userId?: number | string; sessionId?: string },
  action?: string,
): UiAck | null {
  const list = prune(store.get(keyOf(scope)) || []);
  store.set(keyOf(scope), list);
  for (let i = list.length - 1; i >= 0; i--) {
    if (!action || list[i].action === action) return list[i];
  }
  return null;
}

/** Wait briefly for a matching ACK after a directive is emitted. */
export async function awaitUiAck(
  scope: { companyId?: number | string; userId?: number | string; sessionId?: string },
  action: string,
  opts?: { timeoutMs?: number; match?: (ack: UiAck) => boolean; since?: number },
): Promise<UiAck | null> {
  const timeoutMs = opts?.timeoutMs ?? 2500;
  const start = Date.now();
  // Acks recorded after `since` (default: just before this call) count.
  const since = opts?.since ?? start - 200;
  const accepts = (ack: UiAck) => ack.action === action && ack.at >= since && (!opts?.match || opts.match(ack));
  const cached = latestUiAck(scope, action);
  if (cached && accepts(cached)) return cached;
  const key = keyOf(scope);
  return new Promise((resolve) => {
    const pending = listeners.get(key) ?? new Set<(ack: UiAck) => void>();
    function finish(value: UiAck | null) {
      clearTimeout(timer);
      pending.delete(receive);
      if (!pending.size) listeners.delete(key);
      resolve(value);
    }
    function receive(ack: UiAck) {
      if (accepts(ack)) finish(ack);
    }
    const timer = setTimeout(() => finish(null), timeoutMs);
    pending.add(receive);
    listeners.set(key, pending);
  });
}
