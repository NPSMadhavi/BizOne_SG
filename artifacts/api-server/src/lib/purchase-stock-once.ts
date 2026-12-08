/**
 * A purchase is received once.
 * Purchase Order confirm, Goods Receipt, and Vendor Invoice all write inbound
 * movements that Stock Summary counts as Purchase Qty. When those documents
 * belong to the same PO, only one of them may add warehouse qty.
 */
import {
  db,
  grnTable,
  stockMovementsTable,
  vendorInvoicesTable,
  warehouseStockTable,
} from "@workspace/db";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { syncItemTotalStock } from "./inventory-service.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type PurchaseSource = "purchase_order" | "grn" | "vendor_invoice";

function toQty(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function normalizePoIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw.map((value) => Number(value)).filter((id) => Number.isFinite(id) && id > 0);
  return Array.from(new Set(ids));
}

async function idsForPurchaseOrders(tx: Tx | typeof db, companyId: number, poIds: number[]) {
  if (poIds.length === 0) return { grnIds: [] as number[], viIds: [] as number[] };

  const grns = await tx
    .select({ id: grnTable.id })
    .from(grnTable)
    .where(and(
      eq(grnTable.companyId, companyId),
      inArray(grnTable.poId, poIds),
      sql`COALESCE(${grnTable.isDeleted}, 0) = 0`,
    ));

  const vis = await tx
    .select({ id: vendorInvoicesTable.id, poIds: vendorInvoicesTable.poIds })
    .from(vendorInvoicesTable)
    .where(and(
      eq(vendorInvoicesTable.companyId, companyId),
      sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
    ));

  const poSet = new Set(poIds);
  const viIds = vis
    .filter((row) => normalizePoIds(row.poIds).some((id) => poSet.has(id)))
    .map((row) => row.id);

  return { grnIds: grns.map((row) => row.id), viIds };
}

/** Net inbound qty already posted for these POs by the requested document types. */
export async function qtyPostedByOtherPurchaseDocs(
  tx: Tx | typeof db,
  companyId: number,
  poIds: number[],
  stockItemId: number,
  sources: PurchaseSource[],
): Promise<number> {
  const ids = normalizePoIds(poIds);
  if (!ids.length || !stockItemId || sources.length === 0) return 0;

  const { grnIds, viIds } = await idsForPurchaseOrders(tx, companyId, ids);
  const filters = [];
  if (sources.includes("purchase_order")) {
    filters.push(and(
      inArray(stockMovementsTable.referenceId, ids),
      or(
        eq(stockMovementsTable.referenceType, "purchase_order"),
        eq(stockMovementsTable.referenceType, "purchase_order_reversal"),
      ),
    ));
  }
  if (sources.includes("grn") && grnIds.length > 0) {
    filters.push(and(
      eq(stockMovementsTable.referenceType, "grn"),
      inArray(stockMovementsTable.referenceId, grnIds),
    ));
  }
  if (sources.includes("vendor_invoice") && viIds.length > 0) {
    filters.push(and(
      inArray(stockMovementsTable.referenceId, viIds),
      or(
        eq(stockMovementsTable.referenceType, "vendor_invoice"),
        eq(stockMovementsTable.referenceType, "vendor_invoice_reversal"),
      ),
    ));
  }
  if (filters.length === 0) return 0;

  const rows = await tx
    .select({
      quantityIn: stockMovementsTable.quantityIn,
      quantityOut: stockMovementsTable.quantityOut,
    })
    .from(stockMovementsTable)
    .where(and(
      eq(stockMovementsTable.companyId, companyId),
      eq(stockMovementsTable.stockItemId, stockItemId),
      or(...filters),
    ));

  const net = rows.reduce((sum, row) => sum + toQty(row.quantityIn) - toQty(row.quantityOut), 0);
  return net > 0.0005 ? net : 0;
}

type StockLine = { warehouseId: number; stockItemId: number; qty: number };

/** Reduce desired vendor-invoice qty by stock already received on the linked PO or GRN. */
export async function subtractCoveredPurchaseQty(
  tx: Tx | typeof db,
  companyId: number,
  poIds: number[],
  lines: StockLine[],
): Promise<StockLine[]> {
  const ids = normalizePoIds(poIds);
  if (!ids.length || lines.length === 0) return lines;

  const coveredByItem = new Map<number, number>();
  for (const line of lines) {
    if (coveredByItem.has(line.stockItemId)) continue;
    coveredByItem.set(
      line.stockItemId,
      await qtyPostedByOtherPurchaseDocs(tx, companyId, ids, line.stockItemId, ["purchase_order", "grn"]),
    );
  }

  const remaining = new Map(coveredByItem);
  const next: StockLine[] = [];
  for (const line of lines) {
    const cover = remaining.get(line.stockItemId) ?? 0;
    const used = Math.min(line.qty, cover);
    remaining.set(line.stockItemId, cover - used);
    const qty = line.qty - used;
    if (qty > 0.0005) next.push({ ...line, qty });
  }
  return next;
}

