import { Router, type IRouter } from "express";
import { db, pool, debitNotesTable, usersTable, vendorsTable, settingsTable } from "@workspace/db";
import { eq, desc, inArray, ilike, and, sql } from "drizzle-orm";
import { nextDocNumber } from "../lib/running-numbers.js";
import { logAudit } from "../lib/audit.js";
import { applyVoucherAttachment, sendVoucherFile, VOUCHER_UPLOAD_FOLDERS } from "../lib/operations-upload.js";
import { reverseDebitNoteStock, syncDebitNoteStock } from "../lib/debit-note-stock.js";
import { postDebitNoteJE, reverseDebitNoteJE } from "../lib/debit-note-auto-post.js";
import { softDeleteById } from "../lib/soft-delete.js";
import { ensureCompanyDocumentTables } from "../lib/company-database.js";
import { healDebitCreditNoteColumns } from "../lib/heal-debit-credit-note-columns.js";
import { extractPostgresError, sanitizeErrorMessage } from "../lib/safe-error.js";

function isMissingSchemaError(err: unknown): boolean {
  const { pgCode } = extractPostgresError(err);
  const msg = err instanceof Error ? err.message : String(err);
  return pgCode === "42P01" || pgCode === "42703" || /does not exist|Failed query/i.test(msg);
}

async function withDocumentSchemaRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    await healDebitCreditNoteColumns(pool);
    await ensureCompanyDocumentTables(pool).catch(() => undefined);
    return await fn();
  }
}

