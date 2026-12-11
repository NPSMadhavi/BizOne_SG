/**
 * Income & Expenses — cash & bank view from posted journal entries.
 * Only journals that touch Cash or Bank are included (receivables / payables /
 * depreciation accruals without cash movement are excluded). GST / BS /
 * transfer / capital / loan principal stay out of income/expense totals.
 */
import { db, accountsTable, journalEntriesTable, journalLinesTable } from "@workspace/db";
import { and, asc, eq, sql } from "drizzle-orm";

const CASH_CODES = new Set(["1000", "1030"]);
const BANK_CODES = new Set(["1010", "1020"]);
/** GST / AR / AP / inventory — never treated as cash or bank */
const NON_CASH_BANK_CODES = new Set([
  "1100", "1110", "1111", "1112", "1113", "1120", "1200", "1300", "1400",
  "2000", "2010", "2011", "2012", "2013", "2040", "2050",
]);
const GST_CODES = new Set(["1110", "1111", "1112", "1113", "2010", "2011", "2012", "2013"]);

type AcctRef = { code: string; name: string; type?: string | null; subType?: string | null };

export function isCashAccount(acct: AcctRef | undefined | null): boolean {
  if (!acct?.code) return false;
  if (NON_CASH_BANK_CODES.has(acct.code) || GST_CODES.has(acct.code)) return false;
  // Chart codes 1000 / 1030 are always Cash (never Bank) — drives Cash Received / Cash Payments
  if (CASH_CODES.has(String(acct.code).trim())) return true;
  const n = String(acct.name || "");
  if (/cash\s*&\s*cash\s*equivalents|cash\s+equivalents/i.test(n)) return true;
  if (/cash\s*at\s*bank/i.test(n)) return false;
  // "bank" in the name means bank GL — except pure cash labels above
  if (/\bbank\b/i.test(n)) return false;
  return /petty\s*cash|^cash\b|cash\s*(on\s*hand|&|and)\s*cash/i.test(n);
}

export function isBankAccount(acct: AcctRef | undefined | null): boolean {
  if (!acct?.code) return false;
  if (NON_CASH_BANK_CODES.has(acct.code) || GST_CODES.has(acct.code)) return false;
  if (BANK_CODES.has(acct.code)) return true;
  if (isCashAccount(acct)) return false;
  const n = String(acct.name || "");
  // Custom bank GL accounts (Bank Reconciliation / Chart of Accounts)
  if (/cash\s*at\s*bank|\bbank\b|uob|ocbc|dbs|posb|maybank|hsbc|citi|standard\s*chartered|giro|cheque|checking|savings|xxxx|account\s*no/i.test(n)) {
    return true;
  }
  if (/^\d{4,}$/.test(acct.code) && /bank|uob|ocbc|dbs/i.test(n)) return true;
  // Asset accounts labelled like cash/bank opening balances helper
  if ((acct.type === "asset" || !acct.type) && /\bbank\b/i.test(n)) return true;
  return false;
}

export function isCashOrBankAccount(acct: AcctRef | undefined | null): boolean {
  return isCashAccount(acct) || isBankAccount(acct);
}

const REF_SOURCE: Record<string, string> = {
  invoice: "Sales Invoice",
  invoice_payment: "AR Collection",
  credit_note: "Credit Note",
  vendor_invoice: "Vendor Invoice",
  vendor_payment: "AP Payment",
  debit_note: "Debit Note",
  expense: "Expense",
  income_record: "Income",
  payroll: "Payroll",
  cpf: "CPF Payment",
  asset_depreciation: "Depreciation",
  manual: "Journal Entry",
  bank_recon: "Bank Reconciliation",
  pos_sale: "Point of Sale",
};

export type IeTxnType = "income" | "expense";
export type IePaymentMethod = "cash" | "bank" | "accrual" | "mixed";

export interface IeTransaction {
  id: string;
  journalEntryId: number;
  entryDate: string;
  reference: string;
  description: string;
  sourceModule: string;
  party: string;
  category: string;
  categoryCode: string;
  transactionType: IeTxnType;
  paymentMethod: IePaymentMethod;
  accountCode: string;
  accountName: string;
  incomeAmount: number;
  expenseAmount: number;
  netAmount: number;
  status: string;
  refType: string;
  refId: number | null;
}

