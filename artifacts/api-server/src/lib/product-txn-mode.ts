/**
 * Single source of truth for product transaction mode + shell visibility.
 * Mirrored for the FE at: artifacts/po-app/src/lib/product-txn-mode.ts (keep identical).
 *
 * General transactions, manpower transactions, and inventory are all shown.
 */

export type ProductTxnMode = "general" | "manpower";

/** Default when a request does not name a module. Sidebar still shows General and Manpower together. */
export const PRODUCT_TXN_MODE: ProductTxnMode = "general";

export function getProductTxnMode(): ProductTxnMode {
  return PRODUCT_TXN_MODE;
}

export type ProductShellVisibility = {
  generalTransactions: boolean;
  manpowerTransactions: boolean;
  inventory: boolean;
};

/** General, manpower, and inventory stay available together. */
export function getProductShellVisibility(_mode: ProductTxnMode = getProductTxnMode()): ProductShellVisibility {
  return {
    generalTransactions: true,
    manpowerTransactions: true,
    inventory: true,
  };
}
