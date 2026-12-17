/**
 * Conversational form session — scoped per company/user/session.
 * Drives ask-one-field-at-a-time collection against EXISTING BizOne forms
 * (never generates new UI).
 */
export type FormFieldSnapshot = {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  value?: string | null;
  disabled?: boolean;
};

export type FormSaveStatus = "idle" | "ready" | "saving" | "saved" | "cancelled" | "error";

export type FormSession = {
  companyId: number | string;
  userId: number | string;
  sessionId: string;
  module: string;
  formId: string;
  path: string;
  recordId: string | number | null;
  mode: "create" | "edit" | "view" | "unknown";
  fields: FormFieldSnapshot[];
  collected: Record<string, string>;
  skipOptional: boolean;
  skippedFields: string[];
  missingRequired: string[];
  currentField: string | null;
  validationErrors: Record<string, string>;
  pendingConfirmation: boolean;
  saveStatus: FormSaveStatus;
  updatedAt: number;
};

export type ClientFormSnapshot = {
  path?: string;
  formId?: string;
  module?: string;
  recordId?: string | number | null;
  mode?: FormSession["mode"];
  isDirty?: boolean;
  fields?: FormFieldSnapshot[];
  values?: Record<string, unknown>;
  errors?: Record<string, string>;
};

const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const store = new Map<string, FormSession>();

function keyOf(companyId: number | string, userId: number | string, sessionId: string): string {
  return `${companyId}:${userId}:${sessionId || "anon"}`;
}

function moduleFromPath(path: string): string {
  const p = String(path || "").split("?")[0].toLowerCase();
  if (/\/employees?\b/.test(p)) return "employees";
  if (/\/assets?\b/.test(p)) return "assets";
  if (/\/licenses?\b/.test(p)) return "licenses";
  if (/\/stock\b/.test(p)) return "stock_items";
  if (/\/customers?\b/.test(p)) return "customers";
  if (/\/vendors?\b/.test(p)) return "vendors";
  if (/\/invoices?\b/.test(p)) return "invoices";
  if (/\/quotations?\b/.test(p)) return "quotations";
  if (/\/purchase-orders?\b/.test(p)) return "purchase_orders";
  if (/\/sales-orders?\b/.test(p)) return "sales_orders";
  if (/\/delivery-orders?\b/.test(p)) return "delivery_orders";
  if (/\/projects?\b/.test(p)) return "projects";
  if (/\/payroll\b/.test(p)) return "payroll";
  return "unknown";
}

function modeFromPath(path: string): FormSession["mode"] {
  const p = String(path || "").toLowerCase();
  if (/[?&]vedaNew=1\b/.test(p) || /\/new(?:\/|$|\?)/.test(p)) return "create";
  if (/\/edit(?:\/|$|\?)/.test(p) || /\/\d+(?:\/edit)?(?:\/|$|\?)/.test(p)) return "edit";
  if (/\/view(?:\/|$|\?)/.test(p)) return "view";
  return "unknown";
}

function recordIdFromPath(path: string): string | number | null {
  const m = String(path || "").match(/\/(\d+)(?:\/(?:edit|view))?\/?(?:\?|$)/);
  return m ? Number(m[1]) : null;
}

function isFilled(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return String(value).trim().length > 0;
}

function fieldLooksRequired(f: FormFieldSnapshot): boolean {
  return f.required === true;
}

function computeMissing(fields: FormFieldSnapshot[], collected: Record<string, string>): string[] {
  const missing: string[] = [];
  for (const f of fields) {
    if (f.disabled) continue;
    if (!fieldLooksRequired(f)) continue;
    const v = collected[f.name] ?? f.value;
    if (!isFilled(v)) missing.push(f.name);
  }
  return missing;
}

function pruneExpired(): void {
  const now = Date.now();
  for (const [k, s] of store) {
    if (now - s.updatedAt > SESSION_TTL_MS) store.delete(k);
  }
}

export function getFormSession(
  companyId: number | string,
  userId: number | string,
  sessionId: string,
): FormSession | null {
  pruneExpired();
  const s = store.get(keyOf(companyId, userId, sessionId));
  if (!s) return null;
  if (Date.now() - s.updatedAt > SESSION_TTL_MS) {
    store.delete(keyOf(companyId, userId, sessionId));
    return null;
  }
  return s;
}

