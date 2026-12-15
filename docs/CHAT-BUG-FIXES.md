# Chat bug / issue log

Every request from this chat is listed below in English.

For each item:

- **BUGS/ISSUE:** what was requested (English)
- **PATH:** files that were changed
- **SOLUTION:** the changed line, with what that line does on the same line

---

## 11 Dec 2026

### 1. Company GST layout / unlock

**BUGS/ISSUE:** Unlock and fix the company GST layout in Settings.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/settings/index.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/companies.ts`

**SOLUTION:**  
- Settings Company card GST `Switch` + GST number field: user can turn GST on even if GST number is empty; PUT still writes `gstRegistered`.

---

### 2. CPF Rate Management

**BUGS/ISSUE:** CPF rate management fields and behaviour.

**PATH:**  
- Payroll / CPF settings and related operations forms under `BizOne_SG/artifacts/po-app/src/operations-8june/`

**SOLUTION:**  
- CPF rate fields on payroll/CPF screens: admin sets rates; process payroll reads those rates.

---

### 3. DM Sans on form fields

**BUGS/ISSUE:** Use DM Sans on form fields.

**PATH:**  
- Form / layout CSS and field components in `BizOne_SG/artifacts/po-app/`

**SOLUTION:**  
- Form field/input CSS `font-family: DM Sans`: labels and inputs render in DM Sans.

---

### 4. Payroll date from / to

**BUGS/ISSUE:** Payroll needs From and To date filters.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/payroll.tsx`

**SOLUTION:**  
- `payroll.tsx` From/To date inputs: process and list queries use the selected date range.

---

### 5. Payroll process toast and reload

**BUGS/ISSUE:** After process payroll, show a toast only (no extra noise) and reload the list.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/payroll.tsx`

**SOLUTION:**  
- `payroll.tsx` process-success handler `toast` + query invalidate/refetch: only a success toast, payroll table reloads.

---

### 6. Payslip must match the sample (Biz1 / screenshots)

**BUGS/ISSUE:** Payslip download did not match the sample: thick borders, Salary Pay Date, CPF deduction spacing, header/employee dividers, Gross / Employee CPF / Net Pay spacing, no line above Employee CPF.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/lib/payslip-pdf.ts`  
- `BizOne_SG/artifacts/api-server` payslip generator (rebuild `dist` after change)

**SOLUTION:**  
- `payslip-pdf.ts` / payslip HTML generator border, divider, and spacing draw calls: downloaded payslip matches the sample (thick borders, Salary Pay Date, CPF spacing, Gross / Employee CPF / Net Pay, no extra line above Employee CPF). API `dist` rebuilt so the running server serves that PDF.

---

### 7. Asset Register: Retired → Disposed / Sale

**BUGS/ISSUE:** Asset register showed Retired. Map Written off/Scrap to Disposed and Sale to Sale.

**PATH:**  
- `BizOne_SG/artifacts/api-server/src/routes/operations/` (status mapping)  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-register.tsx`  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/assets.tsx`

**SOLUTION:**  
- `resolveAssetRegisterStatus`: Written off/Scrap → Disposed, Sale → Sale; register never shows Retired. Register/assets badges and filters use this mapping.

---

### 8. Asset Basic Details alignment

**BUGS/ISSUE:** Basic Details on the asset form were not aligned.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/components/forms/AssetForm.tsx`

**SOLUTION:**  
- `AssetForm.tsx` Basic Details grid columns/gaps: Add/Edit Asset fields sit in one aligned grid.

---

### 9. Disposal report Edit must open Asset Disposal (not register)

**BUGS/ISSUE:** On Asset Disposal Report, Edit should go to Asset Disposal, load that entry, let you change it, and save.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal-report.tsx`  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/operations/index.ts`

**SOLUTION:**  
- Report Edit URL `/assets/register/:id/edit` → `/assets/disposal?assetId=&mode=edit`: Edit opens Asset Disposal, not register.  
- Disposal page `mode=edit` prefill + save `PUT /api/assets/:id/dispose`: user can change the entry and save.

---

### 10. Sale amount missing on disposal edit

**BUGS/ISSUE:** When editing disposed details, the previous sale amount did not show.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/operations/index.ts`

**SOLUTION:**  
- DB column `disposal_sale_amount`; POST/PUT dispose write `$4` into that column: sale amount is stored.  
- Edit form prefill from `disposal_sale_amount` (not NBV × 0.85): opening dispose-edit shows the saved sale amount.

---

### 11. Disposal amount not updating after save

**BUGS/ISSUE:** After changing amounts on edit and saving, the disposal report still showed the old amount.

**PATH:**  
- `BizOne_SG/artifacts/api-server/src/routes/operations/index.ts`  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal.tsx`  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal-report.tsx`

**SOLUTION:**  
- `PUT /assets/:id/dispose` always sets `disposal_sale_amount`: edited sale amount is written.  
- Report column reads `disposal_sale_amount` after refetch: report shows the new amount.