type MoveRow = {
  id: number;
  warehouseId: number;
  stockItemId: number;
  referenceType: string | null;
  referenceId: number | null;
  quantityIn: string | null;
  quantityOut: string | null;
};

/** Remove duplicate inbound movement rows only — never touch warehouse_stock here. */
async function dropInboundQty(
  tx: Tx,
  companyId: number,
  rows: MoveRow[],
  qty: number,
  consumed: Set<number>,
): Promise<void> {
  let left = qty;
  const ins = rows
    .filter((row) => !consumed.has(row.id) && toQty(row.quantityIn) > 0.0005 && toQty(row.quantityOut) <= 0.0005)
    .sort((a, b) => b.id - a.id);

  for (const row of ins) {
    if (left <= 0.0005) return;
    const rowQty = toQty(row.quantityIn);
    const take = Math.min(rowQty, left);
    if (take <= 0.0005) continue;

    consumed.add(row.id);

    if (take + 0.0005 >= rowQty) {
      await tx.delete(stockMovementsTable).where(and(
        eq(stockMovementsTable.id, row.id),
        eq(stockMovementsTable.companyId, companyId),
      ));
    } else {
      await tx.update(stockMovementsTable).set({
        quantityIn: String(Math.round((rowQty - take) * 1000) / 1000),
      }).where(and(
        eq(stockMovementsTable.id, row.id),
        eq(stockMovementsTable.companyId, companyId),
      ));
    }
    left -= take;
  }
}

/** Rebuild warehouse_stock from remaining movements so Tax Invoice matches Stock Report. */
async function rebuildWarehouseFromMovements(tx: Tx, companyId: number): Promise<void> {
  const existing = await tx
    .select({
      warehouseId: warehouseStockTable.warehouseId,
      stockItemId: warehouseStockTable.stockItemId,
    })
    .from(warehouseStockTable)
    .where(eq(warehouseStockTable.companyId, companyId));

  await tx
    .update(warehouseStockTable)
    .set({ quantity: "0", updatedAt: new Date() })
    .where(eq(warehouseStockTable.companyId, companyId));

  const nets = await tx
    .select({
      warehouseId: stockMovementsTable.warehouseId,
      stockItemId: stockMovementsTable.stockItemId,
      net: sql<string>`coalesce(sum(${stockMovementsTable.quantityIn}::numeric - ${stockMovementsTable.quantityOut}::numeric), 0)`,
    })
    .from(stockMovementsTable)
    .where(eq(stockMovementsTable.companyId, companyId))
    .groupBy(stockMovementsTable.warehouseId, stockMovementsTable.stockItemId);

  const touchedItems = new Set<number>();
  for (const row of existing) touchedItems.add(Number(row.stockItemId));

  for (const row of nets) {
    const warehouseId = Number(row.warehouseId);
    const stockItemId = Number(row.stockItemId);
    if (!warehouseId || !stockItemId) continue;
    const qty = Math.max(0, Math.round(toQty(row.net) * 1000) / 1000);
    touchedItems.add(stockItemId);

    await tx
      .insert(warehouseStockTable)
      .values({
        companyId,
        warehouseId,
        stockItemId,
        quantity: String(qty),
      })
      .onConflictDoUpdate({
        target: [warehouseStockTable.warehouseId, warehouseStockTable.stockItemId],
        set: { quantity: String(qty), updatedAt: new Date() },
      });
  }

  for (const stockItemId of touchedItems) {
    if (!stockItemId) continue;
    await syncItemTotalStock(tx, companyId, stockItemId);
  }
}

/**
 * Remove inbound qty that was posted twice for the same purchase:
 * identical GRN/PO/invoice movements, and PO + GRN + Vendor Invoice overlap.
 * Leaves a single copy of the received quantity.
 */
