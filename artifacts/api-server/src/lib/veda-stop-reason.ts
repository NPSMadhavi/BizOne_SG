/**
 * Why the last request stopped short, kept in the user's session so "why?" or "what happened?"
 * on the next turn gets a straight answer from what really happened (not a fresh screen check).
 */

export type StepResult = { tool: string; ok: boolean; error?: string; denied?: boolean; label?: string };

export type StopReason = {
  at: number;
  request: string;
  kind: "step_limit" | "permission" | "not_enabled" | "tool_error" | "no_result";
  done: string[];
  failed: Array<{ step: string; why: string }>;
};

const SESSION_KEY = "vedaLastStop";
const FRESH_MS = 30 * 60_000;

/** "submitCurrentForm" → "save the form"; others read as words ("createInvoice" → "create invoice"). */
const STEP_NAMES: Record<string, string> = {
  submitCurrentForm: "save the form",
  fillCurrentForm: "fill the form",
  navigateTo: "open the page",
  openForm: "open the form",
  openRecord: "open the record",
  pageAction: "use the page's export / import / print",
  getScreenState: "read the screen",
};
export function stepName(tool: string): string {
  return STEP_NAMES[tool] || tool.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

/** A step's error in words for the user: never argument names or the list of allowed keys. */
export function plainStepError(tool: string, error: unknown): string {
  const raw = String(error || "").replace(/\s+/g, " ").trim();
  const invalid = /^Invalid (\w+): expected/i.exec(raw);
  const missing = /^Missing required argument: (\w+)/i.exec(raw);
  if (!invalid && !missing && !/^(?:unknown_form|Unknown tool:)/i.test(raw)) return raw;
  if (tool === "navigateTo") return "that name doesn't match a page in BizOne";
  if (tool === "openForm") return "that name doesn't match a form in BizOne";
  const words = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  if (invalid) return `I didn't have a valid ${words(invalid[1])}`;
  if (missing) return `the ${words(missing[1])} was missing`;
  return "I don't have a way to do that step";
}

/**
 * What stopped the turn, or null when it finished cleanly. status: the engine run's status
 * ("partial" = out of steps, "failed" = it could not finish).
 */
export function stopReasonFor(request: string, status: string, allResults: StepResult[], now = Date.now()): StopReason | null {
  // Steps held back on purpose ("Not run: the user asked about your last action…") are not why
  // anything stopped; "why?" used to read that internal note out to the user.
  const results = allResults.filter((r) => !/^Not run: the user asked about your last action/i.test(String(r.error || "")));
  const okSteps = [...new Set(results.filter((r) => r.ok).map((r) => stepName(r.tool)))];
  // A failed step that a later try of the same tool fixed is not why anything stopped.
  const bad = results.filter((r, i) => !r.ok && !results.slice(i + 1).some((later) => later.ok && later.tool === r.tool));
  const failed = bad
    .map((r) => ({ step: stepName(r.tool), why: plainStepError(r.tool, r.error || "it did not work").slice(0, 160) }))
    // The same step failing twice for the same reason is said once.
    .filter((f, i, all) => all.findIndex((x) => x.step === f.step && x.why === f.why) === i);
  const notEnabled = bad.some((r) => /isn't enabled for this company/i.test(r.error || ""));
  const kind: StopReason["kind"] | null =
    status === "partial" ? "step_limit"
      : bad.some((r) => r.denied) ? (notEnabled && bad.filter((r) => r.denied).every((r) => /isn't enabled/i.test(r.error || "")) ? "not_enabled" : "permission")
        : bad.length ? "tool_error"
          : status === "failed" ? "no_result"
            : null;
  if (!kind) return null;
  return { at: now, request: String(request || "").slice(0, 200), kind, done: okSteps.slice(0, 8), failed: failed.slice(0, 6) };
}

export function saveStopReason(session: any, stop: StopReason | null): void {
  if (!session) return;
  if (stop) session[SESSION_KEY] = stop;
  else delete session[SESSION_KEY];
}

export function lastStopReason(session: any, now = Date.now()): StopReason | null {
  const s = session?.[SESSION_KEY] as StopReason | undefined;
  return s && now - Number(s.at || 0) <= FRESH_MS ? s : null;
}

/** "why?", "why not", "what happened", "why did you stop", "what went wrong" — short follow-ups. */
export function isWhyQuestion(text: string): boolean {
  const t = String(text || "").trim().toLowerCase().replace(/[?.!]+$/g, "");
  if (!t || t.split(/\s+/).length > 9) return false;
  return /^(?:(?:but|so|and|ok(?:ay)?)\s+)?(?:why(?:\s+not)?|what happen(?:ed|s)?|what went wrong|why (?:didn'?t|did not|couldn'?t|could not|can'?t|wasn'?t|isn'?t) (?:it|you|that)\b.*|why did (?:it|you|that) (?:stop|fail|quit|give up|not)\b.*|why (?:is|was) it (?:not|blocked|stopped)\b.*|what stopped (?:it|you))$/.test(t);
}

/** One or two spoken sentences from the stored reason. */
export function explainStop(stop: StopReason): string {
  // One thing went wrong: say it plainly, about what they asked for.
  if (stop.kind === "tool_error" && stop.failed.length === 1) {
    const [f] = stop.failed;
    const asked = stop.request ? `You asked me to "${stop.request.replace(/[.\s]+$/, "").replace(/"/g, "'")}", but ` : "";
    const done = stop.done.length ? ` Done before that: ${stop.done.join(", ")}.` : "";
    return `${asked}I couldn't ${f.step}: ${f.why.replace(/[.\s]+$/, "")}.${done}`;
  }
  const why = {
    step_limit: "it needed more steps than I can take in one go, so I stopped partway",
    permission: "a step was blocked: your role doesn't allow it",
    not_enabled: "a module it needed isn't enabled for this company's setup",
    tool_error: "a step failed",
    no_result: "I couldn't complete it and got no result back",
  }[stop.kind];
  const failedPart = stop.failed.length
    ? ` Not done: ${stop.failed.map((f) => `${f.step} (${f.why.replace(/[.\s]+$/, "")})`).join("; ")}.`
    : "";
  const donePart = stop.done.length ? ` Done before that: ${stop.done.join(", ")}.` : "";
  const next = stop.kind === "step_limit" ? " Say \"continue\" and I'll carry on with the rest." : "";
  return `It stopped because ${why}.${failedPart}${donePart}${next}`.replace(/\s+/g, " ").trim();
}