---

### 12. Delete on disposal report

**BUGS/ISSUE:** Add a delete icon. Deleting should remove the row from the disposal report.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal-report.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/operations/index.ts`

**SOLUTION:**  
- Report Actions delete icon → `DELETE /api/assets/:id/dispose` (`handleReverseDisposal`): click clears disposal fields including `disposal_sale_amount` and removes that row from the report.

---

### 13. Deleted disposal rows still appeared

**BUGS/ISSUE:** After delete, disposed assets still showed. After delete the report should look empty if nothing is left.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-disposal-report.tsx`

**SOLUTION:**  
- `asset-disposal-report.tsx` removed sample/all-assets fallback when disposed list is empty: after delete the row is gone; if none left the table is empty.

---

### 14. Asset Depreciation — Asset Details box

**BUGS/ISSUE:** Fix the Asset Details box at the top of Asset Depreciation.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-depreciation.tsx`

**SOLUTION:**  
- `asset-depreciation.tsx` top Asset Details card layout/fields: cost, useful life, and status show correctly.

---

### 15. Remove duplicate strip on depreciation

**BUGS/ISSUE:** Remove the extra strip; that information should only show in the box above.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/pages/asset-depreciation.tsx`

**SOLUTION:**  
- `asset-depreciation.tsx` removed extra strip next to the schedule header: duplicate info is gone; only the top box shows it.

---

### 16. License Upload Documents (optional) — smaller + colour

**BUGS/ISSUE:** On Licenses, “Upload Documents (optional)” should be smaller, and (optional) needs colour. Later: grey, then the same colour as Quick Actions “New Purchase Order” (orange).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/operations-8june/components/forms/LicenseForm.tsx`

**SOLUTION:**  
- `LicenseForm.tsx` upload label compact font: “Upload Documents” is smaller.  
- `(optional)` span `color: #EA580C`: same orange as Quick Actions New Purchase Order.

---

### 17. Sidebar scroll when modules expand

**BUGS/ISSUE:** After selecting/expanding modules in the sidebar, the scrollbar did not adjust properly.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/layout/shell.tsx`  
- Sidebar CSS in `BizOne_SG/artifacts/po-app/src/index.css`

**SOLUTION:**  
- `shell.tsx` scroller `[data-veda-scroll=sidebar]` + CSS scrollbar on that node: expanding a module (e.g. Core Accounting) keeps a working scrollbar; tall groups do not clip the nav.

---

## 13 Dec 2026

### 18. New Vendor form — center, 2 fields per row

**BUGS/ISSUE:** New Vendor should be centered. Each row should have 2 fields.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendors/index.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/vendor-create-dialog.tsx`

**SOLUTION:**  
- Vendor create dialog/page center container + `grid-cols-2`: dialog is centered; each row has 2 fields (not 3+).

---

### 19. Rename Company Name → Company/Vendor Name

**BUGS/ISSUE:** The Company Name field should be renamed Company/Vendor Name.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendors/index.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/vendor-create-dialog.tsx`

**SOLUTION:**  
- Label text `Company Name` → `Company/Vendor Name`: required name field shows Company/Vendor Name.

---

### 20. PQ Number — no input box, plain text

**BUGS/ISSUE:** Remove the PQ number input box. Show only “PQ Number” as plain text (no number boxes).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`

**SOLUTION:**  
- PQ new/edit number `<Input>` replaced with text showing `pqNumber`: PQ Number is plain text, no input box.

---

### 21. Same number style on all document pages

**BUGS/ISSUE:** Wherever those number boxes exist, remove them and show the number the same way as PQ Number.

**PATH:**  
- New/edit pages for purchase orders, quotations, sales orders, invoices, proformas, delivery orders, credit notes, debit notes

**SOLUTION:**  
- Those new/edit pages number `<Input>` removed; document number rendered as text: PO, quotation, SO, invoice, PI, DO, CN, DN match PQ Number (plain text).

---

### 22. Delivery Date then Private Document, with “or”

