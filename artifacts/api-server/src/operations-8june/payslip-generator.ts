import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import puppeteer from "puppeteer";
import chromium from "@sparticuz/chromium";
import {
  formatPayrollMonthLabel,
  normalizePayPeriodDate,
} from "./payroll-date-utils";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const payslipsRoot = path.join(__dirname, "..", "uploads", "payslips");

export function ensurePayslipsDirectory(): void {
  if (!fs.existsSync(payslipsRoot)) {
    fs.mkdirSync(payslipsRoot, { recursive: true });
  }
}

export function getEmployeeNamePart(employeeName: string): string {
  const first = employeeName.trim().split(/\s+/)[0] || "Employee";
  return first.replace(/[^a-zA-Z0-9]/g, "") || "Employee";
}

export function getEmployeeFolderName(employeeName: string, employeeId: number): string {
  return `${getEmployeeNamePart(employeeName)}_${employeeId}`;
}

export function getPayslipFileName(
  employeeName: string,
  employeeId: number,
  month: number,
  year: number,
): string {
  const monthName = formatPayrollMonthLabel(year, month).split(" ")[0];
  return `${getEmployeeNamePart(employeeName)}_${employeeId}_${monthName}${year}.pdf`;
}

export function getPayslipDownloadFileName(
  employeeName: string,
  month: number,
  year: number,
): string {
  const safeName =
    employeeName
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "Employee";
  const monthName = formatPayrollMonthLabel(year, month).split(" ")[0];
  return `Payslip_${safeName}_${monthName}_${year}.pdf`;
}

function formatAmount(value: string | number | null | undefined): string {
  const num = parseFloat(String(value ?? 0));
  return (Number.isFinite(num) ? num : 0).toFixed(2);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface PayslipData {
  companyName: string;
  companyAddress: string;
  employeeName: string;
  employeeDbId: number;
  employeeCode: string;
  icNo: string;
  department: string;
  jobTitle: string;
  month: number;
  year: number;
  payPeriodStart: string;
  payPeriodEnd: string;
  salaryPayDate?: string | null;
  basicRate: number;
  workingDays: number | null;
  basicPay: number;
  overtime: number;
  allowance: number;
  bonus: number;
  otherIncome: number;
  grossPay: number;
  employeeCpf: number;
  netPay: number;
  employerCpf: number;
  otherDeductions: number;
  employeeSignatureSvg?: string | null;
}

function formatPayslipMonthShort(month: number, year: number): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const safeMonth = month >= 1 && month <= 12 ? month : 1;
  return `${months[safeMonth - 1]}-${year}`;
}

function formatPayslipShortDate(isoDate: string): string {
  const normalized = normalizePayPeriodDate(isoDate);
  const [yearStr, monthStr, dayStr] = normalized.split("-");
  if (!yearStr || !monthStr || !dayStr) return normalized;
  return `${dayStr}.${monthStr}.${yearStr}`;
}

