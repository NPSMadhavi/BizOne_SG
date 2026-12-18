import assert from "node:assert/strict";
import { test } from "node:test";
import { licenseChoices } from "../../operations-8june/lib/license-choices.ts";

test("license display labels resolve to the stored enum values", () => {
  assert.equal(licenseChoices.renewalCycle.parse("One-time"), "none");
  assert.equal(licenseChoices.renewalCycle.parse(" YEARLY "), "yearly");
  assert.equal(licenseChoices.status.parse("Assigned"), "assigned");
  assert.equal(licenseChoices.customRenewalUnit.parse("Months"), "months");
  assert.equal(licenseChoices.status.safeParse("unknown").success, false);
  assert.equal(licenseChoices.renewalCycle.safeParse("quarterly").success, false);
});
