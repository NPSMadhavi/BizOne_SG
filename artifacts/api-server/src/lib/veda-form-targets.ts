/**
 * Forms the assistant can open with openForm. The model picks one key from the tool's enum;
 * the server looks it up here (no phrase matching). `path` is the canonical route RBAC checks;
 * `manpowerPath` is where the same form lives for manpower companies.
 */
export type OpenFormTarget = { entity: string; path: string; label: string; manpowerPath?: string };

export const OPEN_FORMS: readonly OpenFormTarget[] = [
  { entity: "customer_timesheet", path: "/manpower/customers/timesheets/new", label: "New Customer Timesheet" },
  { entity: "timesheet", path: "/manpower/suppliers/timesheets/new", label: "New Timesheet" },
  { entity: "vendor_proforma_invoice", path: "/vendor-proforma-invoices/new", label: "New Vendor Proforma Invoice" },
  { entity: "customer", path: "/customers?vedaNew=1", label: "New Customer" },
  { entity: "vendor_invoice", path: "/vendor-invoices/new", manpowerPath: "/manpower/suppliers/vendor-invoices/new", label: "New Vendor Invoice" },
  { entity: "purchase_quotation", path: "/purchase-quotations/new", manpowerPath: "/manpower/suppliers/quotations/new", label: "New Purchase Quotation" },
  { entity: "vendor", path: "/vendors?vedaNew=1", label: "New Vendor" },
  { entity: "proforma_invoice", path: "/proforma-invoices/new", label: "New Proforma Invoice" },
  { entity: "payroll_config", path: "/payroll/config/new", label: "New Payroll Configuration" },
  { entity: "multi_price_level", path: "/multi-price-level/new", label: "New Price Level" },
  { entity: "purchase_order", path: "/purchase-orders/new", label: "New Purchase Order" },
  { entity: "sales_order", path: "/sales-orders/new", label: "New Sales Order" },
  { entity: "delivery_order", path: "/delivery-orders/new", label: "New Delivery Order" },
  { entity: "credit_note", path: "/credit-notes/new", label: "New Credit Note" },
  { entity: "debit_note", path: "/debit-notes/new", label: "New Debit Note" },
  { entity: "grn", path: "/grn/new", label: "New GRN" },
  { entity: "invoice", path: "/invoices/new", label: "New Invoice" },
  { entity: "quotation", path: "/quotations/new", label: "New Quotation" },
  { entity: "employee", path: "/employees/new", label: "New Employee" },
  { entity: "asset", path: "/assets/new", label: "New Asset" },
  { entity: "license", path: "/licenses/new", label: "New License" },
  // Sidebar "Projects" is Organizations & Sites: a new project is a New Organization there.
  { entity: "project", path: "/projects/organizations-sites?vedaNew=1", label: "New Organization (Projects)" },
  { entity: "organization", path: "/projects/organizations-sites?vedaNew=1", label: "New Organization (Projects)" },
  { entity: "stock_item", path: "/stock/new", label: "New Stock Item" },
  { entity: "expense", path: "/accounting/expenses/new", label: "New Expense" },
  { entity: "income", path: "/accounting/income/new", label: "New Income" },
  { entity: "journal", path: "/accounting/journal-entries/new", label: "New Journal Entry" },
];

export const OPEN_FORM_KEYS: string[] = OPEN_FORMS.map((f) => f.entity);

/** The form for a key ("purchase_order"); also accepts "purchase order" / "Purchase-Order". */
export function findOpenForm(entity: unknown): OpenFormTarget | null {
  const key = String(entity ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return OPEN_FORMS.find((f) => f.entity === key) ?? null;
}