**BUGS/ISSUE:** Private Document should come after Delivery Date. Between the delivery date controls, show “or”. Apply this on every page that has those fields.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/delivery-date-field.tsx`  
- Document new/edit pages that have Delivery Date + Private Document

**SOLUTION:**  
- `DeliveryDateField` “or” between select and date: user sees Select **or** date.  
- Document pages reorder Delivery Date before Private Document: layout is Delivery Date, then Private Document.

---

### 23. Company GST must persist after logout/login

**BUGS/ISSUE:** If GST is turned on in Settings → Company, it must stay on after logout. Login/logout must not reset it. On stays on; off stays off.

**PATH:**  
- `BizOne_SG/artifacts/api-server/src/routes/auth.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/companies.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/settings/index.tsx`  
- `BizOne_SG/artifacts/po-app/src/lib/gst.ts`

**SOLUTION:**  
- `auth.ts` `resolveGstRegistered`: explicit `gstRegistered` boolean wins (do not OR with `gstRegNo`) so login returns the saved on/off.  
- `companies.ts` PUT coerce `gstRegistered`: `"false"` stays false; off clears `gstRegNo`.  
- `settings/index.tsx` `persistCompanyGst` on Switch `onCheckedChange`: GST saves immediately via PUT (not local-only).  
- `gst.ts` `isCompanyGstRegistered`: same explicit-boolean rule so UI GST matches the saved flag.

---

### 24. Qty clipped + typing should replace the old value

**BUGS/ISSUE:** Qty amount was cut off. User should not have to delete 340 first — clicking the field and typing a new number should replace it.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/lib/overwrite-numeric-input.ts`  
- `BizOne_SG/artifacts/po-app/src/components/numeric-cell-input.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/form-qty-input.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/stock-item-picker-dialog.tsx`  
- Line-item qty on PO / PQ / quotations / invoices / sales orders / DOs / proformas / vendor invoices

**SOLUTION:**  
- `useOverwriteNumericInput` + `NumericCellInput` / `FormQtyInput` (line items use `FormQtyInput` instead of raw `<Input>`): focus selects all so first digit replaces (e.g. 340 → 120) without deleting first.  
- Stock picker qty `min-h-12` + `tabular-nums`: qty shows the full number, not clipped.

---

### 25. Space in PDF / Excel + orange (optional)