export interface IeCategoryBucket {
  code: string;
  name: string;
  category: string;
  amount: number;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function mapIncomeCategory(code: string, name: string, subType: string | null): string {
  if (code === "4000" || /sales revenue/i.test(name)) return "Sales Income";
  if (code === "4100" || /service revenue/i.test(name)) return "Service Income";
  if (code === "4300" || /interest income/i.test(name)) return "Interest Income";
  if (code === "4200" || subType === "other_income" || /other operating/i.test(name)) return "Other Operating Income";
  if (subType === "sales") return "Sales Income";
  return "Other Non-Operating Income";
}

function mapExpenseCategory(code: string, name: string, subType: string | null): string {
  const n = name.toLowerCase();
  if (subType === "cost_of_sales" || code.startsWith("5")) return "Purchase Expenses";
  if (code === "6000" || /salaries|wages/i.test(n)) return "Salaries and Wages";
  if (code === "6010" || /cpf.*employer|employer.*cpf/i.test(n)) return "CPF Employer Contributions";
  if (code === "6100" || /^rent/i.test(n)) return "Office Rent";
  if (code === "6110" || /electricity|water|utilities/i.test(n)) return "Utilities";
  if (code === "6300" || /telephone|internet/i.test(n)) return "Internet and Telephone";
  if (code === "6600" || /travel|transport/i.test(n)) return "Transportation";
  if (code === "6500" || /marketing|advertis/i.test(n)) return "Marketing and Advertising";
  if (/software|subscription/i.test(n)) return "Software and Subscriptions";
  if (code === "6800" || /bank charge/i.test(n)) return "Bank Charges";
  if (code === "6400" || /professional fee/i.test(n)) return "Professional Fees";
  if (code === "7000" || /repair|maintenance/i.test(n)) return "Repairs and Maintenance";
  if (code === "6700" || /depreciation/i.test(n)) return "Depreciation";
  if (/interest expense|interest on/i.test(n)) return "Interest Expenses";
  return "Other Operating Expenses";
}

function sourceFromRef(refType: string | null | undefined): string {
  if (!refType) return "Journal Entry";
  return REF_SOURCE[refType] || refType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function partyFromDescription(desc: string, refType: string): string {
  const d = String(desc || "");
  const m =
    d.match(/—\s*(.+?)(?:\s*\(|$)/) ||
    d.match(/-\s*(.+?)(?:\s*\(|$)/) ||
    d.match(/for\s+(.+)$/i);
  let party = m?.[1]?.trim() || "";
  // Strip period / date ranges: "Name — 2026-10-01 to 2026-10-31"
  party = party
    .replace(/\s*[—–-]\s*\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\s*$/i, "")
    .replace(/\s+\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\s*$/i, "")
    .replace(/\s*\(\d{4}-\d{2}-\d{2}\s*(?:to|–|-)\s*\d{4}-\d{2}-\d{2}\)\s*$/i, "")
    .trim();
  if (party) return party.slice(0, 120);
  if (refType === "payroll" || refType === "cpf") return "Employees / CPF";
  return "—";
}

async function loadPostedEntries(companyId: number, fromDate: string | null, toDate: string | null) {
  return db
    .select({
      id: journalEntriesTable.id,
      entryDate: journalEntriesTable.entryDate,
      description: journalEntriesTable.description,
      refType: journalEntriesTable.refType,
      refId: journalEntriesTable.refId,
      refNumber: journalEntriesTable.refNumber,
      status: journalEntriesTable.status,
    })
    .from(journalEntriesTable)
    .where(
      and(
        eq(journalEntriesTable.companyId, companyId),
        eq(journalEntriesTable.status, "posted"),
        sql`${journalEntriesTable.reversalOfId} IS NULL`,
        sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
        sql`COALESCE(${journalEntriesTable.refType}, '') NOT IN ('fy_opening', 'ledger_ob_adjust')`,
        ...(fromDate ? [sql`${journalEntriesTable.entryDate} >= ${fromDate}`] : []),
        ...(toDate ? [sql`${journalEntriesTable.entryDate} <= ${toDate}`] : []),
      ),
    )
    .orderBy(asc(journalEntriesTable.entryDate), asc(journalEntriesTable.id));
}

async function loadAccounts(companyId: number) {
  // Include inactive — JE lines may still point at them; dropping them drops cash/bank detection.
  const rows = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.companyId, companyId));
  const byId = new Map(rows.map((a) => [a.id, a]));
  const byCode = new Map(rows.map((a) => [a.code, a]));
  return { rows, byId, byCode };
}

function isPureCashBankTransfer(
  lines: { accountId: number; debit: string | null; credit: string | null }[],
  byId: Map<number, AcctRef>,
): boolean {
  if (lines.length === 0) return false;
  return lines.every((l) => isCashOrBankAccount(byId.get(l.accountId)));
}

export async function buildIncomeExpenseTransactions(
  companyId: number,
  fromDate: string | null,
  toDate: string | null,
  filters?: {
    type?: "income" | "expense" | "all";
    category?: string;
    paymentMethod?: string;
    sourceModule?: string;
    search?: string;
  },
): Promise<IeTransaction[]> {
  const { byId } = await loadAccounts(companyId);
  const entries = await loadPostedEntries(companyId, fromDate, toDate);
  if (entries.length === 0) return [];

  const entryIds = entries.map((e) => e.id);
  const allLines = await db
    .select()
    .from(journalLinesTable)
    .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${entryIds.join(",")}]::int[]`)})`);

