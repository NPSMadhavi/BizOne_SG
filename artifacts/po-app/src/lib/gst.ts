export function isCompanyGstRegistered(company: any): boolean {
  // Explicit flag wins so ON without GST no stays ON, and OFF after logout stays OFF.
  if (typeof company?.gstRegistered === "boolean") return company.gstRegistered;
  return Boolean(String(company?.gstRegNo || "").trim());
}

export function getEffectiveCompanyGstRate(company: any, settings: any): number {
  if (!isCompanyGstRegistered(company)) return 0;
  const rate = Number(settings?.gstRate ?? 9);
  return Number.isFinite(rate) && rate >= 0 ? rate : 9;
}

export {
  classifyTransaction,
  classifyViaApi,
  GST_CATEGORY_OPTIONS,
  GST_TREATMENTS,
  taxCodeFromTreatment,
  treatmentFromTaxCode,
} from "./gst-classification";