export function clearFormSession(
  companyId: number | string,
  userId: number | string,
  sessionId: string,
): void {
  store.delete(keyOf(companyId, userId, sessionId));
}

/** Merge a client form/DOM snapshot into the durable conversational session. */
export function syncFormSessionFromClient(input: {
  companyId: number | string;
  userId: number | string;
  sessionId: string;
  snapshot: ClientFormSnapshot | null | undefined;
  currentPath?: string;
}): FormSession | null {
  pruneExpired();
  const path = String(input.snapshot?.path || input.currentPath || "").trim();
  const fields = Array.isArray(input.snapshot?.fields) ? input.snapshot!.fields! : [];
  if (!path && fields.length === 0) {
    // Keep existing session if path briefly unknown
    return getFormSession(input.companyId, input.userId, input.sessionId);
  }

  const key = keyOf(input.companyId, input.userId, input.sessionId);
  const prev = store.get(key);
  const formId = String(input.snapshot?.formId || prev?.formId || path || "form");
  const module = String(input.snapshot?.module || moduleFromPath(path) || prev?.module || "unknown");
  const mode = input.snapshot?.mode || modeFromPath(path);
  const recordId =
    input.snapshot?.recordId !== undefined
      ? input.snapshot.recordId
      : recordIdFromPath(path);

  const same = prev && prev.formId === formId && prev.path.split("?")[0] === path.split("?")[0]
    && prev.recordId === recordId && prev.mode === mode && prev.fields.length > 0
    && prev.saveStatus !== "saved" && prev.saveStatus !== "cancelled" ? prev : null;
  const collected: Record<string, string> = {};
  const values = input.snapshot?.values || {};
  for (const f of fields) {
    const raw = values[f.name] !== undefined ? values[f.name] : f.value;
    if (isFilled(raw)) collected[f.name] = String(raw).trim();
  }

  const missingRequired = computeMissing(fields, collected);
  const session: FormSession = {
    companyId: input.companyId,
    userId: input.userId,
    sessionId: input.sessionId,
    module,
    formId,
    path: path || prev?.path || "",
    recordId: recordId ?? null,
    mode,
    fields,
    collected,
    missingRequired,
    currentField: null,
    skipOptional: same?.skipOptional ?? false,
    skippedFields: same?.skippedFields ?? [],
    validationErrors: { ...(input.snapshot?.errors || {}) },
    pendingConfirmation: Boolean(same?.pendingConfirmation && !missingRequired.length),
    saveStatus: missingRequired.length ? "idle" : same?.saveStatus ?? "idle",
    updatedAt: Date.now(),
  };

  if (fields.length === 0 && (!path || mode === "unknown")) {
    // No open form — clear stale session
    if (prev && !/\/(new|edit)\b/i.test(prev.path) && !/[?&]vedaNew=1/.test(prev.path)) {
      store.delete(key);
      return null;
    }
  }

  session.currentField = nextField(session);
  store.set(key, session);
  return session;
}

function nextField(session: FormSession): string | null {
  if (session.mode === "view") return null;
  if (session.missingRequired.length) return session.missingRequired[0];
  if (session.skipOptional) return null;
  return session.fields.find(f => !f.disabled && !fieldLooksRequired(f)
    && !session.skippedFields.includes(f.name) && !isFilled(session.collected[f.name] ?? f.value))?.name ?? null;
}

export function setOptionalQuestions(session: FormSession | null, mode: string, field?: string) {
  if (!session?.fields.length || session.mode === "view" || !session.sessionId ||
      getFormSession(session.companyId, session.userId, session.sessionId) !== session)
    return { error: "No active editable form session" };
  if (mode === "skip_one") {
    if (!session.fields.some(f => f.name === field && !f.disabled && !fieldLooksRequired(f)))
      return { error: "Choose an optional field from the current form" };
    if (!session.skippedFields.includes(field!)) session.skippedFields.push(field!);
  } else if (mode === "skip_all" || mode === "ask") {
    session.skipOptional = mode === "skip_all";
    if (!session.skipOptional) session.skippedFields = [];
  } else return { error: "Unknown question preference" };
  session.currentField = nextField(session);
  return { ok: true, skipOptional: session.skipOptional, nextField: session.currentField };
}