  const linesByEntry = new Map<number, typeof allLines>();
  for (const l of allLines) {
    const list = linesByEntry.get(l.journalEntryId) || [];
    list.push(l);
    linesByEntry.set(l.journalEntryId, list);
  }

  const out: IeTransaction[] = [];

  for (const entry of entries) {
    const lines = linesByEntry.get(entry.id) || [];
    // Pure non-cash accruals (depreciation, unpaid invoices, etc.) — no cash movement.
    if (entry.refType === "asset_depreciation") continue;
    if (isPureCashBankTransfer(lines, byId)) continue;

    let hasCash = false;
    let hasBank = false;
    let cashBankNet = 0; // debit − credit across cash/bank lines (money in > 0)
    for (const l of lines) {
      const acct = byId.get(l.accountId);
      if (!acct) continue;
      if (isCashAccount(acct)) {
        hasCash = true;
        cashBankNet += (parseFloat(l.debit ?? "0") || 0) - (parseFloat(l.credit ?? "0") || 0);
      } else if (isBankAccount(acct)) {
        hasBank = true;
        cashBankNet += (parseFloat(l.debit ?? "0") || 0) - (parseFloat(l.credit ?? "0") || 0);
      }
    }
    const paymentMethod: IePaymentMethod =
      hasCash && hasBank ? "mixed" : hasCash ? "cash" : hasBank ? "bank" : "accrual";

    // Only journals that actually move Cash / Bank.
    if (paymentMethod === "accrual" || (!hasCash && !hasBank)) continue;
    if (Math.abs(cashBankNet) < 0.005) continue;

    // Prefer P&L lines when present (cash sale / cash expense / POS).
    const pnlLines = lines.filter((l) => {
      const acct = byId.get(l.accountId);
      return acct && (acct.type === "revenue" || acct.type === "expense") && !GST_CODES.has(acct.code);
    });

    if (pnlLines.length > 0) {
      for (const l of pnlLines) {
        const acct = byId.get(l.accountId)!;
        const debit = parseFloat(l.debit ?? "0") || 0;
        const credit = parseFloat(l.credit ?? "0") || 0;

        let incomeAmount = 0;
        let expenseAmount = 0;
        let transactionType: IeTxnType;

        if (acct.type === "revenue") {
          const net = credit - debit;
          if (Math.abs(net) < 0.005) continue;
          incomeAmount = round2(net);
          transactionType = "income";
        } else {
          const net = debit - credit;
          if (Math.abs(net) < 0.005) continue;
          expenseAmount = round2(net);
          transactionType = "expense";
        }

        const category =
          transactionType === "income"
            ? mapIncomeCategory(acct.code, acct.name, acct.subType ?? null)
            : mapExpenseCategory(acct.code, acct.name, acct.subType ?? null);

        const desc = l.description || entry.description || "";
        out.push({
          id: `${entry.id}-${l.id}`,
          journalEntryId: entry.id,
          entryDate: String(entry.entryDate).slice(0, 10),
          reference: entry.refNumber || `JE-${entry.id}`,
          description: desc,
          sourceModule: sourceFromRef(entry.refType),
          party: partyFromDescription(desc, entry.refType || ""),
          category,
          categoryCode: acct.code,
          transactionType,
          paymentMethod,
          accountCode: acct.code,
          accountName: acct.name,
          incomeAmount,
          expenseAmount,
          netAmount: round2(incomeAmount - expenseAmount),
          status: entry.status || "posted",
          refType: entry.refType || "manual",
          refId: entry.refId ?? null,
        });
      }
      continue;
    }

    // No P&L lines (AR collection, AP payment, payroll net, bank fees on BS, etc.):
    // cash-basis — money in = income, money out = expense. Label from largest contra account.
    let contra: { code: string; name: string; type: string | null; subType: string | null; abs: number } | null = null;
    for (const l of lines) {
      const acct = byId.get(l.accountId);
      if (!acct || isCashOrBankAccount(acct) || GST_CODES.has(acct.code)) continue;
      const abs = Math.abs((parseFloat(l.debit ?? "0") || 0) - (parseFloat(l.credit ?? "0") || 0));
      if (!contra || abs > contra.abs) {
        contra = { code: acct.code, name: acct.name, type: acct.type, subType: acct.subType ?? null, abs };
      }
    }

    const moneyIn = cashBankNet > 0;
    const amount = round2(Math.abs(cashBankNet));
    const transactionType: IeTxnType = moneyIn ? "income" : "expense";
    const contraCode = contra?.code || (moneyIn ? "RECV" : "PAY");
    const contraName = contra?.name || (moneyIn ? "Cash / Bank Receipt" : "Cash / Bank Payment");
    const category = moneyIn
      ? (contra?.type === "revenue"
          ? mapIncomeCategory(contra.code, contra.name, contra.subType)
          : contra?.code === "1100" || /receivable|debtor/i.test(contraName)
            ? "Collections (AR)"
            : paymentMethod === "cash"
              ? "Other Cash Receipts"
              : "Other Bank Receipts")
      : (contra?.type === "expense"
          ? mapExpenseCategory(contra.code, contra.name, contra.subType)
          : contra?.code === "2000" || /payable|creditor/i.test(contraName)
            ? "Payments (AP)"
            : /salary|payroll|cpf/i.test(contraName) || entry.refType === "payroll" || entry.refType === "cpf"
              ? "Salaries and Wages"
              : paymentMethod === "cash"
                ? "Other Cash Payments"
                : "Other Bank Payments");

    const desc = entry.description || lines.map((l) => l.description).find(Boolean) || "";
    out.push({
      id: `${entry.id}-cashbank`,
      journalEntryId: entry.id,
      entryDate: String(entry.entryDate).slice(0, 10),
      reference: entry.refNumber || `JE-${entry.id}`,
      description: desc || `${moneyIn ? "Receipt" : "Payment"} via ${paymentMethod}`,
      sourceModule: sourceFromRef(entry.refType),
      party: partyFromDescription(desc, entry.refType || ""),
      category,
      categoryCode: contraCode,
      transactionType,
      paymentMethod,
      accountCode: contraCode,
      accountName: contraName,
      incomeAmount: moneyIn ? amount : 0,
      expenseAmount: moneyIn ? 0 : amount,
      netAmount: moneyIn ? amount : -amount,
      status: entry.status || "posted",
      refType: entry.refType || "manual",
      refId: entry.refId ?? null,
    });
  }