**BUGS/ISSUE:** Put a space in PDF/Excel. Colour “(optional)” next to Upload Documents orange, and use that same orange everywhere (optional) appears.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/optional-mark.tsx`  
- Import buttons (`Import from PDF / Excel`) on document pages  
- Upload Documents and other optional labels

**SOLUTION:**  
- Import button text `PDF/Excel` → `PDF / Excel`: button reads Import from PDF / Excel.  
- `OptionalMark` `text-[#EA580C]` replacing grey `(optional)` spans: `(optional)` is orange everywhere.

---

### 26. Runtime crash on qty/amount + no default zeros

**BUGS/ISSUE:** Overlay error: Cannot read properties of null (reading 'select'). Typing a new amount must replace the old one. Remove default 0s.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/lib/overwrite-numeric-input.ts`  
- `BizOne_SG/artifacts/po-app/src/components/numeric-cell-input.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/form-qty-input.tsx`  
- Unit price on document line items

**SOLUTION:**  
- `selectInputAll(el)` with stored element in `requestAnimationFrame` (not `e.currentTarget`): no overlay crash on `select`.  
- `NumericCellInput` shows `""` when value is 0: empty qty/price is blank, not default 0.  
- `FormAmountInput` for unit price: typing replaces the selected amount.

---

### 27. Unit Price placeholder like Disc %

**BUGS/ISSUE:** Unit Price placeholder should look like Disc % (grey 0).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/form-qty-input.tsx`

**SOLUTION:**  
- `FormAmountInput` default `placeholder = "0"`: empty Unit Price shows grey `0` like Disc %.

---

### 28. PQ preview colour + PQ Number

**BUGS/ISSUE:** Change the PQ preview table header to Core Accounting blue. Do not show “Number” — show “PQ Number”.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- `pdf.ts` `ACCT_TABLE_HEAD_FILL` `[232,240,254]` / `ACCT_TABLE_HEAD_TEXT` `[30,58,138]`: PQ preview table header is accounting blue.  
- `generatePurchaseQuotation_PDF` `numberLabel: "PQ Number"` + `tableHeadStyle: "accounting"` into `generateQuotation_PDF` / `buildDocHeader`: title-right says PQ Number, not Number.

---

### 29. FOC on Purchase Order

**BUGS/ISSUE:** On Purchase Order, add FOC with a checkbox next to Stock Item, same as before.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/edit.tsx`

**SOLUTION:**  
- PO new/edit table FOC header + `items.${index}.isFoc` Checkbox after Stock Item: FOC sits next to Stock Item.  
- Line amount `isFoc ? 0 : qty * price` (subtotal already skips `isFoc`): checked line is $0 (amber) and is left out of totals.

---

### 30. PO preview colour + PO Number

**BUGS/ISSUE:** Same colour change on Purchase Order preview. Not “Number” — “PO Number”.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- `generatePO_PDF` `headStyles` use `ACCT_TABLE_HEAD_*`: PO preview header is accounting blue.  
- Manpower path `generateQuotation_PDF` `numberLabel: "PO Number"` + `tableHeadStyle: "accounting"`: label is PO Number, not Number.

---

### 31. Customer PO Ref under Payment Terms on PO PDF

**BUGS/ISSUE:** On Purchase Order preview, under Payment Terms, show Customer PO Ref.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- `generatePO_PDF` / quotation-path header after Payment Terms: if `customerPoRef` then `doc.text("Customer PO Ref: …")` so Customer PO Ref shows under Payment Terms when filled.

---

### 32. Purchase Quotations dropdown + Delivery Address scroll

**BUGS/ISSUE:** Purchase Quotations dropdown did not open on the first try (needed two selects). Delivery Address had a scrollbar — remove it.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/quotation-ref-select.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/edit.tsx`

**SOLUTION:**  
- `QuotationRefSelect` stopped PopoverTrigger on a locked Input (focus vs toggle): Purchase Quotations list can open without two clicks.  
- Delivery Address textarea `overflow-hidden` (later single-line Input — item 34): no inner scrollbar.

---

### 33. Dropdown opened twice after select

**BUGS/ISSUE:** Selecting a PQ did apply the value, but the dropdown opened twice.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/quotation-ref-select.tsx`

**SOLUTION:**  
- `QuotationRefSelect` `skipFocusOpenRef` / pick debounce: after picking PQ4/PQ5 the value stays and `onFocus` does not `setOpen(true)` again.

---

### 34. Delivery Address on one line

**BUGS/ISSUE:** Delivery Address should not grow downward. Data should stay on one line.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/edit.tsx`

**SOLUTION:**  
- PO new/edit `AdditionalInfoTextarea` → `<Input className="h-11">` with value `replace(/\n+/g, ", ")`: Delivery Address stays one line; two-line text shows as one line with commas.

---

### 35. One click opens Purchase Quotations dropdown

**BUGS/ISSUE:** One click should open the Purchase Quotations dropdown.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/quotation-ref-select.tsx`

**SOLUTION:**  
- `QuotationRefSelect` `PopoverTrigger` + `<button>` (not autofill-locked Input) + `CommandInput` inside + `onSelect` → `pick()` → `setOpen(false)`: one click opens the list, search is inside, pick closes it.

---

### 36. This bug log

**BUGS/ISSUE:** Put every bug/issue from this chat into an MD file. Not only the last items. English only. Format: BUGS/ISSUE, PATH, SOLUTION.

**PATH:**  
- `BizOne_SG/docs/CHAT-BUG-FIXES.md`

**SOLUTION:**  
- Created/updated `BizOne_SG/docs/CHAT-BUG-FIXES.md`: every chat bug in English as BUGS/ISSUE, PATH, SOLUTION (changed line + what that line does on the same line).

---

## 14 Dec 2026

### 37. New Vendor box — match Payment Record modal

**BUGS/ISSUE:** Change only the New Vendor creation box to match the Payment Record modal (icon header, modal shell, field style, Cancel + Save footer). Do not change any other screen.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendors/index.tsx`

**SOLUTION:**  
- Vendors page form replaced full-page back-arrow layout with `Dialog` + `modalShellClass` (same shell as Payment Record): Create/Edit Vendor opens as a modal over the list.  
- Header `Building2` icon + title/subtitle + close X: New/Edit Vendor matches Payment Record header.  
- Fields use `orgFieldLabelClass` / `orgInputClass` in a 2-column grid: labels and inputs match Payment Record.  
- `DialogFooter` Cancel + gradient Save: footer matches Payment Record; only this vendor box was changed.

---

### 38. Company / Vendor Name spacing

**BUGS/ISSUE:** Put space between Company and Vendor in the label (around the slash).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendors/index.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/vendor-create-dialog.tsx`

**SOLUTION:**  
- Label `Company/Vendor Name` → `Company / Vendor Name`: spaces around `/` so Company and Vendor are clearer.

---

### 39. Purchase Quotation Details field order

**BUGS/ISSUE:** In Purchase Quotation Details, show side by side: Purchase Quotation Date, Supplier Quote Ref No, Delivery Address, Validity Date, Delivery Date (dropdown 1 Week / 2 Weeks / 1 Month / ETA TBC + or + date), Payment Terms, Private Document. Keep same PQ UI; do not change other screens.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`  
- `BizOne_SG/lib/db/src/schema/purchase-quotations.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/purchase-quotations.ts`  
- `BizOne_SG/artifacts/api-server/src/migrate-drizzle-columns.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/startup-backfill.ts`

**SOLUTION:**  
- PQ Details non-manpower grid reordered into two rows: Date → Supplier Quote Ref No → Delivery Address → Validity Date, then Delivery Date → Payment Terms → Private Document (edit also keeps Status).  
- `DeliveryDateField` `allowCustomText={false}`: Delivery Date heading above Select (1 Week / 2 Weeks / 1 Month / ETA TBC) + or + date picker.  
- Schema/API `supplierQuoteRef` + `validUntil` columns: new fields save and reload with the document.

---

### 40. PQ Details — Validity rename, equal Delivery Date boxes, Customer dropdown

**BUGS/ISSUE:** Rename Validity Date to Quotation Validity Date. Delivery Date select and date boxes must be the same size (second box was small). Add Customer (for Reference) next to Purchase Quotation Date with all customers in the dropdown.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/delivery-date-field.tsx`  
- `BizOne_SG/lib/db/src/schema/purchase-quotations.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/purchase-quotations.ts`

**SOLUTION:**  
- Label `Validity Date` → `Quotation Validity Date`.  
- `DeliveryDateField` when `allowCustomText={false}` uses equal `flex-1` select + date columns: both boxes same width.  
- `customerId` field after Purchase Quotation Date + `/api/customers` Select: Customer (for Reference) lists all customers.

---

### 41. Delivery Date — date box must stay manual

**BUGS/ISSUE:** Choosing 1 Week / 2 Weeks / 1 Month auto-filled a date in the date box. Date box should stay manual; user picks the date themselves.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/delivery-date-field.tsx`

**SOLUTION:**  
- `QUICK_OPTIONS` store labels (`1 Week`, `2 Weeks`, `1 Month`, `ETA TBC`) instead of calculated dates: select no longer auto-fills the calendar.  
- Date picker only shows a value when the field is a real `YYYY-MM-DD` date: date box stays empty until the user picks a date.

---

### 42. Auto-cancel after Quotation Validity Date

**BUGS/ISSUE:** After creating a Purchase Quotation or Sales Quotation, when Quotation Validity Date / Valid Upto passes, the quotation must automatically become Cancelled.

**PATH:**  
- `BizOne_SG/artifacts/api-server/src/routes/purchase-quotations.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/quotations.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`

**SOLUTION:**  
- PQ `expireOverduePurchaseQuotations` on list/stats/get: `validUntil < today` and not cancelled/converted → status `cancelled`.  
- PQ create/update: past validity forces `cancelled`; extending validity on cancelled restores `confirmed` (same as sales).  
- Sales already had `expireOverdueQuotations`; also skips soft-deleted rows. PQ form hint: after validity date passes, quotation auto-cancels.

---

### 43. PQ auto-cancel not applying — harden expiry

**BUGS/ISSUE:** Purchase Quotation Validity Date expired but status did not become Cancelled.

**PATH:**  
- `BizOne_SG/artifacts/api-server/src/routes/purchase-quotations.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/company-database.ts`  
- `BizOne_SG/lib/api-spec/openapi.yaml`  
- `BizOne_SG/lib/api-client-react/src/generated/api.schemas.ts`

**SOLUTION:**  
- `expireOverduePurchaseQuotations` uses raw SQL + Singapore `todaySg()` + YYYY-MM-DD / DD/MM/YYYY parse: expiry no longer depends on UTC-only Drizzle `lt`.  
- List/stats/get/create/update apply `applyExpiryToDoc`: response shows Cancelled even if DB update lagged.  
- `DOCUMENT_HEAL_VERSION` bumped to 5; OpenAPI/`CreatePurchaseQuotationBody` include `validUntil` so the field is saved and typed.

---

### 44. PQ Additional Information + Upload Documents side by side

**BUGS/ISSUE:** Put Additional Information and Upload Documents next to each other (not stacked).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`

**SOLUTION:**  
- Wrapped both in `grid grid-cols-1 lg:grid-cols-2`: Additional Information left, Upload Documents right on desktop.  
- Upload wrapper `[&>div]:max-w-none [&>div]:h-full`: upload card fills its column (no narrow max-width).

---

### 45. Rich text Format beside Normal on one line

**BUGS/ISSUE:** Format button wrapped under Normal. Keep Format next to Normal on a single toolbar line.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/ui/rich-text-editor.tsx`

**SOLUTION:**  
- Toolbar `flex-wrap` → `flex-nowrap overflow-x-auto`: Normal + Format stay on one row (no wrap to second line).  
- Format label always visible (`span` not `hidden sm:inline`); controls `shrink-0`: Format sits beside Normal.

---

### 46. Purchase Quotation edit Details fields empty

**BUGS/ISSUE:** Opening PQ edit did not show saved Details (Customer, Supplier Quote Ref, Delivery Address, Quotation Validity Date, Delivery Date).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/purchase-quotations.ts`  
- `BizOne_SG/lib/api-zod/src/generated/api.ts`  
- `BizOne_SG/lib/api-zod/src/generated/types/purchaseQuotation.ts`  
- `BizOne_SG/lib/api-zod/src/generated/types/createPurchaseQuotationBody.ts`

**SOLUTION:**  
- Edit `form.reset` maps `customerId` / `supplierQuoteRef` / `deliveryAddress` / `validUntil` / `deliveryDate` (camel + snake); dates normalized to `YYYY-MM-DD`; skip hydrate until `doc.id` matches route id.  
- Customer Select uses `undefined` (not `""`) when empty so Radix does not clear the value.  
- API create/update already persist these columns; regenerated zod/types include them so payloads are not typed as missing.  
- Restarted `npm run dev` (API 8080 + Vite) so saves/loads use the rebuilt route handlers.

---

### 47. AI “can't reach the AI” with VEDA_BRAIN=engine

**BUGS/ISSUE:** Assistant replied “I can't reach the AI right now” after Agent Engine was configured.

**PATH:**  
- `BizOne_SG/.env`  
- `BizOne_SG/artifacts/api-server/src/.env`  
- `BizOne_SG/artifacts/api-server/src/load-env.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/agent-engine-client.ts`  
- `BizOne_SG/artifacts/api-server/src/index.ts`

**SOLUTION:**  
- Root cause: `AGENT_ENGINE_URL` used `:8100` (unreachable); live engine is Tailscale path `/agent` (`…/agent/api/v2/agent/runs` 200).  
- Updated both `.env` files to `AGENT_ENGINE_URL=https://rtxsvr.tail59469f.ts.net/agent`.  
- `load-env` prefers file `AGENT_ENGINE_*` and normalizes URL; startup `logAgentEngineStatus` probes `/health` so a bad URL shows clearly in logs.

---

### 48. New Vendor as full page (like Customers), not popup

**BUGS/ISSUE:** New/Edit Vendor opened as a modal popup; should match Customers — full page, centered, 2 fields per row.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendors/index.tsx`

**SOLUTION:**  
- Replaced Dialog with Customers-style page: list when closed; back arrow + title + centered `max-w-4xl` card when open.  
- Form grid `sm:grid-cols-2` (2 fields per row); Cancel/Save use `ModalCancelButton` / `ModalSaveButton`.

---

### 49. Remove vendor subtitle; preview table header = P&L blue

**BUGS/ISSUE:** Remove “Add a vendor to auto-fill…” subtitle. Preview table heading used light blue (`#E8F0FE`); use Profit & Loss solid navy instead.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendors/index.tsx`  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- Dropped New/Edit Vendor subtitle under the page title.  
- `ACCT_TABLE_HEAD_FILL` → `#1E3A8A` (30,58,138); `ACCT_TABLE_HEAD_TEXT` → white — matches P&L banner `bg-[#1E3A8A]`.

---

### 50. Remove Import Customer PO from Purchase Orders

**BUGS/ISSUE:** Remove “Import Customer PO” from Purchase Order create/edit.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/edit.tsx`

**SOLUTION:**  
- Removed Import Customer PO button, `CustomerPoUploadDialog`, and related extract/apply state/handlers from PO new + edit.

---

### 51. PO Purchase Quotations Ref No + load line items

**BUGS/ISSUE:** Label was “Purchase Quotations”; selecting a PQ number did not fill line items.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-orders/edit.tsx`

**SOLUTION:**  
- Renamed label to **Purchase Quotations Ref No**.  
- On select: fetch `/api/purchase-quotations/:id` and prefill vendor, dates, terms, tax, and **line items** (same pattern as Sales Order quotation ref).

---

### 52. Vendor Proforma: PO Ref No layout + PDF table

**BUGS/ISSUE:** Rename PQ Ref No → PO Ref No; reorder details fields; VPI PDF table header color + Part No / Description column widths.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-proforma-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-proforma-invoices/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-proforma-invoices/view.tsx`  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- Form order: Issue Date | Payment Terms | **PO Ref No**; then Delivery Date | Private Document (+ Status on edit).  
- Delivery Date / Private Document (and Status on edit): same 3-col grid widths as Issue Date / Payment Terms / PO Ref No.  
- VPI PDF: `tableHeadStyle: "accounting"` (#1E3A8A), `poRefLabel: "PO Ref No"`, `compactPartNo` (narrow Part No, wider Description).

---

### 53. Vendor Invoice hint lines + SO Quotation Ref filter

**BUGS/ISSUE:**  
- Vendor Invoice showed COGS / auto-post hint lines under expense account.  
- Sales Order Quotation Reference Number listed wrong quotations (other module + cancelled/converted).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/quotation-ref-select.tsx`

**SOLUTION:**  
- Removed the Cost of Goods Sold / auto-post helper lines.  
- Quotation Ref Select: filter by General vs Manpower (`filterDocsByManpowerScope`); hide only already-converted (`converted_to_so` / `converted_to_po`).  
- Do **not** hide cancelled (auto-expired quotes were wiping the SO dropdown while Quotation list still showed them).

---

### 54. Quotation preview table color + valid-until auto-cancel

**BUGS/ISSUE:** Quotation PDF/preview table header still dark (not P&L navy). Validity date expired but status stayed non-cancelled.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/quotations.ts`

**SOLUTION:**  
- `generateQuotation_PDF` defaults `tableHeadStyle: "accounting"` (#1E3A8A).  
- Sales QT expiry aligned with PQ: Singapore `todaySg()`, YYYY-MM-DD / DD/MM/YYYY parse, raw SQL `UPDATE`, plus `applyExpiryToDoc` on list/stats/get/create/update responses.

---

### 55. Remove validity hint + PQ edit Customer/Delivery Date blank

**BUGS/ISSUE:**  
- Remove “After this date passes, quotation auto-cancels…” helper text.  
- Purchase Quotation edit: Customer (for Reference) and Delivery Date blank even when saved (e.g. customer_id=3, delivery_date=`1 Week`).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/purchase-quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/quotations/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/delivery-date-field.tsx`

**SOLUTION:**  
- Removed validity helper lines on QT/PQ forms.  
- PQ edit: hydrate backfill for customerId/deliveryDate; Customer Select remounts with selected option kept in list; DeliveryDateField uses `value={undefined}` when empty so quick labels like “1 Week” stick.

---

### 56. Vendor Invoice PO link dropdown stays open

**BUGS/ISSUE:** After selecting a PO under “Link to Purchase Order(s)”, dropdown stayed open until outside click.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`

**SOLUTION:**  
- `togglePo` now calls `setPoPickerOpen(false)` after select/deselect.

---

### 57. Vendor Invoice remove PO auto-fill hint

**BUGS/ISSUE:** Remove “✓ Auto-filled from PO — PO list locked to this vendor” line.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`

**SOLUTION:** Removed that helper line on New and Edit.

---

### 58. Vendor Invoice: Internal Notes + remove Import from PO

**BUGS/ISSUE:** Rename Notes → Internal Notes; remove Import from PO button.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/vendor-invoice-line-items.tsx`

**SOLUTION:** Label renamed; Import from PO button/dialog removed (PO link still fills lines when selected).

---

### 59. Vendor Invoice Additional Info + Upload side by side

**BUGS/ISSUE:** Stack Additional Information above Upload Documents; put them side by side with Upload keeping its width.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`

**SOLUTION:**  
- Desktop: Additional Information `flex-1` left; Upload Documents `max-w-xl` right (same size as before). Stacks on small screens.  
- Additional Information textarea sized to match Upload Documents height (`min-h-[140px]`), not oversized.

---

### 60. Vendor Invoice Save as Draft + button colors

**BUGS/ISSUE:** Vendor Invoice missing Save as Draft; Cancel / Save colors differed from other pages.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/list.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/vendor-invoices.ts`

**SOLUTION:**  
- `FormStickyActions`: Cancel | Save as Draft | Save & Preview (same navy gradient / outline as other docs).  
- API accepts `status: draft|pending`; draft skips JE/stock; list shows Draft badge.

---

### 61. Vendor Invoice Customer PO Ref No + compact reminders

**BUGS/ISSUE:** Add Customer PO Ref No (optional) beside Payment reminders; make reminders smaller.

**PATH:**  
- `BizOne_SG/lib/db/src/schema/vendor-invoices.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/vendor-invoices.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/vendor-invoices/view.tsx`  
- `BizOne_SG/artifacts/po-app/src/components/vendor-invoice-payment-reminders.tsx`  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- New `customer_po_ref` column + API create/update.  
- Payment reminders compact control; Customer PO Ref No beside it (2-col row).

---

### 62. Debit Note field labels + VI-style line items + Private last

**BUGS/ISSUE:** Rename Reference Invoice No → Reference Vendor Invoice No; Issue Date → Vendor Invoice Date; add Debit Note Date; match Vendor Invoice line items; move Private Document to end.

**PATH:**  
- `BizOne_SG/lib/db/src/schema/debit-notes.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/debit-notes.ts`  
- `BizOne_SG/artifacts/api-server/src/migrate-drizzle-columns.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/startup-backfill.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/debit-notes/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/debit-notes/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/debit-notes/view.tsx`  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- Added `vendor_invoice_date`; `issueDate` labeled Debit Note Date.  
- Reused `VendorInvoiceLineItems` (Item/Part Number, rich Description, UOM, FOC, Overseas/Export).  
- Private Document moved below Additional Info / attachment.

---

### 63. Debit Note date font + auto JE + stock out on confirm

**BUGS/ISSUE:** Debit Note Date label font differed from other fields; confirmed DN did not create journal entry; stock not reduced (PUT confirm path skipped stock sync).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/debit-notes/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/debit-notes/edit.tsx`  
- `BizOne_SG/artifacts/api-server/src/lib/debit-note-auto-post.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/debit-notes.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/journal-entry-remove.ts`

**SOLUTION:**  
- Debit Note Date uses same FormLabel + SyncBridgeDatePicker as other detail fields.  
- New `postDebitNoteJE` (DR AP / CR COGS + Input Tax).  
- Confirm paths (POST/PUT/confirm) sync stock out + JE; void/delete reverse both.

---

### 64. Sales Quotation rename + PO Ref + layout

**BUGS/ISSUE:** Sidebar label Quotations → Sales Quotation; remove Import Customer PO; add PO Ref No; Private last; Additional Info + Upload side by side.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/layout/shell.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/quotations/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/quotations/edit.tsx`  
- `BizOne_SG/lib/db/src/schema/quotations.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/quotations.ts`

**SOLUTION:**  
- Nav/list titled Sales Quotation; removed Import Customer PO.  
- Added `customer_po_ref` (PO Ref No.); Private Document last in details row.  
- Additional Information and Upload Documents side by side.

---

### 65. Sales Order layout match Quotation (PO Ref + side-by-side)

**BUGS/ISSUE:** Sales Order should match Sales Quotation layout: remove Import Customer PO; rename Quotation Reference Number → Quotation Ref No.; add Customer PO Ref No.; Private Document last; Additional Information + Upload Documents side by side.

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/pages/sales-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/sales-orders/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/sales-orders/view.tsx`  
- `BizOne_SG/artifacts/api-server/src/routes/sales-orders.ts`  
- `BizOne_SG/lib/db/src/schema/sales-orders.ts`

**SOLUTION:**  
- Removed Import Customer PO dialog/button.  
- Quotation Ref No. + Customer PO Ref No. fields; Private Document last in details.  
- Additional Information (Internal Notes only) and Upload Documents equal-width side by side (new/edit).  
- Removed extra empty unlabeled box under Additional Information (QT + SO).  
- View shows Quotation Ref No. and Customer PO Ref No.  
- List page: FY / Q1–Q4 / Custom period filters (same as Sales Quotation).

---

### 66. Tax Invoice Upload Documents + PDF preview match prior pages

**BUGS/ISSUE:** Tax Invoice missing Upload Documents (should match SO/PI); Additional Information layout wrong; PDF preview showed generic "Number" / ISO date via report-designer template instead of built-in layout like previous pages.

**PATH:**  
- `BizOne_SG/lib/db/src/schema/invoices.ts`  
- `BizOne_SG/artifacts/api-server/src/migrate-drizzle-columns.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/operations-upload.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/invoices.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/invoices/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/invoices/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/invoices/view.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/invoices/list.tsx`  
- `BizOne_SG/artifacts/po-app/src/lib/pdf.ts`

**SOLUTION:**  
- Added `attachment_path` / `attachment_name`; create/update via `applyVoucherAttachment`; GET `/invoices/:id/attachment`.  
- New/edit: Additional Information (Internal Notes) | Upload Documents side by side; Customer Note / Delivery Instructions / Terms card below (same as SO/PI).  
- Preview/print/email use built-in `generateInvoice_PDF` with **Invoice Number**; show Customer PO Ref + Sales Order Ref when present.

---

### 67. Delivery Order labels + Upload Documents

**BUGS/ISSUE:** Document Date → DO Date; Sales Order → Sales Order Ref No; Upload Documents missing (should match SO/PI/Tax Invoice).

**PATH:**  
- `BizOne_SG/lib/db/src/schema/delivery-orders.ts`  
- `BizOne_SG/artifacts/api-server/src/migrate-drizzle-columns.ts`  
- `BizOne_SG/artifacts/api-server/src/lib/operations-upload.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/delivery-orders.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/delivery-orders/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/delivery-orders/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/delivery-orders/view.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/delivery-orders/list.tsx`

**SOLUTION:**  
- Renamed Document Date → DO Date; Sales Order → Sales Order Ref No (new/edit/view/list).  
- Added attachment columns + create/update/GET attachment; Additional Information | Upload Documents side by side, notes card below.

---

### 68. Credit Note fields + Tax Invoice line items + ref picker fix

**BUGS/ISSUE:** Reference Invoice No. dropdown would not reopen after first select; Issue Date needed Invoice Issue Date + Credit Note Date; remove GST %; Notes → Internal Notes; line items should match Tax Invoice (UOM, FOC, rich description).

**PATH:**  
- `BizOne_SG/artifacts/po-app/src/components/invoice-ref-picker.tsx`  
- `BizOne_SG/lib/db/src/schema/credit-notes.ts`  
- `BizOne_SG/artifacts/api-server/src/migrate-drizzle-columns.ts`  
- `BizOne_SG/artifacts/api-server/src/routes/credit-notes.ts`  
- `BizOne_SG/artifacts/po-app/src/pages/credit-notes/new.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/credit-notes/edit.tsx`  
- `BizOne_SG/artifacts/po-app/src/pages/credit-notes/view.tsx`

**SOLUTION:**  
- InvoiceRefPicker shows full list on reopen (separate listQuery).  
- Added `invoice_issue_date`; labels Invoice Issue Date + Credit Note Date; removed GST % field; Notes only in Additional as Internal Notes.  
- Line items: Item/Part Number, rich Description, Qty, UOM, Unit Price, Disc %, Amount, FOC (same as Tax Invoice).
