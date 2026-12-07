import React from "react";
import type { ProductTxnMode } from "@/lib/product-txn-mode";

const STORAGE_KEY = "bizone-txn-mode";

type TxnModeContextValue = {
  mode: ProductTxnMode;
  setMode: (mode: ProductTxnMode) => void;
};

const TxnModeContext = React.createContext<TxnModeContextValue>({
  mode: "general",
  setMode: () => undefined,
});

function readStoredMode(): ProductTxnMode {
  try {
    if (window.location.pathname.includes("/manpower")) return "manpower";
    return localStorage.getItem(STORAGE_KEY) === "manpower" ? "manpower" : "general";
  } catch {
    return "general";
  }
}

/** Keep the open page on the transaction stream that is selected. */
export function pathForTxnMode(pathname: string, mode: ProductTxnMode): string | null {
  const [path, query] = pathname.split("?");
  const suffix = query ? `?${query}` : "";
  const maps: Array<[string, string]> = [
    ["/purchase-quotations", "/manpower/suppliers/quotations"],
    ["/purchase-orders", "/manpower/suppliers/purchase-orders"],
    ["/vendor-invoices", "/manpower/suppliers/vendor-invoices"],
    ["/quotations", "/manpower/customers/quotations"],
    ["/sales-orders", "/manpower/customers/sales-orders"],
    ["/invoices", "/manpower/customers/tax-invoices"],
    ["/credit-notes", "/manpower/customers/credit-notes"],
  ];
  const generalOnly = [
    "/vendor-proforma-invoices",
    "/grn",
    "/debit-notes",
    "/proforma-invoices",
    "/delivery-orders",
  ];

  const swap = (from: string, to: string) => {
    if (path === from || path.startsWith(`${from}/`)) return to + path.slice(from.length) + suffix;
    return null;
  };

  if (mode === "manpower") {
    for (const [general, manpower] of maps) {
      const next = swap(general, manpower);
      if (next) return next;
    }
    if (generalOnly.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return "/dashboard";
    return null;
  }

  if (!path.startsWith("/manpower/")) return null;
  for (const [general, manpower] of maps) {
    const next = swap(manpower, general);
    if (next) return next;
  }
  return "/dashboard";
}

export function TxnModeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = React.useState<ProductTxnMode>(readStoredMode);

  const setMode = React.useCallback((next: ProductTxnMode) => {
    setModeState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  }, []);

  const value = React.useMemo(() => ({ mode, setMode }), [mode, setMode]);
  return <TxnModeContext.Provider value={value}>{children}</TxnModeContext.Provider>;
}

export function useTxnMode() {
  return React.useContext(TxnModeContext);
}