export function setFormFieldValue(
  session: FormSession,
  fieldName: string,
  value: string,
): FormSession {
  const collected = { ...session.collected, [fieldName]: value };
  const missingRequired = computeMissing(session.fields, collected);
  const next: FormSession = {
    ...session,
    collected,
    missingRequired,
    currentField: missingRequired[0] || null,
    validationErrors: { ...session.validationErrors },
    updatedAt: Date.now(),
  };
  next.currentField = nextField(next);
  delete next.validationErrors[fieldName];
  if (missingRequired.length === 0 && Object.keys(next.validationErrors).length === 0) {
    next.saveStatus = next.saveStatus === "saved" ? "saved" : "ready";
  }
  store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
  return next;
}

export function markFormPendingConfirmation(session: FormSession, pending = true): FormSession {
  const next = { ...session, pendingConfirmation: pending, updatedAt: Date.now() };
  store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
  return next;
}

export function markFormSaveStatus(session: FormSession, saveStatus: FormSaveStatus): FormSession {
  const next = {
    ...session,
    saveStatus,
    pendingConfirmation: saveStatus === "saved" ? false : session.pendingConfirmation,
    updatedAt: Date.now(),
  };
  store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
  return next;
}

export function nextFormQuestion(session: FormSession | null): string | null {
  if (!session || !session.fields.length) return null;
  if (session.mode === "view" || ["cancelled", "saved"].includes(session.saveStatus)) return null;
  if (!session.currentField && (session.pendingConfirmation || session.saveStatus === "ready")) {
    return "Shall I save this?";
  }
  const name = session.currentField || session.missingRequired[0];
  if (!name) return null;
  const field = session.fields.find((f) => f.name === name);
  const label = (field?.label || name) + (field?.required ? "" : " (optional)");
  if (field?.options?.length) {
    return `What should I set for ${label}? Options include ${field.options.slice(0, 6).join(", ")}.`;
  }
  return `What is the ${label}?`;
}

export function formatFormSessionForPrompt(session: FormSession | null): string {
  if (!session || !session.fields.length) return "";
  const filled = Object.entries(session.collected)
    .filter(([, v]) => isFilled(v))
    .slice(0, 20)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(", ");
  const missing = session.missingRequired.slice(0, 12).join(", ");
  const errs = Object.entries(session.validationErrors)
    .slice(0, 8)
    .map(([k, v]) => `${k}:${v}`)
    .join("; ");
  return [
    "",
    "## Active form session (existing BizOne form — do not generate UI)",
    `- Module: ${session.module} | Form: ${session.formId} | Mode: ${session.mode} | Path: ${session.path}`,
    session.recordId != null ? `- Record ID: ${session.recordId}` : "- Record ID: (new)",
    `- Fields: ${session.fields.slice(0, 30).map((f) => `${f.name}${f.required || fieldLooksRequired(f) ? "*" : ""}(${f.type})`).join(", ")}`,
    filled ? `- Collected: ${filled}` : "- Collected: (none yet)",
    missing ? `- Missing required: ${missing}` : "- Missing required: none",
    errs ? `- Validation errors: ${errs}` : "",
    `- Current field: ${session.currentField || "none"} | Save status: ${session.saveStatus} | Pending confirm: ${session.pendingConfirmation}`,
    session.skipOptional ? "- Skip ALL optional questions on this form unless user resumes. Still apply explicit values."
      : "- Skipped optional fields: " + JSON.stringify(session.skippedFields),
    "- During guided creation or a full walkthrough, ask one blank field at a time, required first then each optional (label optional and offer skip or skip all). Use setOptionalQuestions for skip/resume requests. Never skip required fields. For targeted edits change only requested fields. For view requests only read.",
    "- Apply all supplied values via fillCurrentForm, then refresh getScreenState. Use live fields over this initial snapshot, including dependent controls. Show actual choices, clarify ambiguity and preserve defaults. Never guess values.",
    "- Confirm before submitCurrentForm. Verify after save. Never invent field names not in this list.",
  ].filter(Boolean).join("\n");
}
