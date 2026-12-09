/**
 * Agent Engine session and history helpers. Which tool or path a turn takes is the model's
 * decision; nothing here classifies what the user said.
 */

export type VedaIntent =
  | "navigate"
  | "form_action"
  | "data_query"
  | "ui_control"
  | "ui_design"
  | "chitchat"
  | "infra_monitor"
  | "unclear";

export function engineSessionId(companyId: number | string | undefined, userId: number | string | undefined, clientSession?: string): string {
  const client = String(clientSession || "").trim();
  if (client && /^[\w.:-]{4,128}$/.test(client)) return client.startsWith("veda-engine:") ? client : `veda-engine:${client}`;
  return `veda-engine:${companyId || 0}:${userId || 0}`;
}

export function engineHistoryFromMessages(
  messages: Array<{ role?: string; content?: unknown }> | undefined,
  cap = 12,
): Array<{ role: string; content: string }> {
  const rows = (messages || [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && String(m?.content ?? "").trim())
    .map((m) => ({ role: String(m.role), content: String(m.content).trim() }));
  // Drop the latest user message — it is sent as `message`.
  const withoutLatestUser = [...rows];
  for (let i = withoutLatestUser.length - 1; i >= 0; i--) {
    if (withoutLatestUser[i].role === "user") {
      withoutLatestUser.splice(i, 1);
      break;
    }
  }
  return withoutLatestUser.slice(-Math.max(2, cap));
}