export function defaultSalaryPayDate(payPeriodEnd: string): string {
  const normalized = normalizePayPeriodDate(payPeriodEnd);
  const [yearStr, monthStr] = normalized.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return normalized;
  }
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-05`;
}

function formatWorkingDays(value: number | null | undefined): string {
  if (value == null) return "";
  const num = parseFloat(String(value));
  return (Number.isFinite(num) ? num : 0).toFixed(2);
}

function longTextSizeClass(
  value: string,
  options?: { medium?: number; long?: number; veryLong?: number },
): string {
  const len = (value || "").trim().length;
  const medium = options?.medium ?? 28;
  const long = options?.long ?? 40;
  const veryLong = options?.veryLong ?? 55;
  if (len >= veryLong) return "text-very-long";
  if (len >= long) return "text-long";
  if (len >= medium) return "text-medium";
  return "";
}

function isLongIcNo(value: string): boolean {
  return (value || "").trim().length > 18;
}

/**
 * Payslip layout matched to the approved sample image
 * (AL JAHIR BISTRO style — thick borders, 3-column header,
 * Salary Pay Date + CPF Deduction, large Payment gap).
 */
export function buildPayslipHtml(data: PayslipData): string {
  const payPeriodStart = normalizePayPeriodDate(data.payPeriodStart);
  const payPeriodEnd = normalizePayPeriodDate(data.payPeriodEnd);
  const payrollMonthShort = formatPayslipMonthShort(data.month, data.year);
  const periodRange = `${formatPayslipShortDate(payPeriodStart)} - ${formatPayslipShortDate(payPeriodEnd)}`;
  const salaryPayDateRaw =
    data.salaryPayDate && String(data.salaryPayDate).trim()
      ? normalizePayPeriodDate(String(data.salaryPayDate))
      : defaultSalaryPayDate(payPeriodEnd);
  const salaryPayDate = formatPayslipShortDate(salaryPayDateRaw);

  const companyName = escapeHtml(data.companyName || "");
  const companyAddress = escapeHtml(data.companyAddress || "");
  const employeeName = escapeHtml(data.employeeName || "");
  const employeeNameClass = longTextSizeClass(data.employeeName || "");
  const icNo = escapeHtml(data.icNo || "");
  const icNoClass = isLongIcNo(data.icNo || "") ? "ic-value" : "";
  const employeeCode = escapeHtml(data.employeeCode || "");
  const department = escapeHtml(data.department || "");
  const jobTitle = escapeHtml(data.jobTitle || "");
  const allowanceDisplay =
    (Number(data.allowance) || 0) + (Number(data.bonus) || 0) + (Number(data.otherIncome) || 0);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
:root { --b: 3px solid #000; }

@page { size: A4 portrait; margin: 0; }

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: "Times New Roman", Times, serif;
  font-size: 10.5pt;
  color: #000;
  background: #fff;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.page {
  width: 210mm;
  min-height: 297mm;
  margin: 0 auto;
  padding: 14mm 12mm 12mm;
  background: #fff;
}

.company-name {
  text-align: center;
  font-size: 16.5pt;
  font-weight: bold;
  color: #3E67C5;
  line-height: 1.2;
}

.company-address {
  text-align: center;
  font-size: 11.25pt;
  color: #000;
  line-height: 1.35;
  margin-top: 2pt;
  margin-bottom: 22pt;
}

.payslip {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  border: var(--b);
}

.payslip > tbody > tr > td {
  border: var(--b);
  vertical-align: top;
  color: #000;
  background: #fff;
  font-size: 10.5pt;
}

/* Header: PAYSLIP | Nov-YYYY ........ period (no middle vertical line) */
.row-header td {
  font-weight: bold;
  font-size: 12pt;
  padding: 6pt 8pt;
  vertical-align: middle;
  height: 22pt;
}

.row-header td:first-child {
  text-align: left;
  text-transform: uppercase;
}

.row-header td.month-period {
  text-align: left;
  white-space: nowrap;
  padding-right: 10pt;
}

.row-header .period {
  float: right;
}

/* Employee block */
.cell-emp { padding: 0; }
.emp-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
.emp-table td {
  border: none;
  padding: 4pt 8pt;
  font-size: 10.5pt;
  vertical-align: middle;
  text-align: left;
}
/* 20% of full table / 60% emp width = 33.333% — aligns with PAYSLIP header divider */
.emp-table td.lab {
  width: 33.333%;
  border-right: var(--b);
  white-space: nowrap;
}
.emp-table td.val {
  font-weight: bold;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.emp-table td.val.text-medium { font-size: 9.5pt; }
.emp-table td.val.text-long { font-size: 8.5pt; }
.emp-table td.val.text-very-long { font-size: 7.5pt; }
.emp-table td.val.ic-value { font-size: 8.5pt; word-break: break-all; }
/* Underlines only under Name / IC values (not labels) — matches sample */
.emp-uline td.val {
  border-bottom: var(--b);
  padding-bottom: 5pt;
}
.emp-uline + .emp-uline td.val {
  padding-top: 5pt;
}

.cell-paydate {
  padding: 5pt 8pt;
  font-weight: bold;
  font-size: 10.5pt;
  vertical-align: middle;
  height: 22pt;
}

.cell-payment {
  padding: 8pt 8pt 10pt;
  height: 196pt;
}

.pay-table { width: 100%; border-collapse: collapse; }
.pay-table td {
  border: none;
  padding: 2.5pt 0;
  font-size: 10.5pt;
  vertical-align: top;
}
.pay-table .amt {
  text-align: right;
  width: 54pt;
  white-space: nowrap;
}
.pay-title td { padding-bottom: 10pt; }
.pay-gap td { height: 78pt; padding: 0; line-height: 0; font-size: 0; }

/* Tall CPF box — title sits ~1/3 down, then gap, then CPF lines (matches sample) */
.cell-cpf {
  padding: 8pt 10pt 10pt;
  vertical-align: top;
  line-height: 1.5;
}
.cpf-spacer {
  height: 68pt;
}
.cpf-title {
  margin: 0 0 22pt;
  font-weight: bold;
  font-size: 10.5pt;
}
.cpf-line {
  margin: 0 0 3pt;
  font-size: 10.5pt;
  font-weight: normal;
}

.cell-other {
  padding: 5pt 8pt;
  height: 22pt;
  vertical-align: middle;
  font-size: 10.5pt;
}

/* One cell: Gross pay + Employee CPF (no line between) + gap + Net Pay */
.cell-gross-net {
  padding: 5pt 8pt 10pt;
  height: 92pt;
  vertical-align: top;
}
.cell-gross-net .sum { width: 100%; border-collapse: collapse; }
.cell-gross-net .sum td {
  border: none;
  padding: 2pt 0;
  font-size: 10.5pt;
  font-weight: normal;
}
.cell-gross-net .sum .amt { text-align: right; width: 54pt; }
.cell-gross-net .sum .cpf-row td { padding-top: 6pt; }
.cell-gross-net .sum .net-row td {
  padding-top: 34pt;
  font-weight: bold;
  font-size: 10.5pt;
}

.cell-monthly {
  padding: 5pt 8pt;
  vertical-align: top;
  font-weight: bold;
  white-space: nowrap;
}

.row-sig td {
  height: 72pt;
  vertical-align: bottom;
  padding: 0;
}
.row-sig td.sig-lab {
  text-align: left;
  padding: 0 8pt 10pt;
  vertical-align: bottom;
}
.sig-block {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-height: 72pt;
  height: 100%;
  padding: 0 0 8pt;
}
.sig-space {
  flex: 1 1 auto;
  min-height: 36pt;
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  padding: 0 8pt;
}
.sig-space svg { width: 92%; height: 40pt; display: block; }
.sig-line {
  display: block;
  width: 100%;
  height: 3px;
  background: #000;
}
.sig-text {
  font-size: 10.5pt;
  font-weight: bold;
  text-align: left;
  margin-top: 4pt;
  padding: 0 8pt;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.sig-text.text-medium { font-size: 9.5pt; }
.sig-text.text-long { font-size: 8pt; }
.sig-text.text-very-long { font-size: 7pt; }

.footer-note {
  text-align: center;
  font-size: 10.5pt;
  font-weight: bold;
  margin-top: 12pt;
}
</style>
</head>
<body>
<div class="page">
  <div class="company-name">${companyName}</div>
  <div class="company-address">${companyAddress}</div>

  <table class="payslip">
    <colgroup>
      <col style="width:20%">
      <col style="width:40%">
      <col style="width:40%">
    </colgroup>

    <tr class="row-header">
      <td>PAYSLIP</td>
      <td colspan="2" class="month-period">
        <span class="month">${escapeHtml(payrollMonthShort)}</span>
        <span class="period">${escapeHtml(periodRange)}</span>
      </td>
    </tr>

    <tr>
      <td colspan="2" rowspan="2" class="cell-emp">
        <table class="emp-table">
          <tr class="emp-uline">
            <td class="lab">Name :</td>
            <td class="val ${employeeNameClass}">${employeeName}</td>
          </tr>
          <tr class="emp-uline">
            <td class="lab">IC NO :</td>
            <td class="val ${icNoClass}">${icNo}</td>
          </tr>
          <tr>
            <td class="lab">Employee Code :</td>
            <td class="val">${employeeCode}</td>
          </tr>
          <tr>
            <td class="lab">Department :</td>
            <td class="val">${department}</td>
          </tr>
          <tr>
            <td class="lab">Job Title :</td>
            <td class="val">${jobTitle}</td>
          </tr>
        </table>
      </td>
      <td class="cell-paydate">Salary Pay Date : ${escapeHtml(salaryPayDate)}</td>
    </tr>

    <tr>
      <td rowspan="2" class="cell-cpf">
        <div class="cpf-spacer"></div>
        <div class="cpf-title">CPF Deduction :</div>
        <p class="cpf-line">Employee CPF = SGD ${formatAmount(data.employeeCpf)}</p>
        <p class="cpf-line">Employer CPF = SGD ${formatAmount(data.employerCpf)}</p>
      </td>
    </tr>

    <tr>
      <td colspan="2" rowspan="2" class="cell-payment">
        <table class="pay-table">
          <tr class="pay-title"><td colspan="2">Payment :</td></tr>
          <tr>
            <td>Basic Rate</td>
            <td class="amt">${formatAmount(data.basicRate)}</td>
          </tr>
          <tr>
            <td>Working Days</td>
            <td class="amt">${formatWorkingDays(data.workingDays)}</td>
          </tr>
          <tr>
            <td>Basic Pay</td>
            <td class="amt">${formatAmount(data.basicPay)}</td>
          </tr>
          <tr class="pay-gap"><td colspan="2">&nbsp;</td></tr>
          <tr>
            <td>Overtime</td>
            <td class="amt">${formatAmount(data.overtime)}</td>
          </tr>
          <tr>
            <td>Allowance</td>
            <td class="amt">${formatAmount(allowanceDisplay)}</td>
          </tr>
        </table>
      </td>
    </tr>

    <tr>
      <td class="cell-other">Other : ${formatAmount(data.otherDeductions)}</td>
    </tr>

    <tr>
      <td colspan="2" class="cell-gross-net">
        <table class="sum">
          <tr>
            <td>Gross pay</td>
            <td class="amt">${formatAmount(data.grossPay)}</td>
          </tr>
          <tr class="cpf-row">
            <td>Employee CPF</td>
            <td class="amt">${formatAmount(data.employeeCpf)}</td>
          </tr>
          <tr class="net-row">
            <td>Net Pay</td>
            <td class="amt">${formatAmount(data.netPay)}</td>
          </tr>
        </table>
      </td>
      <td class="cell-monthly">Monthly Gross : SGD ${formatAmount(data.grossPay)}</td>
    </tr>

    <tr class="row-sig">
      <td class="sig-lab">Employee</td>
      <td>
        <div class="sig-block">
          <div class="sig-space">${data.employeeSignatureSvg || ""}</div>
          <div class="sig-line"></div>
          <div class="sig-text ${employeeNameClass}">${employeeName}</div>
        </div>
      </td>
      <td>
        <div class="sig-block">
          <div class="sig-space"></div>
          <div class="sig-line"></div>
          <div class="sig-text ${longTextSizeClass(data.companyName || "", { medium: 30, long: 45, veryLong: 60 })}">${companyName}</div>
        </div>
      </td>
    </tr>
  </table>

  ${data.employeeSignatureSvg ? "" : `<div class="footer-note">***Computer Generated Payslip, No Signature Required***</div>`}
</div>
</body>
</html>`;
}

function isPdfBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  );
}

async function launchPuppeteerBrowser() {
  const launchOptions = {
    headless: true as const,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  };

  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (envPath) {
    return puppeteer.launch({ ...launchOptions, executablePath: envPath });
  }

  if (process.platform === "win32") {
    try {
      return await puppeteer.launch(launchOptions);
    } catch {
      return await puppeteer.launch({ ...launchOptions, channel: "chrome" as const });
    }
  }

  try {
    const executablePath = await chromium.executablePath();
    const chromiumOpts = chromium as typeof chromium & {
      defaultViewport?: { width: number; height: number } | null;
      headless?: boolean | "shell";
      args: string[];
    };
    return await puppeteer.launch({
      executablePath,
      args: chromiumOpts.args,
      defaultViewport: chromiumOpts.defaultViewport ?? undefined,
      headless: chromiumOpts.headless ?? true,
    });
  } catch {
    try {
      return await puppeteer.launch(launchOptions);
    } catch {
      return await puppeteer.launch({ ...launchOptions, channel: "chrome" as const });
    }
  }
}

export async function generatePayslipPdf(data: PayslipData): Promise<Buffer> {
  const html = buildPayslipHtml(data);
  let browser;
  try {
    browser = await launchPuppeteerBrowser();
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdfBytes = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "0", right: "0", bottom: "0", left: "0" },
    });
    const pdfBuffer = Buffer.from(pdfBytes);
    if (!isPdfBuffer(pdfBuffer)) {
      throw new Error("Puppeteer did not return a valid PDF buffer");
    }
    return pdfBuffer;
  } finally {
    if (browser) await browser.close();
  }
}

export async function savePayslipPdf(
  data: PayslipData,
  pdfBuffer: Buffer,
): Promise<{ filename: string; relativePath: string; absolutePath: string }> {
  ensurePayslipsDirectory();
  const folderName = getEmployeeFolderName(data.employeeName, data.employeeDbId);
  const employeeDir = path.join(payslipsRoot, folderName);
  if (!fs.existsSync(employeeDir)) {
    fs.mkdirSync(employeeDir, { recursive: true });
  }

  const filename = getPayslipFileName(
    data.employeeName,
    data.employeeDbId,
    data.month,
    data.year,
  );
  const absolutePath = path.join(employeeDir, filename);
  if (!isPdfBuffer(pdfBuffer)) {
    throw new Error("Cannot save payslip: invalid PDF buffer");
  }
  await fs.promises.writeFile(absolutePath, pdfBuffer, { encoding: undefined });

  const relativePath = path.posix.join("uploads", "payslips", folderName, filename);
  return { filename, relativePath, absolutePath };
}