  const f = filters || {};
  return out.filter((r) => {
    // Hard rule: cash & bank only (never accrual / receivables / payables)
    if (r.paymentMethod === "accrual") return false;
    if (f.type && f.type !== "all" && r.transactionType !== f.type) return false;
    if (f.category && f.category !== "all" && r.category !== f.category) return false;
    if (f.paymentMethod && f.paymentMethod !== "all" && r.paymentMethod !== f.paymentMethod) return false;
    if (f.sourceModule && f.sourceModule !== "all" && r.sourceModule !== f.sourceModule) return false;
    if (f.search) {
      const q = f.search.toLowerCase();
      const hay = `${r.reference} ${r.description} ${r.party} ${r.accountName} ${r.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function buildCashBankFlows(
  companyId: number,
  fromDate: string | null,
  toDate: string | null,
): Promise<{
  cashReceived: number;
  bankReceived: number;
  cashPayments: number;
  bankPayments: number;
  openingBalance: number;
  closingBalance: number;
}> {
  const { byId, rows } = await loadAccounts(companyId);
  const cashBankIds = rows.filter((a) => isCashOrBankAccount(a)).map((a) => a.id);
  if (cashBankIds.length === 0) {
    return {
      cashReceived: 0,
      bankReceived: 0,
      cashPayments: 0,
      bankPayments: 0,
      openingBalance: 0,
      closingBalance: 0,
    };
  }

  // Opening: all posted activity before fromDate
  let openingBalance = 0;
  if (fromDate) {
    const preEntries = await db
      .select({ id: journalEntriesTable.id })
      .from(journalEntriesTable)
      .where(
        and(
          eq(journalEntriesTable.companyId, companyId),
          eq(journalEntriesTable.status, "posted"),
          sql`${journalEntriesTable.reversalOfId} IS NULL`,
          sql`COALESCE(${journalEntriesTable.isDeleted}, 0) = 0`,
          sql`${journalEntriesTable.entryDate} < ${fromDate}`,
        ),
      );
    if (preEntries.length > 0) {
      const ids = preEntries.map((e) => e.id);
      const lines = await db
        .select()
        .from(journalLinesTable)
        .where(
          and(
            sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${ids.join(",")}]::int[]`)})`,
            sql`${journalLinesTable.accountId} = ANY(${sql.raw(`ARRAY[${cashBankIds.join(",")}]::int[]`)})`,
          ),
        );
      for (const l of lines) {
        openingBalance += (parseFloat(l.debit ?? "0") || 0) - (parseFloat(l.credit ?? "0") || 0);
      }
    }
  }

  const entries = await loadPostedEntries(companyId, fromDate, toDate);
  let cashReceived = 0;
  let bankReceived = 0;
  let cashPayments = 0;
  let bankPayments = 0;
  let periodNet = 0;

  if (entries.length > 0) {
    const entryIds = entries.map((e) => e.id);
    const allLines = await db
      .select()
      .from(journalLinesTable)
      .where(sql`${journalLinesTable.journalEntryId} = ANY(${sql.raw(`ARRAY[${entryIds.join(",")}]::int[]`)})`);

    const byEntry = new Map<number, typeof allLines>();
    for (const l of allLines) {
      const list = byEntry.get(l.journalEntryId) || [];
      list.push(l);
      byEntry.set(l.journalEntryId, list);
    }

    for (const entry of entries) {
      const lines = byEntry.get(entry.id) || [];
      if (isPureCashBankTransfer(lines, byId)) {
        // still affects closing balance but not "income/expense cash flows"
        for (const l of lines) {
          const acct = byId.get(l.accountId);
          if (!isCashOrBankAccount(acct)) continue;
          periodNet += (parseFloat(l.debit ?? "0") || 0) - (parseFloat(l.credit ?? "0") || 0);
        }
        continue;
      }
      for (const l of lines) {
        const acct = byId.get(l.accountId);
        if (!isCashOrBankAccount(acct)) continue;
        const debit = parseFloat(l.debit ?? "0") || 0;
        const credit = parseFloat(l.credit ?? "0") || 0;
        periodNet += debit - credit;
        if (isCashAccount(acct)) {
          cashReceived += debit;
          cashPayments += credit;
        } else if (isBankAccount(acct)) {
          bankReceived += debit;
          bankPayments += credit;
        }
      }
    }
  }

  return {
    cashReceived: round2(cashReceived),
    bankReceived: round2(bankReceived),
    cashPayments: round2(cashPayments),
    bankPayments: round2(bankPayments),
    openingBalance: round2(openingBalance),
    closingBalance: round2(openingBalance + periodNet),
  };
}

export function summarizeTransactions(txns: IeTransaction[]) {
  const totalIncome = round2(txns.filter((t) => t.transactionType === "income").reduce((s, t) => s + t.incomeAmount, 0));
  const totalExpenses = round2(txns.filter((t) => t.transactionType === "expense").reduce((s, t) => s + t.expenseAmount, 0));
  const netProfit = round2(totalIncome - totalExpenses);

  const incomeByCategory = new Map<string, number>();
  const expenseByCategory = new Map<string, number>();
  const incomeAccounts = new Map<string, IeCategoryBucket>();
  const expenseAccounts = new Map<string, IeCategoryBucket>();

  for (const t of txns) {
    if (t.transactionType === "income") {
      incomeByCategory.set(t.category, round2((incomeByCategory.get(t.category) || 0) + t.incomeAmount));
      const key = t.accountCode;
      const cur = incomeAccounts.get(key) || { code: t.accountCode, name: t.accountName, category: t.category, amount: 0 };
      cur.amount = round2(cur.amount + t.incomeAmount);
      incomeAccounts.set(key, cur);
    } else {
      expenseByCategory.set(t.category, round2((expenseByCategory.get(t.category) || 0) + t.expenseAmount));
      const key = t.accountCode;
      const cur = expenseAccounts.get(key) || { code: t.accountCode, name: t.accountName, category: t.category, amount: 0 };
      cur.amount = round2(cur.amount + t.expenseAmount);
      expenseAccounts.set(key, cur);
    }
  }

  // Monthly series
  const monthly = new Map<string, { income: number; expense: number }>();
  for (const t of txns) {
    const m = t.entryDate.slice(0, 7);
    const cur = monthly.get(m) || { income: 0, expense: 0 };
    if (t.transactionType === "income") cur.income = round2(cur.income + t.incomeAmount);
    else cur.expense = round2(cur.expense + t.expenseAmount);
    monthly.set(m, cur);
  }
  const monthlySeries = [...monthly.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      income: v.income,
      expense: v.expense,
      net: round2(v.income - v.expense),
    }));

  const paymentBreakdown = {
    cashIncome: round2(txns.filter((t) => t.transactionType === "income" && t.paymentMethod === "cash").reduce((s, t) => s + t.incomeAmount, 0)),
    bankIncome: round2(txns.filter((t) => t.transactionType === "income" && t.paymentMethod === "bank").reduce((s, t) => s + t.incomeAmount, 0)),
    accrualIncome: round2(txns.filter((t) => t.transactionType === "income" && t.paymentMethod === "mixed").reduce((s, t) => s + t.incomeAmount, 0)),
    cashExpense: round2(txns.filter((t) => t.transactionType === "expense" && t.paymentMethod === "cash").reduce((s, t) => s + t.expenseAmount, 0)),
    bankExpense: round2(txns.filter((t) => t.transactionType === "expense" && t.paymentMethod === "bank").reduce((s, t) => s + t.expenseAmount, 0)),
    accrualExpense: round2(txns.filter((t) => t.transactionType === "expense" && t.paymentMethod === "mixed").reduce((s, t) => s + t.expenseAmount, 0)),
  };

  return {
    totalIncome,
    totalExpenses,
    netProfit,
    incomeByCategory: [...incomeByCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    expenseByCategory: [...expenseByCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    incomeAccounts: [...incomeAccounts.values()].filter((a) => Math.abs(a.amount) > 0.004).sort((a, b) => b.amount - a.amount),
    expenseAccounts: [...expenseAccounts.values()].filter((a) => Math.abs(a.amount) > 0.004).sort((a, b) => b.amount - a.amount),
    monthlySeries,
    paymentBreakdown,
    sources: [...new Set(txns.map((t) => t.sourceModule))].sort(),
    categories: [...new Set(txns.map((t) => t.category))].sort(),
  };
}
