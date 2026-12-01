// Project setup and activation (Project & Time Management, stage 1): drafts, submitting for approval, approving or
// returning to draft, and the shared project & time rules. Server side: projectFlowSetup.js.
import { frappe } from "./api/frappeClient";
import { hasPermission } from "../permissions/roles";
import { PROJECT_SETTINGS } from "./projectFlowSetup";

export { BILLING_TYPES, APPROVAL_STATES, WEEKDAYS } from "./projectFlowSetup";

/** A project's approval status. Projects made before approval existed have none and count as Active. */
export const approvalOf = (p) => p?.custom_approval || "Active";
export const isLive = (p) => approvalOf(p) === "Active";

/** Admin, HR Manager or Project Manager - the people who may approve projects (the server checks the same). */
export const canApproveProjects = (user) => hasPermission(user, "dashboard.admin") || hasPermission(user, "dashboard.hr") || hasPermission(user, "dashboard.pm");

/** What still stops a draft from being submitted, in plain words (the server checks the same). */
export function missingForSubmit(f) {
  const out = [];
  if (!String(f.project_name || "").trim()) out.push("Project name");
  if (!String(f.custom_project_code || "").trim()) out.push("Project code");
  if (!f.custom_billing_type) out.push("Billing type");
  if (f.custom_billing_type && f.custom_billing_type !== "Non-Billable" && !f.customer) out.push("Client");
  if (!f.custom_project_manager) out.push("Project manager");
  if (!f.expected_start_date || !f.expected_end_date) out.push("Planned start and end dates");
  if (!(Number(f.custom_budget_hours) > 0)) out.push("Budget hours");
  if (f.custom_billing_type === "Time & Material" && (!(Number(f.custom_rate) > 0) || !f.custom_rate_currency)) out.push("Hourly rate and currency");
  return out;
}

/** Save a project as a draft, or save and submit it for approval. Returns the saved project's name. */
export async function saveProject(name, doc, { submit = false } = {}) {
  const body = { ...doc, custom_approval: submit ? "Pending Approval" : "Draft", ...(submit ? { custom_approval_note: "" } : {}) };
  const saved = name ? await frappe.updateDoc("Project", name, body) : await frappe.createDoc("Project", { ...body, status: "Open", is_active: "Yes" });
  return saved?.name || name;
}

export const submitForApproval = (name) => frappe.updateDoc("Project", name, { custom_approval: "Pending Approval", custom_approval_note: "" });
export const approveProject = (name, note) => frappe.updateDoc("Project", name, { custom_approval: "Active", ...(note ? { custom_approval_note: note } : {}) });
export const returnToDraft = (name, reason) => frappe.updateDoc("Project", name, { custom_approval: "Draft", custom_approval_note: reason });
export const deleteDraft = (name) => frappe.deleteDoc("Project", name);

/* ------------------------------ shared rules ------------------------------ */

export const RULE_DEFAULTS = { daily_hour_limit: 8, allow_future_entries: 0, require_description: 1, reminder_day: "Friday", budget_warning_pct: 80, budget_critical_pct: 100, allow_over_allocation: 0 };

/** The project & time rules (defaults until the Administrator saves them, or before setup has run). */
export async function getProjectRules() {
  try {
    const d = await frappe.getDoc(PROJECT_SETTINGS, PROJECT_SETTINGS);
    return { ...RULE_DEFAULTS, ...Object.fromEntries(Object.entries(d || {}).filter(([k, v]) => k in RULE_DEFAULTS && v !== null && v !== "")) };
  } catch {
    return { ...RULE_DEFAULTS };
  }
}

export const saveProjectRules = (values) => frappe.updateDoc(PROJECT_SETTINGS, PROJECT_SETTINGS, values);
