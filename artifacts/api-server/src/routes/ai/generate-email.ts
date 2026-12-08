import { Router } from "express";
import { isVedaGatewayConfigured, vedaChat } from "../../lib/veda-gateway.js";

const router = Router();

function plainText(value: unknown): string {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function topicFrom(docType: string, items: { description?: string }[]): string {
  const desc = (items || [])
    .map((item) => plainText(item.description))
    .find((text) => text && !/^(PQ|PO|INV|QT|SO|CN|DN|PI|VPI|DO|GRN)[\w-]*$/i.test(text));
  if (!desc) return docType.replace(/s$/i, "") || "your review";
  return desc.split(" ").filter(Boolean).slice(0, 3).join(" ");
}

function money(currency: string, totalAmount: number): string {
  const amount = Number(totalAmount);
  if (!Number.isFinite(amount) || amount <= 0) return "";
  const code = plainText(currency) || "SGD";
  return ` for ${code} ${amount.toFixed(2)}`;
}

export function composeDocumentEmail(input: {
  docType: string;
  docNumber: string;
  customerName: string;
  companyName: string;
  items?: { description?: string }[];
  currency?: string;
  totalAmount?: number;
}): { subject: string; body: string } {
  const docType = plainText(input.docType) || "Document";
  const docNumber = plainText(input.docNumber);
  const customerName = plainText(input.customerName) || "Sir/Madam";
  const companyName = plainText(input.companyName) || "our company";
  const topic = topicFrom(docType, input.items || []);
  const subject = `${docType} for ${topic} | ${companyName}`;
  const body = [
    `Dear ${customerName},`,
    `Please find attached ${docType} ${docNumber}${money(input.currency || "", Number(input.totalAmount) || 0)}.`,
    "Please do not hesitate to contact us if you have any questions.",
    `Best regards,\n${companyName}`,
  ].join("\n\n");
  return { subject, body };
}

function parseModelEmail(raw: string): { subject: string; body: string } | null {
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    const subject = plainText(parsed?.subject);
    const body = String(parsed?.body || "").trim();
    if (!subject && !body) return null;
    return { subject, body };
  } catch {
    return null;
  }
}

router.post("/ai/generate-email", async (req: any, res: any) => {
  if (!req.session?.userId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const input = req.body as {
    docType?: string;
    docNumber?: string;
    customerName?: string;
    companyName?: string;
    items?: { description?: string }[];
    currency?: string;
    totalAmount?: number;
  };

  if (!input.docType || !input.docNumber || !input.customerName || !input.companyName) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const fallback = composeDocumentEmail({
    docType: input.docType,
    docNumber: input.docNumber,
    customerName: input.customerName,
    companyName: input.companyName,
    items: input.items,
    currency: input.currency,
    totalAmount: input.totalAmount,
  });

  if (!isVedaGatewayConfigured()) {
    return res.json(fallback);
  }

  const itemSummary = (input.items || [])
    .map((item) => plainText(item.description))
    .filter(Boolean)
    .slice(0, 6)
    .join("; ");

  const prompt = `Write one short business email. Return only JSON {"subject":"...","body":"..."} with no markdown.
Subject format: "${input.docType} for [2-3 word topic] | ${input.companyName}"
Body: Dear ${input.customerName}, then a blank line, one sentence about ${input.docType} ${input.docNumber}, a blank line, "Please do not hesitate to contact us if you have any questions.", a blank line, "Best regards," then ${input.companyName}.
Items: ${itemSummary || "none"}`;

  try {
    const raw = await vedaChat(prompt, { timeoutMs: 12_000, retries: 0 });
    const parsed = parseModelEmail(raw);
    if (!parsed?.subject || !parsed.body) return res.json(fallback);
    return res.json({ subject: parsed.subject, body: parsed.body });
  } catch {
    return res.json(fallback);
  }
});

export default router;
