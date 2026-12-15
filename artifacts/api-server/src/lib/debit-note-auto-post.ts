/**
 * debit-note-auto-post.ts
 *
 * Accrual JE for confirmed Debit Notes (vendor purchase returns).
 * Reverse of a vendor invoice accrual:
 *   DR 2000 Accounts Payable     = total
 *   CR COGS / expense (5000)     = net
 *   CR 1110 GST Input Tax        = gst   (when standard-rated GST > 0)
 */

import { db, accountsTable, journalEntriesTable, journalLinesTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { ensureAccountsSeeded } from "./accounts-seed.js";
import { assertPeriodWritable } from "./financial-year.js";
import { toSgd } from "./exchange-rate.js";

async function getAccountByCode(companyId: number, code: string) {
  const [acct] = await db.select()
    .from(accountsTable)
    .where(and(eq(accountsTable.companyId, companyId), eq(accountsTable.code, code)))
    .limit(1);
  return acct ?? null;
}

export async function postDebitNoteJE(
  dn: {
    id: number;
    companyId: number;
    dnNumber: string;
    customerName: string;
    issueDate?: string | null;
    totalAmount: number | string;
    tax?: number | string;
    taxRate?: number | string;
    currency?: string | null;
  },
  userId: number,
  log?: any,
): Promise<void> {
  await ensureAccountsSeeded(dn.companyId);

  const entryDate = dn.issueDate || new Date().toISOString().split("T")[0];
  const periodCheck = await assertPeriodWritable(dn.companyId, entryDate);
  if (!periodCheck.ok) throw new Error(periodCheck.error);

  const [existingActive] = await db.select({ id: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, dn.companyId),
      eq(journalEntriesTable.refType, "debit_note"),
      eq(journalEntriesTable.refId, dn.id),
      eq(journalEntriesTable.status, "posted"),
      sql`${journalEntriesTable.reversalOfId} IS NULL`,
      sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
    ))
    .limit(1);
  if (existingActive) return;

  const apAcct = await getAccountByCode(dn.companyId, "2000");
  const cogsAcct = await getAccountByCode(dn.companyId, "5000")
    ?? await getAccountByCode(dn.companyId, "1200");
  if (!apAcct || !cogsAcct) {
    if (log) log.warn({ companyId: dn.companyId, dnNumber: dn.dnNumber }, "debit-note-auto-post: AP or COGS account not found");
    return;
  }

  const cur = dn.currency;
  const total = toSgd(dn.totalAmount, cur, 1);
  const gst = toSgd(dn.tax ?? "0", cur, 1);
  const net = parseFloat((total - gst).toFixed(2));
  const taxRate = Number(dn.taxRate) || 0;
  const withGst = taxRate > 0 && gst > 0;
  const desc = `Debit Note ${dn.dnNumber} — ${dn.customerName}`;

  const lineValues = async (journalEntryId: number) => {
    if (withGst) {
      const inputTaxAcct = await getAccountByCode(dn.companyId, "1110");
      if (inputTaxAcct) {
        return [
          { journalEntryId, accountId: apAcct.id, description: desc, debit: total.toFixed(2), credit: "0.00" },
          { journalEntryId, accountId: cogsAcct.id, description: desc, debit: "0.00", credit: net.toFixed(2) },
          { journalEntryId, accountId: inputTaxAcct.id, description: desc, debit: "0.00", credit: gst.toFixed(2) },
        ];
      }
    }
    return [
      { journalEntryId, accountId: apAcct.id, description: desc, debit: total.toFixed(2), credit: "0.00" },
      { journalEntryId, accountId: cogsAcct.id, description: desc, debit: "0.00", credit: total.toFixed(2) },
    ];
  };

  try {
    const [husk] = await db.select({ id: journalEntriesTable.id })
      .from(journalEntriesTable)
      .where(and(
        eq(journalEntriesTable.companyId, dn.companyId),
        eq(journalEntriesTable.refType, "debit_note"),
        eq(journalEntriesTable.refId, dn.id),
        sql`${journalEntriesTable.reversalOfId} IS NULL`,
      ))
      .limit(1);

    let entryId: number;
    if (husk) {
      await db.update(journalEntriesTable)
        .set({
          isDeleted: 0,
          status: "posted",
          entryDate,
          description: desc,
          refNumber: dn.dnNumber,
          createdBy: userId,
        })
        .where(eq(journalEntriesTable.id, husk.id));
      await db.delete(journalLinesTable).where(eq(journalLinesTable.journalEntryId, husk.id));
      entryId = husk.id;
    } else {
      const [entry] = await db.insert(journalEntriesTable).values({
        companyId: dn.companyId,
        entryDate,
        description: desc,
        refType: "debit_note",
        refId: dn.id,
        refNumber: dn.dnNumber,
        status: "posted",
        createdBy: userId,
      }).returning();
      entryId = entry.id;
    }

    await db.insert(journalLinesTable).values(await lineValues(entryId));
  } catch (err) {
    if (log) log.error({ err, dnNumber: dn.dnNumber }, "debit-note-auto-post: JE insert failed");
    throw err;
  }
}

export async function reverseDebitNoteJE(
  dnId: number,
  companyId: number,
  log?: any,
): Promise<void> {
  try {
    await ensureAccountsSeeded(companyId);
    const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
    await removeJournalEntriesForRef({
      companyId,
      refType: "debit_note",
      refId: dnId,
      log,
    });
  } catch (err) {
    if (log) log.warn({ err, dnId }, "debit-note-auto-post: remove JE skipped (non-fatal)");
  }
}