export async function collapseDuplicatePurchaseReceipts(companyId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${companyId}, 710001)`);

    const movements = await tx
      .select({
        id: stockMovementsTable.id,
        warehouseId: stockMovementsTable.warehouseId,
        stockItemId: stockMovementsTable.stockItemId,
        referenceType: stockMovementsTable.referenceType,
        referenceId: stockMovementsTable.referenceId,
        transactionType: stockMovementsTable.transactionType,
        quantityIn: stockMovementsTable.quantityIn,
        quantityOut: stockMovementsTable.quantityOut,
      })
      .from(stockMovementsTable)
      .where(and(
        eq(stockMovementsTable.companyId, companyId),
        or(
          eq(stockMovementsTable.referenceType, "purchase_order"),
          eq(stockMovementsTable.referenceType, "purchase_order_reversal"),
          eq(stockMovementsTable.referenceType, "grn"),
          eq(stockMovementsTable.referenceType, "vendor_invoice"),
          eq(stockMovementsTable.referenceType, "vendor_invoice_reversal"),
          eq(stockMovementsTable.referenceType, "goods_receipt"),
        ),
      ));

    const duplicateGroups = new Map<string, typeof movements>();
    for (const row of movements) {
      if (toQty(row.quantityOut) > 0.0005 || toQty(row.quantityIn) <= 0.0005) continue;
      if (!row.referenceType || !row.referenceId) continue;
      const key = [
        row.referenceType,
        row.referenceId,
        row.stockItemId,
        row.warehouseId,
        row.transactionType,
        toQty(row.quantityIn),
      ].join("|");
      const list = duplicateGroups.get(key) ?? [];
      list.push(row);
      duplicateGroups.set(key, list);
    }

    const removedIds = new Set<number>();
    for (const rows of duplicateGroups.values()) {
      if (rows.length < 2) continue;
      const extras = rows.sort((a, b) => a.id - b.id).slice(1);
      for (const extra of extras) {
        await dropInboundQty(tx, companyId, [extra], toQty(extra.quantityIn), removedIds);
      }
    }

    const live = movements.filter((row) => !removedIds.has(row.id));
    const grns = await tx
      .select({ id: grnTable.id, poId: grnTable.poId })
      .from(grnTable)
      .where(and(eq(grnTable.companyId, companyId), sql`COALESCE(${grnTable.isDeleted}, 0) = 0`));
    const vis = await tx
      .select({ id: vendorInvoicesTable.id, poIds: vendorInvoicesTable.poIds })
      .from(vendorInvoicesTable)
      .where(and(
        eq(vendorInvoicesTable.companyId, companyId),
        sql`COALESCE(${vendorInvoicesTable.isDeleted}, 0) = 0`,
      ));

    const grnPo = new Map<number, number>();
    for (const grn of grns) {
      if (grn.poId) grnPo.set(grn.id, grn.poId);
    }
    const viPo = new Map<number, number[]>();
    for (const vi of vis) viPo.set(vi.id, normalizePoIds(vi.poIds));

    type Bucket = { po: MoveRow[]; grn: MoveRow[]; vi: MoveRow[] };
    const buckets = new Map<string, Bucket>();
    const bucketFor = (poId: number, stockItemId: number): Bucket => {
      const key = `${poId}:${stockItemId}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { po: [], grn: [], vi: [] };
        buckets.set(key, bucket);
      }
      return bucket;
    };

    for (const row of live) {
      const stockItemId = Number(row.stockItemId);
      const referenceId = Number(row.referenceId);
      if (!stockItemId || !referenceId) continue;
      const move: MoveRow = {
        id: row.id,
        warehouseId: Number(row.warehouseId),
        stockItemId,
        referenceType: row.referenceType,
        referenceId,
        quantityIn: row.quantityIn,
        quantityOut: row.quantityOut,
      };
      if (row.referenceType === "purchase_order" || row.referenceType === "purchase_order_reversal") {
        bucketFor(referenceId, stockItemId).po.push(move);
      } else if (row.referenceType === "grn") {
        const poId = grnPo.get(referenceId);
        if (poId) bucketFor(poId, stockItemId).grn.push(move);
      } else if (row.referenceType === "vendor_invoice" || row.referenceType === "vendor_invoice_reversal") {
        for (const poId of viPo.get(referenceId) ?? []) bucketFor(poId, stockItemId).vi.push(move);
      }
    }

    const net = (rows: MoveRow[]) => rows.reduce((sum, row) => {
      if (removedIds.has(row.id)) return sum;
      return sum + toQty(row.quantityIn) - toQty(row.quantityOut);
    }, 0);
    const hasOut = (rows: MoveRow[]) => rows.some((row) => toQty(row.quantityOut) > 0.0005);
    const sameQty = (a: number, b: number) => a > 0.0005 && b > 0.0005 && Math.abs(a - b) < 0.001;

    for (const bucket of buckets.values()) {
      if (hasOut(bucket.po) || hasOut(bucket.grn) || hasOut(bucket.vi)) continue;
      const poNet = net(bucket.po);
      const grnNet = net(bucket.grn);
      const viNet = net(bucket.vi);

      // Only remove a second copy of the same quantity. A smaller partial receipt stays.
      if (sameQty(poNet, grnNet)) await dropInboundQty(tx, companyId, bucket.grn, grnNet, removedIds);
      if (sameQty(poNet, viNet)) await dropInboundQty(tx, companyId, bucket.vi, viNet, removedIds);
      if (poNet <= 0.0005 && sameQty(grnNet, viNet)) {
        await dropInboundQty(tx, companyId, bucket.vi, viNet, removedIds);
      }
    }

    // After ledger dedupe, rebuild warehouse balances from remaining movements
    // so Stock Report and Tax Invoice share the same available qty.
    await rebuildWarehouseFromMovements(tx, companyId);
  });
}
