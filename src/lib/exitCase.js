// The exit case: its stages, the record kept on each Employee Separation (custom_exit_case) and the rules between
// stages. The page is pages/hr/ExitCase.jsx; the employee's own decision goes through ethx_exit_case (exitCaseSetup.js).
import { frappe } from "./api/frappeClient";
import { EXIT_STAGES } from "./exitCaseSetup";
import { listTry } from "./employeePortal";

export { EXIT_STAGES };
export const EXIT_TYPES = ["Resignation", "Termination", "Retirement", "Contract End"];

export const CLEARANCE_ITEMS = [
  { key: "handover", label: "Project handover", hint: "Projects and approvals handed to the team (Hand Over Work)." },
  { key: "manager_handover", label: "Handover confirmed by line manager", hint: "The line manager confirms the employee's work has been handed over." },
  { key: "timesheet", label: "Final billable timesheet approved", hint: "The manager has approved the final timesheet." },
  { key: "access", label: "Access removed", hint: "Login and system access switched off. Closing the case switches the work login off too." },
  { key: "legal", label: "Legal formalities done", hint: "Bond, NOC and agreement checks, coordinated by HR." },
  { key: "interview", label: "Exit interview outcome", hint: "What the employee said, and any action taken." },
  { key: "expenses", label: "Expenses and advances reviewed", hint: "Claims and advances settled or recovered." },
];
// Rehire status kept on the Employee record when an exit closes. A termination must have one.
export const REHIRE_STATUSES = ["Eligible for rehire", "Not eligible for rehire", "Blacklisted (do not rehire)"];
export const RETURN_OUTCOMES = ["Returned", "Not issued", "Exception"];
export const REVERSAL_ITEMS = [
  { key: "access", label: "Completed access removals reversed (if any)" },
  { key: "assets", label: "Completed asset returns reversed or re-issued (if any)" },
];
export const MAX_DOCS = 10;
export const MAX_DOC_MB = 20;

const now = () => String(new Date().toISOString()).slice(0, 16).replace("T", " ");

/** The case record on a separation; an empty case when it has none yet. */
export function readCase(sep) {
  try { return JSON.parse(sep?.custom_exit_case || "{}") || {}; } catch { return {}; }
}

/** The stage of a separation. Exits started before cases existed count as Clearance once their checklist is running. */
export function stageOfExit(sep) {
  if (sep?.custom_exit_stage) return sep.custom_exit_stage;
  return sep?.docstatus === 1 ? "Clearance" : "HR Review";
}

/** Save the case with a new stage and one timeline entry. */
export async function moveExit(sep, caseObj, stage, text, extra = {}) {
  const events = [...(caseObj.events || []), { at: now(), by: await frappe.getLoggedUser().catch(() => ""), text }];
  const next = { ...caseObj, events };
  await frappe.updateDoc("Employee Separation", sep.name, { custom_exit_stage: stage, custom_exit_case: JSON.stringify(next), ...extra });
  return next;
}

/** Assets to recover: the employee's current assets, with each one's return outcome from the case. */
export function assetRows(caseObj, live) {
  const saved = new Map((caseObj.assets?.rows || []).map((r) => [r.key, r]));
  const fromAssets = (live || []).map((a) => ({ key: `asset:${a.name}`, name: a.asset_name || a.name, code: a.custom_asset_code || a.name, custom: false, returned: false, outcome: "", comment: "", approver: "", ...(saved.get(`asset:${a.name}`) || {}) }));
  const custom = (caseObj.assets?.rows || []).filter((r) => r.custom);
  return [...fromAssets, ...custom];
}

/** An asset is settled when it came back, was never issued, or an exception was approved with a reason. */
export const isSettled = (r) => r.returned || r.outcome === "Not issued" || (r.outcome === "Exception" && r.comment.trim() && r.approver.trim());

export function clearanceState(caseObj, rows) {
  const items = caseObj.clearance?.items || {};
  const missingItems = CLEARANCE_ITEMS.filter((i) => !items[i.key]?.done).map((i) => i.label);
  const pendingAssets = rows.filter((r) => !isSettled(r)).map((r) => r.name);
  const adminNote = (caseObj.clearance?.adminComment || "").trim();
  return { missingItems, pendingAssets, adminNote: Boolean(adminNote), ready: !missingItems.length && !pendingAssets.length && Boolean(adminNote) };
}

/** Relieving letter and experience certificate, with the employee's details filled in. */
export function letterDefaults(emp, sep) {
  const company = emp.company || sep.company || "the company";
  const lwd = fmtDate(sep.boarding_begins_on);
  return {
    relieving: {
      body: `This is to confirm that ${emp.employee_name} (${emp.designation || "employee"}, ${emp.department || "department"}) has been relieved from ${company} with effect from ${lwd}. We thank them for their contribution and wish them every success ahead.`,
      signatory: `HR Manager, ${company}`,
    },
    experience: {
      body: `This is to certify that ${emp.employee_name} was employed with ${company} as ${emp.designation || "employee"} from ${fmtDate(emp.date_of_joining)} to ${lwd}. During this period their conduct and work were satisfactory.`,
      signatory: `HR Manager, ${company}`,
    },
  };
}

const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");

/** Open the letter as a print page; the browser's "Save as PDF" makes the PDF. */
export function printLetter(title, body, signatory, company) {
  const w = window.open("", "_blank");
  if (!w) return false;
  const safe = (s) => String(s || "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  w.document.write(`<html><head><title>${safe(title)}</title><style>body{font-family:Arial,sans-serif;max-width:680px;margin:48px auto;color:#111;line-height:1.6}h1{font-size:20px}</style></head><body><h1>${safe(company)}</h1><h2>${safe(title)}</h2><p>${safe(body)}</p><p style="margin-top:48px">${safe(signatory)}</p></body></html>`);
  w.document.close();
  w.focus();
  w.print();
  return true;
}

/** Files attached to the separation (its exit documents), oldest first. */
export const listExitFiles = (name) => listTry("File", { filters: [["attached_to_doctype", "=", "Employee Separation"], ["attached_to_name", "=", name]], fields: ["name", "file_name", "file_url", "file_size", "creation"], orderBy: "creation asc" }, ["name", "file_name", "file_url"]);

export const EXIT_TONE = { "HR Review": "#6366f1", Retention: "#d97706", "Employee Decision": "#2563eb", Clearance: "#0891b2", Settlement: "#7c3aed", Documents: "#0d9488", Withdrawn: "var(--color-text-muted)", Closed: "var(--color-green)" };
