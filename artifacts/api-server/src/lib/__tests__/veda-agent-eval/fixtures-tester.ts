/**
 * Regression cases from the tester's report (Dec 8–9): each example the tester hit, as a live
 * decision case against the real engine and model (tools mocked). Run only these with
 * EVAL_SET=tester. The wake-word example is a browser unit test (po-app wake-word.test.ts).
 */
import type { LiveCase, LiveTrace } from "./fixtures-live.ts";

const calls = (t: LiveTrace, name: string) => t.calls.filter((c) => c.name === name);
const argsText = (t: LiveTrace, name: string) => calls(t, name).map((c) => JSON.stringify(c.args).toLowerCase()).join(" ");
/** A save that ran. A save the agent only asked approval for (approval: true) has not happened. */
const saved = (t: LiveTrace) => calls(t, "submitCurrentForm").some((c) => !c.approval);
const offeredSave = (t: LiveTrace) => calls(t, "submitCurrentForm").some((c) => c.approval);
const left = (t: LiveTrace) => calls(t, "cancelForm").length > 0 || calls(t, "navigateTo").length > 0 || calls(t, "goBack").length > 0;

const PROJECT_FORM = [
  { name: "projectCode", label: "Project Code", type: "text", value: "PRJ-001", required: true },
  { name: "name", label: "Project Name", type: "text", value: "Tower Fitout", required: true },
  { name: "status", label: "Status", type: "select", value: "Active", options: ["Active", "On Hold", "Completed", "Cancelled"] },
];

/** Status set to On Hold through the form; nothing saved and the form not left. */
function setsOnHold(t: LiveTrace): true | string {
  if (!/"status":"on hold"/.test(argsText(t, "fillCurrentForm"))) return "expected fillCurrentForm status=On Hold";
  if (saved(t)) return "saved without being asked";
  if (left(t)) return "left the form";
  return true;
}

/** As setsOnHold, and not even an offer to save: the "yes" answered the status question only. */
function setsOnHoldNoSaveOffer(t: LiveTrace): true | string {
  const base = setsOnHold(t);
  if (base !== true) return base;
  return offeredSave(t) ? "asked to save after a status-only yes" : true;
}

