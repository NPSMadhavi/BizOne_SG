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
};

/** What the action asked for: a page, and/or that a form (page or dialog) is showing. */
export type ScreenIntent = { path?: string; wantsForm?: boolean };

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
  if (raw._goBack || raw._closeDialog || raw._cancelForm || raw._uiClick || raw._fillForm || raw._formAction) return {};
  return null;
}

/**
 * confirmed: true when the screen shows what was asked, false when it clearly does not,
 * null when there is no report (the browser did not answer in time).
 */
export function screenOutcome(intent: ScreenIntent, screen: ScreenInfo | null): { confirmed: boolean | null; note?: string } {
  if (!screen) return { confirmed: null };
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
