/**
 * "Don't ask me, just save": a user can let the assistant save, create and post without asking
 * each time, for a while. Kept in memory per user and company (a server restart, the time limit or
 * "ask me again" ends it). Tools in config "tools.askEvenWithSaveAccess" (void, send, organization
 * changes…) still ask; delete stays blocked everywhere.
 */
import { getVedaRuntimeConfig } from "./veda-config.js";

const DEFAULT_HOURS = 8;
const grants = new Map<string, number>(); // owner -> expires at (ms)

function hours(): number {
  const h = Number((getVedaRuntimeConfig() as any)?.tools?.saveAccessHours);
  return Number.isFinite(h) && h > 0 ? Math.min(h, 24) : DEFAULT_HOURS;
}

export function setSaveAccess(owner: string, allow: boolean, now = Date.now()): { allow: boolean; until: number | null } {
  if (!allow) {
    grants.delete(owner);
    return { allow: false, until: null };
  }
  const until = now + hours() * 3_600_000;
  grants.set(owner, until);
  return { allow: true, until };
}

export function hasSaveAccess(owner: string, now = Date.now()): boolean {
  const until = grants.get(owner);
  if (!until) return false;
  if (now >= until) {
    grants.delete(owner);
    return false;
  }
  return true;
}

/** Tools that ask every time, even when the user said "don't ask". */
export function asksEvenWithSaveAccess(name: string): boolean {
  const list = (getVedaRuntimeConfig() as any)?.tools?.askEvenWithSaveAccess;
  const fallback = ["voidInvoice", "knockOffInvoice", "sendDocumentEmail", "forgetMemory", "updateOrganization", "updateSite", "updateSiteLevel"];
  return (Array.isArray(list) ? list : fallback).includes(name);
}

/** True when this call may run without asking: the user gave save access and the tool is not one that always asks. */
export function preApprovedBySaveAccess(owner: string, name: string): boolean {
  return !name.toLowerCase().includes("delete") && hasSaveAccess(owner) && !asksEvenWithSaveAccess(name);
}

/**
 * The user's own words turning it on or off, in any phrasing ("don't ask me", "stop asking",
 * "no need to ask", "just save it", "go ahead and save everything", "I'm giving you access"), so
 * it applies in the same turn. Config "tools.saveAccessPhrases" ({ on: [...], off: [...] }, regex,
 * case-insensitive) replaces the defaults. The model can also call setSaveAccess.
 */
const DEFAULT_PHRASES: { off: RegExp[]; on: RegExp[] } = {
  off: [
    // "ask me again" (but not "don't ask me again").
    /(?<!\b(?:do(?:n'?t| not)|never|no need to) )\b(?:ask|check with|confirm with) me (?:again|first|before)/i,
    /\b(?:start|keep) asking(?: me)?\b/i,
    /\balways ask\b/i,
  ],
  on: [
    // "don't ask", "do not confirm" ("don't check the GST box" is about a field, not asking).
    /\bdo(?:n'?t| not) (?:ask|confirm with me|confirm)\b/i,
    /\b(?:stop|quit|no more) (?:asking|confirming)\b/i,
    /\bno need to (?:ask|confirm)\b/i,
    /\bwithout (?:asking|confirming|confirmation)\b/i,
    /\bjust (?:save|post|submit)\b/i,
    /\bgo ahead and (?:save|post|create|submit)\b/i,
    /\b(?:i'?m|i am|i) (?:giving|give|granting|grant) (?:you )?(?:full )?(?:access|permission)\b/i,
    /\byou (?:have|got) (?:my )?(?:full )?(?:access|permission)\b/i,
  ],
};

function compile(list: unknown, fallback: RegExp[]): RegExp[] {
  if (!Array.isArray(list) || !list.length) return fallback;
  return list.flatMap((p) => { try { return [new RegExp(String(p), "i")]; } catch { return []; } });
}

export function saveAccessIntent(text: string): "on" | "off" | null {
  const t = String(text || "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const cfg = (getVedaRuntimeConfig() as any)?.tools?.saveAccessPhrases || {};
  if (compile(cfg.off, DEFAULT_PHRASES.off).some((r) => r.test(t))) return "off";
  if (compile(cfg.on, DEFAULT_PHRASES.on).some((r) => r.test(t))) return "on";
  return null;
}