async function postConfirmedSideEffects(opts: {
  doc: any;
  userId: number;
  username?: string;
  log?: any;
  /** When true, leave the DN row and only report the error (PUT path). */
  keepOnFailure?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { doc, userId, username, log, keepOnFailure } = opts;
  try {
    await syncDebitNoteStock({
      companyId: doc.companyId,
      debitNoteId: doc.id,
      dnNumber: doc.dnNumber,
      items: (doc.items as any[]) || [],
      userId,
      username,
      issueDate: doc.issueDate,
    });
  } catch (e: any) {
    return { ok: false, error: e.message || "Failed to post debit note stock return" };
  }
  try {
    await postDebitNoteJE({
      id: doc.id,
      companyId: doc.companyId,
      dnNumber: doc.dnNumber,
      customerName: doc.customerName,
      issueDate: doc.issueDate,
      totalAmount: doc.totalAmount,
      tax: doc.tax,
      taxRate: doc.taxRate,
      currency: doc.currency,
    }, userId, log);
  } catch (e: any) {
    try {
      await reverseDebitNoteStock({
        companyId: doc.companyId,
        debitNoteId: doc.id,
        dnNumber: doc.dnNumber,
        userId,
        username,
      });
    } catch { /* best-effort */ }
    if (!keepOnFailure) {
      /* caller may delete the row */
    }
    return { ok: false, error: e.message || "Failed to post debit note journal entry" };
  }
  return { ok: true };
}

declare module "express-session" {
  interface SessionData {
    userId?: number;
    companyId?: number;
    isAdmin?: boolean;
  }
}

const router: IRouter = Router();

function requireAuth(req: any, res: any): boolean {
  if (!req.session.userId) { res.status(401).json({ error: "Not authenticated" }); return false; }
  return true;
}

function requireCompany(req: any, res: any): boolean {
  if (!req.session.companyId) {
    res.status(400).json({ error: "No company selected." });
    return false;
  }
  return true;
}

function parseDoc(doc: any) {
  return {
    ...doc,
    subtotal: parseFloat(doc.subtotal ?? "0"),
    discountAmount: parseFloat(doc.discountAmount ?? "0"),
    taxRate: parseFloat(doc.taxRate ?? "0"),
    tax: parseFloat(doc.tax ?? "0"),
    totalAmount: parseFloat(doc.totalAmount ?? "0"),
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
  };
}

function visibilityFilter(docs: any[], userId: number, isAdmin: boolean) {
  return docs.filter(d => !d.isPrivate || d.createdBy === userId || isAdmin);
}

async function withUsernames(docs: any[]): Promise<any[]> {
  const userIds = [...new Set(docs.map(d => d.createdBy))].filter(Boolean);
  let usernameMap: Record<number, string> = {};
  if (userIds.length > 0) {
    const users = await db.select({ id: usersTable.id, username: usersTable.username })
      .from(usersTable).where(inArray(usersTable.id, userIds));
    usernameMap = Object.fromEntries(users.map(u => [u.id, u.username]));
  }
  return docs.map(d => ({ ...d, createdByUsername: usernameMap[d.createdBy] || null }));
}

async function upsertVendor(companyId: number, name: string, address?: string | null, contactPerson?: string | null, contactEmail?: string | null) {
  if (!name?.trim()) return;
  const existing = await db.select({ id: vendorsTable.id }).from(vendorsTable)
    .where(and(eq(vendorsTable.companyId, companyId), ilike(vendorsTable.name, name.trim())))
    .limit(1);
  if (existing.length === 0) {
    await db.insert(vendorsTable).values({ companyId, name: name.trim(), address: address || null, contactPerson: contactPerson || null, contactEmail: contactEmail || null });
  }
}

// ── GET /debit-notes/stats ───────────────────────────────────────────────────
router.get("/debit-notes/stats", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  try {
    const companyId = req.session.companyId;
    const userId = req.session.userId!;
    const isAdmin = req.session.isAdmin ?? false;
    const all = await withDocumentSchemaRetry(() =>
      companyId
        ? db.select().from(debitNotesTable).where(and(eq(debitNotesTable.companyId, companyId), sql`COALESCE(${debitNotesTable.isDeleted}, 0) = 0`))
        : db.select().from(debitNotesTable).where(sql`COALESCE(${debitNotesTable.isDeleted}, 0) = 0`),
    );
    const visible = visibilityFilter(all, userId, isAdmin);
    res.json({
      total: visible.length,
      confirmed: visible.filter(x => x.status === "confirmed").length,
      draft: visible.filter(x => x.status === "draft").length,
      void: visible.filter(x => x.status === "void").length,
      totalValue: visible.filter(x => x.status !== "void").reduce((s, x) => s + parseFloat(x.totalAmount ?? "0"), 0),
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// ── GET /debit-notes ─────────────────────────────────────────────────────────
router.get("/debit-notes", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  try {
    await healDebitCreditNoteColumns(pool);
    const companyId = req.session.companyId;
    const userId = req.session.userId!;
    const isAdmin = req.session.isAdmin ?? false;

    const all = await withDocumentSchemaRetry(() =>
      companyId
        ? db.select().from(debitNotesTable).where(and(eq(debitNotesTable.companyId, companyId), sql`COALESCE(${debitNotesTable.isDeleted}, 0) = 0`)).orderBy(desc(debitNotesTable.createdAt))
        : db.select().from(debitNotesTable).where(sql`COALESCE(${debitNotesTable.isDeleted}, 0) = 0`).orderBy(desc(debitNotesTable.createdAt)),
    );

    const visible = visibilityFilter(all, userId, isAdmin);
    const withNames = await withUsernames(visible);
    res.json(withNames.map(parseDoc));
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// ── POST /debit-notes ────────────────────────────────────────────────────────
router.post("/debit-notes", async (req, res): Promise<void> => {
  if (!requireAuth(req, res) || !requireCompany(req, res)) return;
  const companyId = req.session.companyId!;
  const userId = req.session.userId!;

  const {
    customerName, customerAddress, contactPerson, contactEmail,
    refInvNumber, soId, soNumber, reason, issueDate, vendorInvoiceDate, currency,
    paymentTerms, notes, isPrivate,
    items, subtotal, discountAmount, taxRate, tax, totalAmount,
    status,
  } = req.body;

  if (!customerName?.trim()) { res.status(400).json({ error: "Vendor name is required" }); return; }

  try {
    await healDebitCreditNoteColumns(pool);
    await ensureCompanyDocumentTables(pool).catch(() => undefined);
    const dnNumber = await nextDocNumber("dn", companyId);
    const attachment = await applyVoucherAttachment(req.body, VOUCHER_UPLOAD_FOLDERS.debitNote);

    const [doc] = await withDocumentSchemaRetry(() =>
      db.insert(debitNotesTable).values({
        dnNumber,
        companyId,
        customerName: customerName.trim(),
        customerAddress: customerAddress || null,
        contactPerson: contactPerson || null,
        contactEmail: contactEmail || null,
        refInvNumber: refInvNumber || null,
        soId: soId ? Number(soId) : null,
        soNumber: soNumber || null,
        reason: reason || null,
        issueDate: issueDate || null,
        vendorInvoiceDate: vendorInvoiceDate || null,
        currency: currency || "SGD",
        paymentTerms: paymentTerms || null,
        notes: notes || null,
        isPrivate: isPrivate ?? false,
        items: items ?? [],
        subtotal: String(subtotal ?? 0),
        discountAmount: String(discountAmount ?? 0),
        taxRate: String(taxRate ?? 9),
        tax: String(tax ?? 0),
        totalAmount: String(totalAmount ?? 0),
        status: status === "confirmed" ? "confirmed" : "draft",
        createdBy: userId,
        ...attachment,
      }).returning(),
    );

    if (doc.status === "confirmed") {
      const posted = await postConfirmedSideEffects({
        doc,
        userId,
        username: (req.session as any).username,
        log: req.log,
      });
      if (!posted.ok) {
        await db.delete(debitNotesTable).where(eq(debitNotesTable.id, doc.id));
        res.status(400).json({ error: posted.error });
        return;
      }
    }

    await upsertVendor(companyId, customerName, customerAddress, contactPerson, contactEmail);
    logAudit({ req, action: "create", entityType: "debit_note", entityId: doc.id, entityLabel: doc.dnNumber });
    res.status(201).json(parseDoc(doc));
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

router.get("/debit-notes/:id/attachment", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const [doc] = await db.select().from(debitNotesTable).where(eq(debitNotesTable.id, id));
  if (!doc) { res.status(404).json({ error: "Debit note not found" }); return; }
  sendVoucherFile(res, doc.attachmentPath, VOUCHER_UPLOAD_FOLDERS.debitNote, doc.attachmentName);
});

// ── GET /debit-notes/:id ─────────────────────────────────────────────────────
router.get("/debit-notes/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [doc] = await db.select().from(debitNotesTable).where(and(eq(debitNotesTable.id, id), sql`COALESCE(${debitNotesTable.isDeleted}, 0) = 0`));
  if (!doc) { res.status(404).json({ error: "Debit note not found" }); return; }

  const userId = req.session.userId!;
  const isAdmin = req.session.isAdmin ?? false;
  if (doc.isPrivate && doc.createdBy !== userId && !isAdmin) {
    res.status(403).json({ error: "Access denied" }); return;
  }

  const [creator] = await db.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, doc.createdBy));
  res.json({ ...parseDoc(doc), createdByUsername: creator?.username || null });
});

// ── PUT /debit-notes/:id ─────────────────────────────────────────────────────
router.put("/debit-notes/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(debitNotesTable).where(eq(debitNotesTable.id, id));
  if (!existing) { res.status(404).json({ error: "Debit note not found" }); return; }

  const userId = req.session.userId!;
  const isAdmin = req.session.isAdmin ?? false;
  if (existing.status === "confirmed" && !isAdmin) {
    res.status(403).json({ error: "Only admins can edit confirmed debit notes" }); return;
  }
  if (existing.isPrivate && existing.createdBy !== userId && !isAdmin) {
    res.status(403).json({ error: "Access denied" }); return;
  }

  const {
    customerName, customerAddress, contactPerson, contactEmail,
    refInvNumber, reason, issueDate, vendorInvoiceDate, currency,
    paymentTerms, notes, isPrivate,
    items, subtotal, discountAmount, taxRate, tax, totalAmount,
    status,
  } = req.body;

  if (!customerName?.trim()) { res.status(400).json({ error: "Vendor name is required" }); return; }

  try {
    await ensureCompanyDocumentTables(pool);
    const attachment = await applyVoucherAttachment(req.body, VOUCHER_UPLOAD_FOLDERS.debitNote, existing.attachmentPath);

    const nextStatus = status === "confirmed" ? "confirmed" : (status === "void" ? "void" : "draft");

    const [doc] = await withDocumentSchemaRetry(() =>
      db.update(debitNotesTable).set({
        customerName: customerName.trim(),
        customerAddress: customerAddress || null,
        contactPerson: contactPerson || null,
        contactEmail: contactEmail || null,
        refInvNumber: refInvNumber || null,
        reason: reason || null,
        issueDate: issueDate || null,
        vendorInvoiceDate: vendorInvoiceDate || null,
        currency: currency || "SGD",
        paymentTerms: paymentTerms || null,
        notes: notes || null,
        isPrivate: isPrivate ?? existing.isPrivate,
        items: items ?? existing.items,
        subtotal: String(subtotal ?? 0),
        discountAmount: String(discountAmount ?? 0),
        taxRate: String(taxRate ?? 9),
        tax: String(tax ?? 0),
        totalAmount: String(totalAmount ?? 0),
        status: nextStatus,
        ...attachment,
      }).where(eq(debitNotesTable.id, id)).returning(),
    );

    if (doc.status === "confirmed") {
      const posted = await postConfirmedSideEffects({
        doc,
        userId,
        username: (req.session as any).username,
        log: req.log,
        keepOnFailure: true,
      });
      if (!posted.ok) {
        // Roll status back to draft so the user can fix lines / accounts and retry
        await db.update(debitNotesTable).set({ status: "draft" }).where(eq(debitNotesTable.id, id));
        res.status(400).json({ error: posted.error, debitNoteId: doc.id, dnNumber: doc.dnNumber });
        return;
      }
    } else if (existing.status === "confirmed" && doc.status === "draft") {
      await reverseDebitNoteStock({
        companyId: existing.companyId,
        debitNoteId: doc.id,
        dnNumber: doc.dnNumber,
        userId,
        username: (req.session as any).username,
      }).catch(() => undefined);
      await reverseDebitNoteJE(doc.id, existing.companyId, req.log);
    }

    await upsertVendor(existing.companyId, customerName, customerAddress, contactPerson, contactEmail);
    logAudit({ req, action: "update", entityType: "debit_note", entityId: doc.id, entityLabel: doc.dnNumber });
    const [fresh] = await db.select().from(debitNotesTable).where(eq(debitNotesTable.id, id));
    res.json(parseDoc(fresh || doc));
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// ── POST /debit-notes/:id/confirm ────────────────────────────────────────────
router.post("/debit-notes/:id/confirm", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(debitNotesTable).where(eq(debitNotesTable.id, id));
  if (!existing) { res.status(404).json({ error: "Debit note not found" }); return; }
  if (existing.status === "confirmed") { res.status(400).json({ error: "Already confirmed" }); return; }
  if (existing.status === "void") { res.status(400).json({ error: "Cannot confirm a voided debit note" }); return; }

  const posted = await postConfirmedSideEffects({
    doc: existing,
    userId: req.session.userId!,
    username: (req.session as any).username,
    log: req.log,
    keepOnFailure: true,
  });
  if (!posted.ok) {
    res.status(400).json({ error: posted.error });
    return;
  }

  const [doc] = await db.update(debitNotesTable).set({ status: "confirmed" }).where(eq(debitNotesTable.id, id)).returning();
  logAudit({ req, action: "update", entityType: "debit_note", entityId: doc.id, entityLabel: `${doc.dnNumber} confirmed` });
  res.json(parseDoc(doc));
});

// ── POST /debit-notes/:id/void ───────────────────────────────────────────────
router.post("/debit-notes/:id/void", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const isAdmin = req.session.isAdmin ?? false;
  if (!isAdmin) { res.status(403).json({ error: "Only admins can void debit notes" }); return; }

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(debitNotesTable).where(eq(debitNotesTable.id, id));
  if (!existing) { res.status(404).json({ error: "Debit note not found" }); return; }
  if (existing.status === "void") { res.status(400).json({ error: "Already voided" }); return; }

  try {
    if (existing.status === "confirmed") {
      await reverseDebitNoteStock({
        companyId: existing.companyId,
        debitNoteId: existing.id,
        dnNumber: existing.dnNumber,
        userId: req.session.userId,
        username: (req.session as any).username,
      });
      await reverseDebitNoteJE(existing.id, existing.companyId, req.log);
    }
  } catch (e: any) {
    res.status(400).json({ error: e.message || "Failed to reverse debit note stock" });
    return;
  }

  const { reason } = req.body;
  const [doc] = await db.update(debitNotesTable).set({ status: "void", voidReason: reason || null }).where(eq(debitNotesTable.id, id)).returning();
  logAudit({ req, action: "update", entityType: "debit_note", entityId: doc.id, entityLabel: `${doc.dnNumber} voided` });
  res.json(parseDoc(doc));
});

// ── DELETE /debit-notes/:id (draft only) ─────────────────────────────────────
router.delete("/debit-notes/:id", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;

  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [existing] = await db.select().from(debitNotesTable).where(and(eq(debitNotesTable.id, id), sql`COALESCE(${debitNotesTable.isDeleted}, 0) = 0`));
  if (!existing) { res.status(404).json({ error: "Debit note not found" }); return; }
  if (existing.status === "void") { res.status(400).json({ error: "Cannot delete a voided debit note." }); return; }

  if (existing.status === "confirmed") {
    try {
      await reverseDebitNoteStock({
        companyId: existing.companyId,
        debitNoteId: id,
        dnNumber: existing.dnNumber,
        userId: req.session.userId!,
        username: (req.session as any).username,
      });
    } catch (stockErr: any) {
      req.log?.warn?.({ err: stockErr }, "Debit note stock reverse failed on delete");
    }
    await reverseDebitNoteJE(id, existing.companyId, req.log);
  }

  const ok = await softDeleteById(pool, "debit_notes", { id, companyId: existing.companyId });
  if (!ok) { res.status(404).json({ error: "Debit note not found" }); return; }
  logAudit({ req, action: "delete", entityType: "debit_note", entityId: id, entityLabel: existing.dnNumber });
  res.json({ ok: true });
});

// ── POST /debit-notes/:id/mark-sent ─────────────────────────────────────────
router.post("/debit-notes/:id/mark-sent", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const { sentTo } = req.body;
  const emailStr = Array.isArray(sentTo) ? sentTo.join(", ") : (sentTo || null);
  const [doc] = await db.update(debitNotesTable).set({ emailSentTo: emailStr }).where(eq(debitNotesTable.id, id)).returning();
  if (!doc) { res.status(404).json({ error: "Not found" }); return; }
  logAudit({ req, action: "update", entityType: "debit_note", entityId: id, entityLabel: `${doc.dnNumber} marked sent` });
  res.json(parseDoc(doc));
});

// ── GET /debit-notes/:id/settings ────────────────────────────────────────────
router.get("/debit-notes/:id/settings", async (req, res): Promise<void> => {
  if (!requireAuth(req, res)) return;
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const [doc] = await db.select().from(debitNotesTable).where(eq(debitNotesTable.id, id));
  if (!doc) { res.status(404).json({ error: "Not found" }); return; }
  const [settings] = await db.select().from(settingsTable).where(eq(settingsTable.companyId, doc.companyId));
  res.json(settings ?? {});
});

export default router;
