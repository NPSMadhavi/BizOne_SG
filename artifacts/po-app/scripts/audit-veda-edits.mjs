// Browser regression audit. Uses real page components and agent hooks, in-memory API fixtures only.
import { build } from "esbuild";
import puppeteer from "puppeteer";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
const src = resolve(import.meta.dirname, "../src");
const app = readFileSync(resolve(src, "App.tsx"), "utf8");
const components = new Map(
  [
    ...app.matchAll(
      /const (\w+)\s*=\s*lazy\(\(\) => import\("(@\/[^"]+)"\)(?:\.then\(.*?default: m\.(\w+))?/g,
    ),
  ].map(([, name, path, exp]) => [name, { path, exp }]),
);
const routes = [
  ...app.matchAll(/<Route path="([^"]+\/edit)">.*?component=\{(\w+)\}/g),
].map(([, route, name]) => ({ route, name }));
assert.ok(routes.length && routes.every((r) => components.has(r.name)));
const buttons = {
  "/bill-of-materials": "Edit",
  "/multi-price-level": "Edit invoice",
  "/accounting/chart-of-accounts": "Edit account",
  "/accounting/wht": "Edit",
  "/inventory/batch-expiry": "Edit",
};
const dialogs = {
  "/customers": "customers",
  "/vendors": "vendors",
  "/address-book": "address_book",
  "/sales-persons": "sales_persons",
  "/payroll/ir8a/employers": "employers",
  "/payroll": "payroll",
};
for (const [, route, name] of app.matchAll(
  /<Route path="([^"]+)">.*?component=\{(\w+)\}/g,
)) {
  if (
    dialogs[route] ||
    buttons[route] ||
    route === "/assets/disposal" ||
    route === "/payroll/ir8a"
  )
    routes.push({ route, name });
}
const imports = [...new Set(routes.map((r) => r.name))].map((name) => {
  const { path, exp } = components.get(name);
  return (
    "import " +
    (exp ? "{" + exp + "}" : name) +
    " from " +
    JSON.stringify(path) +
    ";"
  );
});
const bundle = await build({
  bundle: true,
  write: false,
  jsx: "automatic",
  minify: true,
  loader: {
    ".css": "empty",
    ".png": "empty",
    ".webp": "empty",
    ".jpg": "empty",
  },
  define: {
    "import.meta.url": JSON.stringify("http://veda.invalid/bundle.js"),
    "import.meta.env": JSON.stringify({ BASE_URL: "/" }),
    "process.env.NODE_ENV": '"production"',
  },
  alias: {
    "@assets": resolve(src, "../../../attached_assets"),
    "@": src,
    "@shared/schema": resolve(
      src,
      "operations-8june/types/shared-schema-client.ts",
    ),
  },
  plugins: [
    {
      name: "auth-fixture",
      setup(b) {
        b.onResolve({ filter: /^virtual:veda-page-catalog$/ }, ({ path }) => ({
          path,
          namespace: "catalog",
        }));
        b.onLoad({ filter: /.*/, namespace: "catalog" }, () => ({
          contents: "export default [];",
        }));
        b.onLoad({ filter: /agent-panel\.tsx$/ }, ({ path }) => ({
          contents:
            readFileSync(path, "utf8") + "\nexport { listenForBargeIn };",
          loader: "tsx",
        }));
        b.onResolve({ filter: /^@\/contexts\/auth-context$/ }, ({ path }) => ({
          path,
          namespace: "offline",
        }));
        b.onLoad({ filter: /.*/, namespace: "offline" }, () => ({
          contents: `
      const auth={selectedCompany:{id:1,name:"Test",currency:"SGD"},user:{id:1,name:"Tester"},
        isLoading:false,canManage:true,isAdmin:true,hasPermission:()=>true,hasModuleAccess:()=>true};
      export const useAuth=()=>auth;
    `,
        }));
      },
    },
  ],
  stdin: {
    loader: "tsx",
    resolveDir: src,
    contents: `
    import {createRoot} from "react-dom/client";
    import {clickControl} from "@/lib/veda-ui";
    window.press=label=>clickControl(label).ok;
    import {executeVedaRecordAction} from "@/hooks/useVedaActions";
    import {selectSpokenRow,selectionVerified} from "@/lib/veda-table-selection";
    import {listenForBargeIn} from "@/components/agent-panel";
    window.listenForBargeIn=listenForBargeIn;
    window.selectEmployee=async text=>{
      const result=selectSpokenRow(text);
      await new Promise(resolve=>setTimeout(resolve,200));
      return {...result,verified:!!result && selectionVerified(result)};
    };
    window.openEdit=(entity,id=17)=>executeVedaRecordAction({entity,id,mode:"edit"});
    import {Route,Switch} from "wouter";
    import {TooltipProvider} from "@/components/ui/tooltip";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {queueVedaFormFill,waitForVedaFormFill,scanVisibleFormFields,recentFillProblems} from "@/hooks/useVedaFormFill";
    import {queueVedaFormAction} from "@/hooks/useVedaFormActions";
    ${imports.join("\n")}
    const pages={${routes.map((r) => JSON.stringify(r.route) + ":" + r.name).join(",")}};
    const path=window.route;
    const client=new QueryClient({defaultOptions:{queries:{queryFn:async({queryKey})=>(await fetch(queryKey.join("/"))).json(),retry:false}}});
    window.edit=async fields=>{
      const start=Date.now();
      queueVedaFormFill(fields);
      await waitForVedaFormFill();
      await new Promise(r=>setTimeout(r,60));
      const saved=await queueVedaFormAction("save");
      return {saved,problems:recentFillProblems(start).map(p=>p.field)};
    };
    window.fields=()=>scanVisibleFormFields().map(f=>f.name);
    createRoot(document.querySelector("main")).render(<QueryClientProvider client={client}><TooltipProvider>
      <Switch>{Object.entries(pages).map(([pattern,Page])=><Route key={pattern} path={pattern} component={Page}/>)}</Switch>
    </TooltipProvider></QueryClientProvider>);
  `,
  },
});
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
});
const record = {
  signature:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  declarationDate: "2026-05-01",
  employerName: "Test Employer",
  uen: "201912345A",
  signatoryName: "Test",
  createdAt: "2026-05-11",
  lastUsedAt: "2026-05-11",
  salary: "3000",
  employmentCode: "SP17",
  country: "Singapore",
  payrollMonth: 5,
  payrollYear: 2026,
  validUntil: "2026-05-31",
  accountId: 1,
  gstTreatment: "standard_rated",
  reason: "Return",
  piNumber: "PI17",
  joinDate: "2026-05-01",
  dateOfBirth: "1990-01-02",
  department: "IT",
  designation: "Developer",
  address: "Fixture address",
  workType: "monthly",
  month: 5,
  year: 2026,
  reportType: "invoice",
  templateJson: {
    elements: [],
    page: { width: 210, height: 297 },
    sections: [],
  },
  id: 17,
  companyId: 1,
  name: "Fixture",
  employeeId: 17,
  firstName: "Alex",
  lastName: "Demo",
  gender: "Male",
  nationality: "Singapore",
  email: "demo@example.com",
  phone: "81234567",
  status: "draft",
  type: "software",
  renewalCycle: "monthly",
  baseSalary: "3000",
  payrollPeriod: "monthly",
  tag: "FA17",
  category: "Electronics",
  model: "Before",
  serial: "TEST17",
  cost: "250",
  code: "ITEM17",
  unit: "pcs",
  description: "Before",
  customerName: "Customer",
  vendorName: "Vendor",
  supplierName: "Supplier",
  currency: "SGD",
  notes: "Before",
  issueDate: "2026-05-01",
  date: "2026-05-01",
  deliveryDate: "2026-05-10",
  dueDate: "2026-05-20",
  subtotal: "100",
  total: "100",
  amount: "100",
  tax: "0",
  items: [
    {
      description: "Item",
      quantity: 1,
      qty: 1,
      unitPrice: "100",
      amount: "100",
      total: "100",
      unit: "pcs",
    },
  ],
};
const marker = "Verified";
let passed = 0;
async function audit({ route, name, missing = false }) {
  const path = route.replace(":id", "17").replace(":vid", "18");
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [],
    writes = [];
  const item = { ...record };
  if (path.startsWith("/assets"))
    Object.assign(item, { status: "available", type: "Laptop" });
  if (path.startsWith("/licenses") || path.startsWith("/employees"))
    item.status = "active";
  const fields =
    path === "/multi-price-level"
      ? { "Payment Terms": "60 Days" }
      : path === "/bill-of-materials"
        ? { outputQty: 7 }
        : path === "/assets/disposal"
          ? { Remarks: marker }
          : path === "/inventory/batch-expiry"
            ? { "Batch No": marker }
            : path === "/accounting/wht"
              ? { "Nature of Payment": marker }
              : path === "/accounting/chart-of-accounts"
                ? { "Account Name": marker }
                : dialogs[path]
                  ? path === "/payroll/ir8a/employers"
                    ? { employerName: marker }
                    : path === "/payroll"
                      ? { baseSalary: "3456" }
                      : { name: marker }
                  : path.startsWith("/assets")
                    ? { model: marker }
                    : path.startsWith("/licenses")
                      ? { name: marker }
                      : path.includes("/employee-deployment/")
                        ? { "Work Location / Site": marker }
                        : path.includes("/timesheets/")
                          ? { Remarks: marker }
                          : path.includes("vendor-invoices")
                            ? { "Internal Notes": marker }
                            : path.includes("/stock/")
                              ? { "Item Name": marker }
                              : path.includes("report-templates")
                                ? { name: marker }
                                : path.startsWith("/employees")
                                  ? { name: marker }
                                  : path.includes("payroll/config")
                                    ? { baseSalary: "3456" }
                                    : /projects|stock|accounting/.test(path)
                                      ? { description: marker }
                                      : { notes: marker };
  try {
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
    await page.setRequestInterception(true);
    page.on("request", async (r) => {
      const url = new URL(r.url());
      if (url.origin !== "http://veda.invalid") return r.abort();
      if (r.isNavigationRequest())
        return r.respond({
          contentType: "text/html",
          body:
            "<!doctype html><main></main><script>window.route=" +
            JSON.stringify(route) +
            '</script><script src="/bundle.js"></script>',
        });
      if (url.pathname === "/bundle.js")
        return r.respond({
          contentType: "application/javascript",
          body: bundle.outputFiles[0].contents,
        });
      const key = url.pathname.replace(/^\/api/, "");
      const method = r.method();
      if (method !== "GET")
        writes.push({ method, key, body: r.postData() || "" });
      if (missing && key === "/stock-items/17")
        return r.respond({
          status: 404,
          contentType: "application/json",
          body: "{}",
        });
      const data =
        key === "/wht"
          ? {
              records: [
                {
                  ...record,
                  status: "pending",
                  paymentDate: "2026-05-01",
                  nature: "Services",
                  paymentType: "interest",
                  grossAmount: 100,
                  whtAmount: 10,
                  netAmount: 90,
                  whtRate: 10,
                },
              ],
              vendors: [],
            }
          : key === "/assets"
            ? [
                {
                  ...item,
                  status: "disposed",
                  purchaseDate: "2025-01-01",
                  usefulLifeYears: 4,
                },
              ]
            : key === "/accounts"
              ? [
                  {
                    id: 17,
                    code: "5000",
                    name: "Testing",
                    type: "expense",
                    subType: "expense",
                    isActive: true,
                  },
                ]
              : key === "/settings"
                ? {}
                : /\/\d+$/.test(key)
                  ? { ...item, id: Number(key.split("/").pop()) }
                  : [
                        "/ir8a/employers",
                        "/sales-persons",
                        "/email-contacts",
                        "/customers",
                        "/vendors",
                        "/employees",
                        "/licenses",
                        "/payroll/configs",
                      ].includes(key)
                    ? ["/customers", "/vendors"].includes(key)
                      ? [{ ...item, id: 16 }, item]
                      : [item]
                    : [];
      return r.respond({
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem(
        "bom-records-v1:c1",
        JSON.stringify([
          {
            id: "17",
            productId: "17",
            productLabel: "Fixture",
            status: "draft",
            outputQty: 1,
            outputUom: "Pcs",
            version: "V1",
            category: "Test",
            warehouse: "Main",
            effectiveDate: "2026-05-01",
            notes: "",
            labourCost: 0,
            machineCost: 0,
            overhead: 0,
            components: [
              {
                id: "18",
                itemName: "Part",
                itemCode: "PART",
                qty: 1,
                uom: "Pcs",
                wastagePct: 0,
                unitCost: 2,
                availableQty: 20,
              },
            ],
          },
        ]),
      );
      localStorage.setItem(
        "multi-price-invoices-v1",
        JSON.stringify([
          {
            customer: "Fixture",
            currency: "SGD",
            invoiceDate: "2026-05-01",
            paymentTerms: "Immediate",
            rows: [],
            subtotal: 0,
            gst: 0,
            total: 0,
          },
        ]),
      );
      localStorage.setItem(
        "inventory-batch-expiry-rows",
        JSON.stringify([
          {
            id: "17",
            productName: "Fixture",
            productCode: "F17",
            category: "Item",
            batchNo: "Batch17",
            barcode: "",
            supplier: "Vendor",
            warehouse: "Store",
            salesPerson: "",
            customer: "",
            purchaseDate: "2026-01-01",
            mfgDate: "2026-01-01",
            expiryDate: "2030-01-01",
            qty: 3,
            unitPrice: 20,
            imageHue: 1,
          },
        ]),
      );
      const side = location.pathname.includes("suppliers")
        ? "supplier"
        : "customer";
      const staff = { id: "17", label: "Fixture", designation: "Staff" };
      const row = {
        id: "17",
        side,
        companyId: 1,
        deploymentNo: "DEP17",
        deploymentDate: "2026-05-01",
        timesheetNo: "TS17",
        partyId: "17",
        partyName: "Fixture",
        workLocation: "Office",
        employeeId: "17",
        employeeLabel: "Fixture",
        employees: [staff],
        startDate: "2026-05-01",
        endDate: "2026-05-30",
        workFrom: "2026-05-01",
        workTo: "2026-05-01",
        workDate: "2026-05-01",
        workShift: "Day",
        billingRate: "25",
        payRate: "20",
        poNumber: "P17",
        status: "draft",
        entries: [
          {
            id: "18",
            employeeId: "17",
            employeeLabel: "Fixture",
            workFrom: "2026-05-01",
            workTo: "2026-05-01",
            workLocation: "Office",
            dayType: "Weekday",
            normalHours: 8,
            overtimeHours: 0,
            breakHours: 1,
            timeIn: "08:00",
            timeOut: "17:00",
          },
        ],
      };
      for (const key of ["employee-deployments", "timesheets"])
        localStorage.setItem("bizone.manpower." + key, JSON.stringify([row]));
    });
    await page.goto(
      "http://veda.invalid" +
        path +
        (path === "/assets/disposal"
          ? "?mode=edit&assetId=17&saleAmount=100"
          : ""),
      { waitUntil: "load", timeout: 15000 },
    );
    await new Promise((r) => setTimeout(r, 500));
    if (path === "/payroll/ir8a") {
      await page.waitForSelector('[aria-label^="Open IR8A for"]', {
        timeout: 4500,
      });
      const missingRow = await page.evaluate(() =>
        window.selectEmployee("select employee two"),
      );
      assert.equal(missingRow.ok, false);
      const opened = await page.evaluate(async () => {
        Object.defineProperty(navigator, "mediaDevices", {
          value: undefined,
          configurable: true,
        });
        let mic,
          cuts = 0;
        window.SpeechRecognition = class {
          start() {
            mic = this;
          }
          abort() {}
        };
        const ctrl = new AbortController();
        const spoken = "I cannot open the IR8A for that employee";
        const capture = window.listenForBargeIn(
          spoken,
          ctrl.signal,
          () => cuts++,
        );
        const results = [];
        const say = (text) => {
          results.push(
            Object.assign([{ transcript: text }], { isFinal: true }),
          );
          mic.onresult({ results, resultIndex: results.length - 1 });
        };
        say(spoken);
        if (cuts) throw new Error("Speaker echo interrupted the agent");
        say("can you select the text employee one");
        setTimeout(() => ctrl.abort(), 1500);
        const command = await capture;
        if (cuts !== 1) throw new Error("No interruption");
        const result = await window.selectEmployee(command);
        const splitCtrl = new AbortController();
        const split = window.listenForBargeIn(
          spoken,
          splitCtrl.signal,
          () => cuts++,
        );
        results.length = 0;
        await new Promise((r) => setTimeout(r, 550));
        say("select employee");
        say("one");
        setTimeout(() => splitCtrl.abort(), 1500);
        if ((await split) !== "select employee one")
          throw new Error("Split command lost");
        return result;
      });
      assert.equal(opened.detailId, 17);
      assert.equal(opened.verified, true);
      assert.equal(writes.length, 0);
      passed++;
      console.log(
        "PASS IR8A employee one opened and verified, missing row rejected",
      );
      return;
    }
    if (missing && path.startsWith("/stock/")) {
      await page.waitForFunction(
        () => document.body.innerText.includes("Item not found"),
        { timeout: 4500 },
      );
      const result = await page.evaluate((f) => window.edit(f), fields);
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(result.saved, false);
      assert.equal(writes.length, 0);
      console.log("PASS missing stock rejected");
      return;
    }
    if (buttons[path]) {
      assert.ok(
        await page.evaluate((label) => window.press(label), buttons[path]),
        "Edit control not found",
      );
      await new Promise((r) => setTimeout(r, 350));
    }
    if (dialogs[path]) {
      assert.ok(
        await page.evaluate((entity) => window.openEdit(entity), dialogs[path]),
        "No record handler",
      );
      await new Promise((r) => setTimeout(r, 400));
    }
    if (path.startsWith("/stock/"))
      await page
        .waitForSelector("[data-veda-form] input", { timeout: 4000 })
        .catch(() => {});
    if (missing) {
      await page.evaluate(
        (entity) => window.openEdit(entity, 999),
        dialogs[path],
      );
      await new Promise((r) => setTimeout(r, 150));
      const result = await page.evaluate((f) => window.edit(f), fields);
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(writes.length, 0);
      assert.equal(result.saved, false);
      console.log("PASS missing record rejected", path);
      return;
    }
    const before = await page.evaluate(() => [
      document.body.innerText.slice(0, 80),
      ...window.fields().slice(0, 13),
      document.querySelector("main input")?.outerHTML.slice(0, 80),
      document.querySelector("[data-veda-form]")?.querySelectorAll("input")
        .length,
    ]);
    const result = await page.evaluate((f) => window.edit(f), fields);
    await new Promise((r) => setTimeout(r, 400));
    const expected = path.includes("/vouchers/") ? 18 : 17;
    const matches = writes.filter(
      (w) =>
        /^(PUT|PATCH)$/.test(w.method) &&
        (path === "/assets/disposal"
          ? w.key === "/assets/17/dispose"
          : w.key.endsWith("/" + expected)) &&
        w.body.includes(Object.values(fields)[0]),
    );
    const storage = path.includes("employee-deployment")
      ? "bizone.manpower.employee-deployments"
      : path.includes("/timesheets/")
        ? "bizone.manpower.timesheets"
        : path === "/inventory/batch-expiry"
          ? "inventory-batch-expiry-rows"
          : null;
    if (
      path === "/bill-of-materials" &&
      (await page.evaluate(() =>
        JSON.parse(localStorage.getItem("bom-records-v1:c1")).some(
          (r) => r.id === "17" && r.status === "draft" && r.outputQty === 7,
        ),
      ))
    )
      matches.push({ key: "bom-records-v1:c1", body: "{}" });
    if (
      path === "/multi-price-level" &&
      (await page.evaluate(() => {
        const rows = JSON.parse(
          localStorage.getItem("multi-price-invoices-v1"),
        );
        return rows.length === 1 && rows[0].paymentTerms === "60 Days";
      }))
    )
      matches.push({ key: "multi-price-invoices-v1", body: "{}" });
    if (
      storage &&
      (await page.evaluate(
        ([key, marker]) =>
          JSON.parse(localStorage.getItem(key)).some(
            (row) => row.id === "17" && JSON.stringify(row).includes(marker),
          ),
        [storage, marker],
      ))
    )
      matches.push({ key: storage });
    if (
      matches.length === 1 &&
      !errors.length &&
      result.saved &&
      !result.problems.length &&
      writes.length ===
        (storage || ["/bill-of-materials", "/multi-price-level"].includes(path)
          ? 0
          : 1)
    ) {
      passed++;
      console.log(
        "PASS",
        route,
        matches[0].key,
        storage
          ? "local"
          : Object.entries(JSON.parse(matches[0].body))
              .filter(([, v]) => String(v).includes(Object.values(fields)[0]))
              .map(([k]) => k)
              .join(","),
      );
    } else {
      const detail = await page.evaluate(() => [
        Array.from(document.querySelectorAll("[aria-invalid=true]"))
          .slice(0, 4)
          .map((e) => e.getAttribute("data-form-field") || e.name || e.id)
          .join(","),
        document.body.innerText
          .match(/.{0,30}(?:required|invalid|must be).{0,45}/gi)
          ?.join(" ") ||
          document.body.innerText.slice(-95).replace(/\s+/g, " "),
      ]);
      console.log(
        "CHECK",
        route,
        errors[0] || "",
        result.saved,
        result.problems.join(","),
        writes.map((w) => w.key).join(","),
        before.join(","),
        ...detail,
        writes.map((w) => [w.method, w.body.slice(0, 110)]),
      );
    }
  } catch (e) {
    if (missing) process.exitCode = 1;
    console.log("ERROR", route, errors[0] || e.message.slice(0, 120));
  } finally {
    await context.close();
  }
}
try {
  const selected = routes.filter(
    (r) => !process.argv[2] || new RegExp(process.argv[2]).test(r.route),
  );
  for (let i = 0; i < selected.length; i += 3)
    await Promise.all(selected.slice(i, i + 3).map(audit));
  const stock = selected.find((r) => r.route === "/stock/:id/edit");
  if (stock) await audit({ ...stock, missing: true });
  for (const row of selected.filter((r) =>
    ["/customers", "/vendors"].includes(r.route),
  ))
    await audit({ ...row, missing: true });
  console.log(passed, "of", selected.length, "verified");
  if (passed !== selected.length || !selected.length) process.exitCode = 1;
} finally {
  await browser.close();
}
