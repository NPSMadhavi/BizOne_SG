export const DELETE_RESTRICTED = "I cannot delete records. Deletion is disabled for this assistant.";

export function requestsDeletion(text: string, previous = ""): boolean {
  const direct = /\b(?:delete|deleting|erase|purge|trash|wipe(?:\s+out)?)\b/i;
  const remove = /\bremove\s+(?:(?:the|these|those|all|both|selected|this|that|two|my)\s+)*(?:records?|entries|rows?|customers?|employees?|invoices?|vendors?|duplicates?|them|it|both|all)\b/i;
  const normalized = text.trim().replace(/[.!?,]+$/, "");
  if (direct.test(normalized) || remove.test(normalized) || /^remove (?:both|all|these|those)$/i.test(normalized)) return true;
  return /\bdelet(?:e|ing|ion)\b/i.test(previous) && /\?\s*$/.test(previous)
    && /^(?:yes|ok(?:ay)?|both|all|do it|go ahead|the (?:first|second) one|both of them)$/i.test(normalized);
}

export function mayCloseAssistant(text: string): boolean {
  return /\b(?:close|hide|dismiss|exit|shut down)\s+(?:(?:the|this|your)\s+)?(?:chat(?:bot)?|panel|assistant|veda|voice mode)\b/i.test(text)
    && !/\b(?:not|never|don['?]?t)\b/i.test(text);
}
