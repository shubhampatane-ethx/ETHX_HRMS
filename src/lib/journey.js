// Hire-to-retire data: probation, contracts, engagement status and what's due soon (see journeySetup.js).
import { frappe } from "./api/frappeClient";
import { isoDate, listTry } from "./employeePortal";
import { listAssignments, parseAssignment } from "./assignments";
import { CONTRACT_DOCTYPE } from "./journeySetup";

export { CONTRACT_DOCTYPE };

/* ---- dates ---- */
const parse = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
export const addDaysIso = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return fmt(d); };
export const addMonthsIso = (iso, n) => { const d = parse(iso); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return fmt(d); };
/** Whole days from today to a date (negative when it has passed). */
export const daysTo = (iso) => (iso ? Math.round((parse(iso) - parse(isoDate())) / 86400000) : null);

export const PROBATION_MONTHS = 6;
const EMP_FIELDS = ["name", "employee_name", "designation", "department", "company", "status", "user_id", "date_of_joining", "date_of_retirement", "reports_to", "image", "custom_is_contractor", "custom_probation_status", "custom_probation_end", "custom_confirmed_on"];
const EMP_BASIC = ["name", "employee_name", "designation", "department", "company", "status", "user_id", "date_of_joining", "reports_to"];
const CONTRACT_FIELDS = ["name", "employee", "employee_name", "company", "status", "engagement_type", "vendor", "start_date", "end_date", "rate", "rate_per", "project", "scope", "previous_contract", "extension_status", "requested_end_date", "extension_reason", "ended_on", "end_reason", "modified"];

/** Is the probation / contract setup on the server yet? (the fields come with the Administrator's next sign-in) */
export const hasProbation = (employees) => employees.some((e) => "custom_probation_status" in e);

/** Everything the hire-to-retire tabs need, in one go. Contracts are [] (and `contractsReady` false) until installed. */
export async function loadJourney() {
  const [employees, contracts, assignments] = await Promise.all([
    listTry("Employee", { filters: [["status", "=", "Active"]], fields: EMP_FIELDS, orderBy: "employee_name asc" }, EMP_BASIC),
    frappe.getList(CONTRACT_DOCTYPE, { fields: CONTRACT_FIELDS, orderBy: "end_date desc", limit: 0 }).then((r) => ({ ok: true, rows: r })).catch(() => ({ ok: false, rows: [] })),
    listAssignments().then((r) => r.map(parseAssignment)).catch(() => []),
  ]);
  return { employees, byId: Object.fromEntries(employees.map((e) => [e.name, e])), contracts: contracts.rows, contractsReady: contracts.ok, assignments };
}

/** The contract that's in force today for a worker (or the next one starting), if any. */
export function currentContract(contracts, employee, on = isoDate()) {
  const mine = contracts.filter((c) => c.employee === employee && c.status === "Active");
  return mine.find((c) => c.start_date <= on && c.end_date >= on) || mine.filter((c) => c.start_date > on).sort((a, b) => a.start_date.localeCompare(b.start_date))[0] || null;
}

/** Their assignments running today. */
export const activeAssignments = (assignments, email, on = isoDate()) => (email ? assignments.filter((a) => a.assignees.includes(email) && !["Completed", "Cancelled"].includes(a.status) && a.start <= on && (a.end || a.eta) >= on) : []);

/**
 * Where someone stands today (the flowchart's gap rules):
 *  permanent - Assigned, or Available / Bench;
 *  contractor - Assigned, Active / Unassigned (valid contract, no work today), or No Active Engagement (no contract).
 */
export function engagementOf(d, e) {
  const working = activeAssignments(d.assignments, e.user_id);
  if (!Number(e.custom_is_contractor)) return working.length ? { label: "Assigned", tone: "green", working } : { label: "Available / Bench", tone: "amber", working };
  const c = currentContract(d.contracts, e.name);
  if (!c || c.start_date > isoDate()) return { label: "No Active Engagement", tone: "red", working, contract: c };
  return working.length ? { label: "Assigned", tone: "green", working, contract: c } : { label: "Active / Unassigned", tone: "amber", working, contract: c };
}

/* ---- probation ---- */
const note = (doctype, name, text) => frappe.createDoc("Comment", { comment_type: "Comment", reference_doctype: doctype, reference_name: name, content: text }).catch(() => {});

export async function setProbation(emp, { status, end, reason }) {
  const patch = { custom_probation_status: status };
  if (end !== undefined) patch.custom_probation_end = end || null;
  if (status === "Confirmed") patch.custom_confirmed_on = isoDate();
  await frappe.updateDoc("Employee", emp.name, patch);
  await note("Employee", emp.name, `Probation: ${status}${end ? ` (ends ${end})` : ""}${reason ? ` · ${reason}` : ""}`);
}

