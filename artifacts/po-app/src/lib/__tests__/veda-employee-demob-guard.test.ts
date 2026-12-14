// Employee form chat: "date of demobilization to random" opened "Confirm Demobilization", and
// fields were offered to the model as "r2i" (React 19 ids).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isGeneratedId } from "@/hooks/useVedaFormFill";

for (const id of ["«r2i»-form-item", "«r2i»", "_r_2i_", ":r3:", "radix-:r1:", ""]) assert.equal(isGeneratedId(id), true, id);
for (const id of ["bankAccount", "employment-type", "nric"]) assert.equal(isGeneratedId(id), false, id);

const fill = readFileSync(new URL("../../hooks/useVedaFormFill.ts", import.meta.url), "utf8");
assert.match(fill, /const blocked = protectedFieldKeys\(\);/);
assert.match(fill, /if \(blocked\.has\(normalizeFieldKey\(key\)\)\) return;/);
const form = readFileSync(new URL("../../operations-8june/components/forms/EmployeeForm.tsx", import.meta.url), "utf8");
assert.match(form, /<FormItem data-veda-ignore="" data-veda-field="demobilizationDate">/);
const guide = readFileSync(new URL("../../../../api-server/config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guide, /Date of Demobilization \(employee form\) is not a value to fill/);
assert.match(guide, /never show field keys or ids/);

console.log("veda-employee-demob-guard: ok");
