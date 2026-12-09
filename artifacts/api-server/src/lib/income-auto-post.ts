/**
 * income-auto-post.ts
 *
 * Accrual-basis journal entries for the Income module (non-trade income).
 * Singapore IRAS-aligned — standard-rated, zero-rated, exempt, out-of-scope.
 *
 * ON INCOME CONFIRMED (standard-rated):
 *   DR Cash 1000 OR Bank 1010        = amount + gstAmount  → money received
 *   CR <revenue account>             = amount              → income recognised
 *   CR 2010 GST Output Tax Payable   = gstAmount           → output tax liability
 *
 * ON INCOME CONFIRMED (zero-rated / exempt / out-of-scope — no GST leg):
 *   DR Cash 1000 OR Bank 1010        = amount
 *   CR <revenue account>             = amount
 *
 * Cash vs Bank: paymentMethod === "cash" → 1000; otherwise → 1010.
 *
 * ON INCOME VOIDED → reverse the JE
 *
 * All functions are idempotent (safe to call multiple times).
 */

import { db, accountsTable, journalEntriesTable, journalLinesTable, incomeRecordsTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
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

async function getAccountById(id: number) {
  const [acct] = await db.select().from(accountsTable).where(eq(accountsTable.id, id)).limit(1);
  return acct ?? null;
}

function cashBankCodeForPaymentMethod(paymentMethod: string | null | undefined): "1000" | "1010" {
  return String(paymentMethod || "bank_transfer").toLowerCase() === "cash" ? "1000" : "1010";
}

// ── Income Confirmed ──────────────────────────────────────────────────────────

export async function postIncomeJE(
  income: {
    id: number;
    companyId: number;
    incomeDate: string;
    description: string;
    amount: number | string;
    gstAmount: number | string;
    gstTreatment: string;
    accountId?: number | null;
    paymentMethod?: string | null;
    currency?: string | null;
    exchangeRate?: string | number | null;
  },
  userId: number,
  log?: any,
): Promise<void> {
  await ensureAccountsSeeded(income.companyId);

  const periodCheck = await assertPeriodWritable(income.companyId, income.incomeDate);
  if (!periodCheck.ok) throw new Error(periodCheck.error);

  // Idempotency check — still repair debit cash/bank if payment method says cash vs bank
  const [existing] = await db.select({ id: journalEntriesTable.id })
    .from(journalEntriesTable)
    .where(and(
      eq(journalEntriesTable.companyId, income.companyId),
      eq(journalEntriesTable.refType, "income_record"),
      eq(journalEntriesTable.refId, income.id),
    ))
    .limit(1);
  if (existing) {
    await repairIncomeDebitAccount(existing.id, income.companyId, income.paymentMethod, log);
    return;
  }

  const moneyCode = cashBankCodeForPaymentMethod(income.paymentMethod);
  const moneyAcct = await getAccountByCode(income.companyId, moneyCode);
  // Fall back to account 4200 (Other Operating Revenue) if no accountId given
  const revenueAcct = income.accountId
    ? await getAccountById(income.accountId)
    : await getAccountByCode(income.companyId, "4200");

  if (!moneyAcct || !revenueAcct) {
    if (log) log.warn({ companyId: income.companyId, moneyCode }, "income-auto-post: cash/bank or revenue account not found");
    return;
  }

  const cur = income.currency;
  const fx = income.exchangeRate;
  const net        = toSgd(income.amount, cur, fx).toFixed(2);
  const gst        = toSgd(income.gstAmount ?? 0, cur, fx).toFixed(2);
  const gross      = (parseFloat(net) + parseFloat(gst)).toFixed(2);
  const isStdRated = income.gstTreatment === "standard_rated" && parseFloat(gst) > 0;
  const desc       = income.description;

  try {
    const [entry] = await db.insert(journalEntriesTable).values({
      companyId:   income.companyId,
      entryDate:   income.incomeDate,
      description: desc,
      refType:     "income_record",
      refId:       income.id,
      refNumber:   `INC-${income.id}`,
      status:      "posted",
      createdBy:   userId,
    }).returning();

    if (isStdRated) {
      const gstAcct = await getAccountByCode(income.companyId, "2010");
      if (!gstAcct) {
        if (log) log.warn({ companyId: income.companyId }, "income-auto-post: GST output account 2010 not found");
        return;
      }
      await db.insert(journalLinesTable).values([
        { journalEntryId: entry.id, accountId: moneyAcct.id,   description: desc, debit: gross, credit: "0.00" },
        { journalEntryId: entry.id, accountId: revenueAcct.id, description: desc, debit: "0.00", credit: net   },
        { journalEntryId: entry.id, accountId: gstAcct.id,     description: desc, debit: "0.00", credit: gst   },
      ]);
    } else {
      await db.insert(journalLinesTable).values([
        { journalEntryId: entry.id, accountId: moneyAcct.id,   description: desc, debit: net,   credit: "0.00" },
        { journalEntryId: entry.id, accountId: revenueAcct.id, description: desc, debit: "0.00", credit: net   },
      ]);
    }
  } catch (err) {
    if (log) log.error({ err, incomeId: income.id }, "income-auto-post: JE insert failed (non-fatal)");
  }
}

/** Move income JE debit line onto Cash 1000 or Bank 1010 to match paymentMethod. */
async function repairIncomeDebitAccount(
  journalEntryId: number,
  companyId: number,
  paymentMethod: string | null | undefined,
  log?: any,
): Promise<void> {
  const moneyCode = cashBankCodeForPaymentMethod(paymentMethod);
  const moneyAcct = await getAccountByCode(companyId, moneyCode);
  const otherCode = moneyCode === "1000" ? "1010" : "1000";
  const otherAcct = await getAccountByCode(companyId, otherCode);
  if (!moneyAcct) return;

  const lines = await db.select().from(journalLinesTable)
    .where(eq(journalLinesTable.journalEntryId, journalEntryId));
  const debitLine = lines.find((l) => (parseFloat(l.debit ?? "0") || 0) > 0.004);
  if (!debitLine) return;
  if (debitLine.accountId === moneyAcct.id) return;
  // Only rewrite when the debit is on the sibling cash/bank account (avoid touching revenue/GST)
  if (otherAcct && debitLine.accountId !== otherAcct.id) return;

  await db.update(journalLinesTable)
    .set({ accountId: moneyAcct.id })
    .where(eq(journalLinesTable.id, debitLine.id));
  if (log) {
    log.info(
      { journalEntryId, fromAccountId: debitLine.accountId, toAccountId: moneyAcct.id, moneyCode },
      "income-auto-post: repaired cash/bank debit account",
    );
  }
}

/**
 * Fix already-posted income JEs so cash receipts hit 1000 (Cash Received box)
 * and bank receipts hit 1010 (Bank Received box).
 */
export async function repairIncomeCashBankJEs(companyId: number, log?: any): Promise<number> {
  await ensureAccountsSeeded(companyId);
  const cashAcct = await getAccountByCode(companyId, "1000");
  const bankAcct = await getAccountByCode(companyId, "1010");
  if (!cashAcct || !bankAcct) return 0;

  const rows = await db
    .select({
      entryId: journalEntriesTable.id,
      paymentMethod: incomeRecordsTable.paymentMethod,
    })
    .from(journalEntriesTable)
    .innerJoin(
      incomeRecordsTable,
      and(
        eq(incomeRecordsTable.id, journalEntriesTable.refId),
        eq(incomeRecordsTable.companyId, companyId),
      ),
    )
    .where(
      and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.refType, "income_record"),
        eq(journalEntriesTable.status, "posted"),
        sql`${journalEntriesTable.reversalOfId} IS NULL`,
        sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
      ),
    );

  let fixed = 0;
  for (const row of rows) {
    const wantCash = String(row.paymentMethod || "").toLowerCase() === "cash";
    const target = wantCash ? cashAcct : bankAcct;
    const sibling = wantCash ? bankAcct : cashAcct;
    const lines = await db.select().from(journalLinesTable)
      .where(eq(journalLinesTable.journalEntryId, row.entryId));
    const debitLine = lines.find((l) => (parseFloat(l.debit ?? "0") || 0) > 0.004);
    if (!debitLine) continue;
    if (debitLine.accountId === target.id) continue;
    if (debitLine.accountId !== sibling.id) continue;
    await db.update(journalLinesTable)
      .set({ accountId: target.id })
      .where(eq(journalLinesTable.id, debitLine.id));
    fixed += 1;
  }
  if (fixed > 0 && log) {
    log.info({ companyId, fixed }, "income-auto-post: repaired income cash/bank JE debits");
  }
  return fixed;
}

// ── Income Voided / Deleted ───────────────────────────────────────────────────
// Soft-remove JE(s) from all statements — do NOT post a VOID reverse entry.

export async function reverseIncomeJE(
  incomeId: number,
  companyId: number,
  _description: string,
  _userId: number,
  log?: any,
): Promise<void> {
  const { removeJournalEntriesForRef } = await import("./journal-entry-remove.js");
  await removeJournalEntriesForRef({
    companyId,
    refType: "income_record",
    refId: incomeId,
    log,
  });
}