/* ---- contracts ---- */
export async function saveContract(existing, data) {
  const doc = {
    employee: data.employee, engagement_type: data.engagement_type, vendor: data.engagement_type === "Vendor" ? data.vendor || null : null,
    start_date: data.start_date, end_date: data.end_date, rate: Number(data.rate) || 0, rate_per: data.rate_per, project: data.project || null, scope: data.scope || null,
    ...(existing ? {} : { status: "Active", previous_contract: data.previous_contract || null }),
  };
  return existing ? frappe.updateDoc(CONTRACT_DOCTYPE, existing.name, doc) : frappe.createDoc(CONTRACT_DOCTYPE, doc);
}

/** HR User: ask for a later end date. HR Manager / Administrator: approve it at once (`approve`). */
export async function extendContract(c, { end, reason, approve }) {
  if (approve) {
    await frappe.updateDoc(CONTRACT_DOCTYPE, c.name, { end_date: end, extension_status: "Approved", requested_end_date: null, extension_reason: reason || null });
    await note(CONTRACT_DOCTYPE, c.name, `Extended from ${c.end_date} to ${end}${reason ? ` · ${reason}` : ""}`);
  } else {
    await frappe.updateDoc(CONTRACT_DOCTYPE, c.name, { extension_status: "Requested", requested_end_date: end, extension_reason: reason || null });
    await note(CONTRACT_DOCTYPE, c.name, `Extension to ${end} requested${reason ? ` · ${reason}` : ""}`);
  }
}

export async function decideExtension(c, approve, why = "") {
  if (approve) await frappe.updateDoc(CONTRACT_DOCTYPE, c.name, { end_date: c.requested_end_date, extension_status: "Approved", requested_end_date: null });
  else await frappe.updateDoc(CONTRACT_DOCTYPE, c.name, { extension_status: "Rejected", requested_end_date: null });
  await note(CONTRACT_DOCTYPE, c.name, approve ? `Extension to ${c.requested_end_date} approved` : `Extension to ${c.requested_end_date} rejected${why ? ` · ${why}` : ""}`);
}

/** End the engagement on a date: the contract closes, and optionally their open assignments end with it. */
export async function endContract(c, { on, reason, status = "Ended" }) {
  await frappe.updateDoc(CONTRACT_DOCTYPE, c.name, { status, ended_on: on, end_reason: reason || null, end_date: on < c.end_date ? on : c.end_date, extension_status: c.extension_status === "Requested" ? "Rejected" : c.extension_status || null, requested_end_date: null });
  await note(CONTRACT_DOCTYPE, c.name, `${status === "Converted" ? "Converted to permanent" : "Engagement ended"} on ${on}${reason ? ` · ${reason}` : ""}`);
}

/* ---- what's due soon ---- */
/** Probation, contract and assignment end dates, retirements and extension requests that need HR soon. */
export function dueSoon(d) {
  const out = [];
  const today = isoDate();
  for (const e of d.employees) {
    if (["Pending", "Extended"].includes(e.custom_probation_status) && e.custom_probation_end && daysTo(e.custom_probation_end) <= 30) out.push({ key: `prob-${e.name}`, kind: "Probation Review", date: e.custom_probation_end, emp: e, tab: "probation" });
    if (e.date_of_retirement && e.date_of_retirement >= today && daysTo(e.date_of_retirement) <= 90) out.push({ key: `ret-${e.name}`, kind: "Retirement", date: e.date_of_retirement, emp: e, tab: "exits" });
  }
  for (const c of d.contracts.filter((x) => x.status === "Active")) {
    const emp = d.byId[c.employee] || { name: c.employee, employee_name: c.employee_name };
    if (c.extension_status === "Requested") out.push({ key: `ext-${c.name}`, kind: "Extension Request", date: c.end_date, emp, tab: "contracts", sub: `${c.name} ends · extension to ${c.requested_end_date.split("-").reverse().join("/")} asked` });
    else if (daysTo(c.end_date) <= 30) out.push({ key: `con-${c.name}`, kind: "Contract Ends", date: c.end_date, emp, tab: "contracts", sub: c.name });
  }
  const byUser = Object.fromEntries(d.employees.filter((e) => e.user_id).map((e) => [e.user_id, e]));
  for (const a of d.assignments.filter((x) => !["Completed", "Cancelled"].includes(x.status) && x.eta && daysTo(x.eta) <= 14 && daysTo(x.eta) >= -30)) {
    const emp = byUser[a.assignees[0]];
    if (emp) out.push({ key: `asg-${a.name}`, kind: "Assignment Ends", date: a.eta, emp, link: "/pm/assignments", sub: a.subject || a.project });
  }
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
