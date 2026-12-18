/** Run: node --import tsx --import ./src/lib/__tests__/support/page-catalog-register.mjs src/lib/__tests__/veda-sidebar-target.test.ts */
import assert from "node:assert/strict";
import { sidebarTarget } from "../veda-nav.ts";

const to = (s: string) => { const t = sidebarTarget(s); return t ? [t.groupId, t.branch].filter(Boolean).join("/") : ""; };
for (const s of ["open transactions", "open transcations", "open transcation", "Veda, open transactions", "hey veda open the transactions menu"]) assert.equal(to(s), "documents", s);
for (const s of ["open general", "open general transactions", "open transactions general"]) assert.equal(to(s), "documents/General", s);
for (const s of ["open payroll", "open invoices", "open general ledger", "open transactions and add an invoice", "what happen"]) assert.equal(to(s), "", s);
console.log("veda-sidebar-target: ok");
