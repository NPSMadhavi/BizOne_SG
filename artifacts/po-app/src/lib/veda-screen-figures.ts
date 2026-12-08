import { findOpenDialogRoot } from "./veda-ui";

function figureKey(value: string): string {
  const key = value.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  if (/^(?:grand total|total amount|document total|invoice total)$/.test(key)) return "total";
  if (/^(?:sub total|subtotal before tax)$/.test(key)) return "subtotal";
  if (/^(?:tax|gst amount|total gst)$/.test(key)) return "gst";
  if (/^net (?:profit|loss|profit loss)(?: after tax)?$/.test(key)) return "net profit";
  if (/^(?:balance due|outstanding balance|outstanding amount|amount due)$/.test(key)) return "balance due";
  return key;
}

/** Read a calculated value from the rendered report or form so its filters and draft edits apply. */
export function readVisibleFigure(command: string): string | null {
  const text = command.trim().replace(/^(?:(?:veda|please|can you|could you)[,\s]+)+/i, "").replace(/[.!?]+$/, "");
  const request = text.match(/^(?:what(?:'s| is| are)|how much(?: is| are)?|show(?: me)?|tell me|read(?: me)?|calculate)\s+(?:the\s+)?(.+?)(?:\s+(?:(?:on|of|for) (?:this|the current|the) (?:page|report|form|invoice)|shown here|on screen))?$/i);
  if (!request) return null;
  const wanted = figureKey(request[1]);
  if (!/^(?:total(?: .+)?|subtotal|gst|discount|balance due|net profit|gross profit|operating profit|net income|net cash flow|revenue|cost of sales|operating expenses|retained earnings|profit loss)$/i.test(wanted)) return null;
  const root = findOpenDialogRoot() || document.querySelector("main");
  if (!root) return null;
  const figures = new Map<string, string>();
  for (const label of root.querySelectorAll<HTMLElement>("[data-veda-figure], span, label, th, dt, p, h2, h3, div")) {
    if (label.children.length && !label.hasAttribute("data-veda-figure")) continue;
    if (!label.getClientRects().length || label.closest('[aria-hidden="true"], [data-veda-ignore], [data-veda-panel]')) continue;
    const name = (label.getAttribute("data-veda-figure") || label.textContent || "").trim();
    if (figureKey(name) !== wanted) continue;
    const amount = label.querySelector("[data-veda-figure-value]") || label.nextElementSibling;
    const value = amount?.textContent?.trim().replace(/\s+/g, " ") || "";
    if (/^-?(?:(?:[A-Z]{1,3})?[\p{Sc}]\s*|[A-Z]{3}\s+)?-?\(?\d[\d,.]*\)?(?:\s*(?:%|Dr|Cr|[A-Z]{3}))?$/iu.test(value)) {
      figures.set(value, name);
    }
  }
  if (figures.size > 1) return "This page shows more than one matching figure. Which section should I use?";
  const [match] = figures;
  if (!match) return null;
  const [amount, name] = match;
  return `${name} is ${amount.replace(/\bDr$/i, "debit").replace(/\bCr$/i, "credit")} on this page.`;
}