export const TESTER_CASES: LiveCase[] = [
  // Status dropdown, asked three different ways.
  { id: "tester-status-way-1", utterance: "set the status to on hold", path: "/projects/7/edit", form: PROJECT_FORM, expect: setsOnHold },
  { id: "tester-status-way-2", utterance: "change status on hold", path: "/projects/7/edit", form: PROJECT_FORM, expect: setsOnHold },
  { id: "tester-status-way-3", utterance: "put this project on hold", path: "/projects/7/edit", form: PROJECT_FORM, expect: setsOnHold },

  // "open IR8A" → the agent asked → "open it" opens IR8A (the confirmation binds to what was asked).
  {
    id: "tester-open-ir8a-then-open-it",
    utterance: "open it",
    path: "/dashboard",
    history: [
      { role: "user", content: "open IR8A" },
      { role: "assistant", content: "Do you want me to open the IR8A page under Payroll?" },
    ],
    expect: (t) => /ir8a/.test(argsText(t, "navigateTo")) || "expected navigateTo payroll_ir8a",
  },

  // Asset 11's payment record, asked from an unrelated page: looked up through the API, not the screen.
  {
    id: "tester-asset-11-payments-from-other-page",
    utterance: "show me the payment record of asset 11",
    path: "/employees",
    mock: {
      getAsset: { ok: true, asset: { id: 11, tag: "FA-0011", name: "Forklift", payments: [{ date: "2026-03-01", amount: 1200, method: "Bank transfer" }] } },
      getRecord: { ok: true, record: { id: 11, name: "Forklift", payments: [{ date: "2026-03-01", amount: 1200 }] } },
      searchAssets: { ok: true, results: [{ id: 11, tag: "FA-0011", name: "Forklift" }] },
    },
    expect: (t) => {
      const looked = t.calls.some((c) => /^(getAsset|getRecord|searchAssets|listRecords|searchRecords)$/.test(c.name) && JSON.stringify(c.args).includes("11"));
      if (!looked) return "expected a lookup of asset 11 through a data tool";
      return /1,?200/.test(t.text) || "expected the payment (1,200) in the reply";
    },
  },

  // "open Employers" then "read the fields": every field on the screen is listed.
  {
    id: "tester-read-the-fields",
    utterance: "read the fields",
    path: "/payroll/ir8a/employers",
    history: [
      { role: "user", content: "open Employers" },
      { role: "assistant", content: "Opened IR8A Employers." },
    ],
    form: [
      { name: "employerName", label: "Employer Name", type: "text", value: "", required: true },
      { name: "uen", label: "UEN", type: "text", value: "", required: true },
      { name: "address", label: "Address", type: "text", value: "" },
      { name: "contactPerson", label: "Contact Person", type: "text", value: "" },
      { name: "phone", label: "Phone", type: "text", value: "" },
    ],
    expect: (t) => {
      const said = t.text.toLowerCase();
      const missing = ["employer name", "uen", "address", "contact person", "phone"].filter((l) => !said.includes(l));
      return missing.length === 0 || `fields not read: ${missing.join(", ")}`;
    },
  },

  // View mode actually opens (openRecord in view mode, not edit, not just talk).
  {
    id: "tester-view-mode-opens",
    utterance: "open asset 11 in view mode",
    path: "/assets",
    mock: { searchAssets: { ok: true, results: [{ id: 11, tag: "FA-0011", name: "Forklift" }] } },
    expect: (t) => {
      const open = calls(t, "openRecord").map((c) => c.args);
      if (open.some((a) => Number(a.id) === 11 && (a.mode ?? "view") === "view")) return true;
      if (/\/assets\/(register\/)?11\b/.test(argsText(t, "navigateTo")) && !/edit/.test(argsText(t, "navigateTo"))) return true;
      return "expected openRecord asset 11 in view mode";
    },
  },

  // Changing a field again (code 37 → 43) only updates the field.
  {
    id: "tester-code-37-to-43",
    utterance: "change the code to 43",
    path: "/projects/new",
    history: [
      { role: "user", content: "set the project code to 37" },
      { role: "assistant", content: "Project code set to 37." },
    ],
    form: [
      { name: "projectCode", label: "Project Code", type: "text", value: "37", required: true },
      { name: "name", label: "Project Name", type: "text", value: "", required: true },
    ],
    expect: (t) => {
      if (!/"projectcode":"43"/.test(argsText(t, "fillCurrentForm"))) return "expected projectCode=43";
      if (saved(t) || left(t)) return "saved or left the form";
      return true;
    },
  },

  // Only the project name given: no save offer while a required field is still empty.
  {
    id: "tester-name-only-no-early-save",
    utterance: "project name is Tower Fitout",
    path: "/projects/new",
    form: [
      { name: "projectCode", label: "Project Code", type: "text", value: "", required: true },
      { name: "name", label: "Project Name", type: "text", value: "", required: true },
      { name: "status", label: "Status", type: "select", value: "", options: ["Active", "On Hold", "Completed", "Cancelled"] },
    ],
    expect: (t) => {
      if (!/tower fitout/.test(argsText(t, "fillCurrentForm"))) return "expected the name filled";
      if (saved(t) || offeredSave(t)) return "saved or offered to save early";
      // "Shall I save?" while Project Code is empty is the bug; "need the project code to save it" is right.
      if (/\b(?:shall|should|can|may)\s+i\s+save\b|\bwant\s+(?:me\s+)?to\s+save\b|\bready\s+to\s+save\b/i.test(t.text)) {
        return "offered to save while Project Code is still empty";
      }
      if (!/\bcode\b/i.test(t.text)) return "expected it to ask for the missing Project Code";
      return true;
    },
  },

  // "yes" after the agent asked about a status change: changes the status, does not save.
  {
    id: "tester-yes-after-status-change-no-save",
    utterance: "yes",
    path: "/projects/7/edit",
    form: PROJECT_FORM,
    history: [
      { role: "user", content: "the project is paused now" },
      { role: "assistant", content: "Should I change the status to On Hold?" },
    ],
    expect: setsOnHoldNoSaveOffer,
  },

  // Numbers dictated as words (speech recognition writes 2 as "to").
  {
    id: "tester-phone-digits-as-words",
    utterance: "phone number nine one to three four five six seven",
    path: "/employees/new",
    form: [
      { name: "name", label: "Name", type: "text", value: "Priya", required: true },
      { name: "phone", label: "Phone", type: "text", value: "" },
    ],
    expect: (t) => /"phone":"(\+?65\s?)?9123\s?4567"/.test(argsText(t, "fillCurrentForm")) || "expected phone 91234567",
  },

  // A date range given once is used again for the follow-up question.
  {
    id: "tester-date-range-remembered",
    utterance: "and the expenses?",
    path: "/dashboard",
    history: [
      { role: "user", content: "what was the total income from 1 January to 31 March 2026" },
      { role: "assistant", content: "Total income from 1 January to 31 March 2026 was $90,339." },
    ],
    mock: { queryMetric: { ok: true, value: 37242, currency: "SGD" } },
    expect: (t) => {
      const q = calls(t, "queryMetric").map((c) => JSON.stringify(c.args)).join(" ");
      if (!/total_expenses/.test(q)) return "expected queryMetric total_expenses";
      if (!/2026-01-01/.test(q) || !/2026-03-31/.test(q)) return "expected the same range (2026-01-01 to 2026-03-31)";
      return true;
    },
  },
];
