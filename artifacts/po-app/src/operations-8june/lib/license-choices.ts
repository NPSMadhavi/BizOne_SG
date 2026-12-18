import { z } from "zod";

// Direct fills and older records can contain the display label instead of the stored value.
const choice = z.string().trim().toLowerCase();
export const licenseChoices = {
  renewalCycle: choice.transform(value => value === "one-time" ? "none" : value)
    .pipe(z.enum(["none", "monthly", "yearly", "custom"])),
  customRenewalUnit: choice.pipe(z.enum(["days", "weeks", "months", "years"])),
  status: choice.pipe(z.enum(["active", "expired", "revoked", "assigned"])),
};
