/**
 * Did the screen end up showing what a UI action asked for? The browser reports what is really on
 * screen after the action (any page, any form); this compares it with the request. Nothing here
 * knows about particular pages or forms.
 */

export type ScreenInfo = {
  path: string;
  title: string;
  dialog: string | null;
  formOpen: boolean;
  formFields: number;
  fieldLabels: string[];
  /** Validation messages the form shows next to its fields. */
  fieldErrors: string[];
  /** Values the browser could not put in after a fill ("Status: no option "x" (options: …)"). */
  fillProblems?: string[];
};

/**
 * What the action asked for: a page, and/or that a form (page or dialog) is showing.
 * editsForm: the action filled or saved the form, so errors the form now shows mean it did not work.
 */
export type ScreenIntent = { path?: string; wantsForm?: boolean; editsForm?: "fill" | "save" };

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Keep only well-formed, short values from the browser's report. */
export function sanitizeScreen(raw: unknown): ScreenInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const path = clip(r.path, 300);
  if (!path.startsWith("/")) return null;
  const n = Number(r.formFields);
  return {
    path,
    title: clip(r.title, 80),
    dialog: r.dialog ? clip(r.dialog, 80) : null,
    formOpen: r.formOpen === true,
    formFields: Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 500) : 0,
    fieldLabels: Array.isArray(r.fieldLabels) ? r.fieldLabels.slice(0, 8).map((l) => clip(l, 40)).filter(Boolean) : [],
    fieldErrors: Array.isArray(r.fieldErrors) ? r.fieldErrors.slice(0, 8).map((l) => clip(l, 160)).filter(Boolean) : [],
    ...(Array.isArray(r.fillProblems) && r.fillProblems.length
      ? { fillProblems: r.fillProblems.slice(0, 8).map((l) => clip(l, 400)).filter(Boolean) }
      : {}),
  };
}

function pagePath(p: string): string {
  return (String(p || "").split("?")[0].split("#")[0].replace(/\/+$/, "") || "/").toLowerCase();
}

/** The app's own route convention for create/edit screens (/x/new, /x/1/edit, ?vedaNew=1). */
export function pathShowsForm(path: string): boolean {
  return /[?&]vedaNew=1\b/.test(path) || /\/(?:new|edit)(?:\/|$|\?)/.test(path);
}

export function describeScreenInfo(s: ScreenInfo): string {
  const parts = [`page ${s.path}${s.title ? ` ("${s.title}")` : ""}`];
  if (s.dialog) parts.push(`dialog "${s.dialog}"`);
  parts.push(s.formOpen ? `a form with ${s.formFields} fields` : "no form open");
  return parts.join(", ");
}

/**
 * What a tool's raw result asks the screen to do (the UI directives BizOne streams to the browser).
 * null: the tool does not act on the screen, so there is nothing to look at.
 */
export function screenIntentFor(raw: any): ScreenIntent | null {
  if (!raw || typeof raw !== "object") return null;
  const path = typeof raw.path === "string" && raw.path.startsWith("/") ? raw.path : undefined;
  if (raw._openForm) return { path, wantsForm: true };
  if (raw._openDirectoryForm) return { wantsForm: true };
  if (raw._openRecord) return path ? { path } : {};
  if (raw._navigate) return path ? { path } : {};
  if (raw._fillForm) return { editsForm: "fill" };
  if (raw._formAction) return raw.action === "save" ? { editsForm: "save" } : {};
  if (raw._goBack || raw._closeDialog || raw._cancelForm || raw._uiClick) return {};
  return null;
}

/**
 * confirmed: true when the screen shows what was asked, false when it clearly does not,
 * null when there is no report (the browser did not answer in time).
 */
export function screenOutcome(intent: ScreenIntent, screen: ScreenInfo | null): { confirmed: boolean | null; note?: string } {
  if (!screen) return { confirmed: null };
  // The form rejected values: a save did not happen, a fill left invalid fields. Say which and why,
  // so the model corrects those fields (with the form's own allowed values) instead of asking again.
  if (intent.editsForm === "fill" && screen.fillProblems?.length) {
    return {
      confirmed: false,
      note: `These fields were NOT filled: ${screen.fillProblems.join("; ")}. For a dropdown, call fillCurrentForm again with one of the listed options exactly as written, choosing the one that matches what the user meant. If none fits, tell the user the choices and ask. Do not say these fields are filled.`,
    };
  }
  if (intent.editsForm && screen.fieldErrors?.length) {
    const what = intent.editsForm === "save" ? "Not saved: the form shows errors" : "The form shows errors after filling";
    return {
      confirmed: false,
      note: `${what}: ${screen.fieldErrors.join("; ")}. Tell the user plainly what is wrong. Where the right value is clear from what they said, fix it with fillCurrentForm (for a list, one of the listed options exactly); where it is not (a number with too few digits, a missing detail), read back what you heard and ask for that one field. Never invent digits or values. Do not ask the user to confirm the save again.`,
    };
  }
  const wanted = intent.path ? pagePath(intent.path) : "";
  const wrongPage = Boolean(wanted) && pagePath(screen.path) !== wanted;
  const wantsForm = intent.wantsForm || (intent.path ? pathShowsForm(intent.path) : false);
  const noForm = wantsForm && !screen.formOpen;
  if (!wrongPage && !noForm) return { confirmed: true };
  const asked = intent.path ? `${intent.path}${wantsForm ? " with its form" : ""}` : "a form";
  return {
    confirmed: false,
    note: `Not on screen: asked for ${asked}, but the screen shows ${describeScreenInfo(screen)}. Try another way, or tell the user what is actually showing.`,
  };
}
