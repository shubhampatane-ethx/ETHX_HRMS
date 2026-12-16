// Project setup and activation (Project & Time Management, stage 1): drafts, submitting for approval, approving or
// returning to draft, and the shared project & time rules. Server side: projectFlowSetup.js.
import { frappe } from "./api/frappeClient";
import { hasPermission } from "../permissions/roles";
import { PROJECT_SETTINGS } from "./projectFlowSetup";
import { addDefaultTasks, getDefaultTaskList } from "./projectTaskTemplate";
import { notify } from "../components/ui/dialogs";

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
  if (!f.custom_billing_type) out.push("Billing type");
  if (f.custom_billing_type && f.custom_billing_type !== "Non-Billable" && !f.customer) out.push("Client");
  if (!f.custom_project_manager) out.push("Project manager");
  if (!f.expected_start_date || !f.expected_end_date) out.push("Planned start and end dates");
  if (!(Number(f.custom_budget_hours) > 0)) out.push("Total hours allocated");
  if (f.custom_billing_type === "Time & Material" && (!(Number(f.custom_rate) > 0) || !f.custom_rate_currency)) out.push("Hourly rate and currency");
  return out;
}

/**
 * The Customer for a client typed by name: an existing one (by ID or name, any case), else a new Customer is created.
 * Returns the Customer ID, or "" for none.
 */
export async function ensureCustomer(text) {
  const typed = String(text || "").trim().replace(/\s+/g, " ");
  if (!typed) return "";
  const lower = typed.toLowerCase();
  const found = await frappe.getList("Customer", { filters: [["name", "=", typed]], fields: ["name"], limit: 1 }).catch(() => []);
  if (found[0]) return found[0].name;
  const byName = await frappe.getList("Customer", { filters: [["customer_name", "like", typed]], fields: ["name", "customer_name"], limit: 20 }).catch(() => []);
  const same = byName.find((c) => String(c.customer_name).toLowerCase() === lower || String(c.name).toLowerCase() === lower);
  if (same) return same.name;
  try {
    const made = await frappe.createDoc("Customer", { customer_name: typed, customer_type: "Company" })
      // Older sites need the group and territory set.
      .catch(() => frappe.createDoc("Customer", { customer_name: typed, customer_type: "Company", customer_group: "All Customer Groups", territory: "All Territories" }));
    return made?.name || typed;
  } catch (e) {
    const err = new Error("client");
    err.userMessage = `Couldn't add the client "${typed}". Your account may not be allowed to add clients: ask HR or the Administrator to add it, or pick an existing client.`;
    err.cause = e;
    throw err;
  }
}

/** Save a project as a draft, or save and submit it for approval. Returns the saved project's name. */
export async function saveProject(name, doc, { submit = false } = {}) {
  if (doc.customer) doc = { ...doc, customer: await ensureCustomer(doc.customer) };
  const body = { ...doc, custom_approval: submit ? "Pending Approval" : "Draft", ...(submit ? { custom_approval_note: "" } : {}) };
  const saved = name ? await frappe.updateDoc("Project", name, body) : await frappe.createDoc("Project", { ...body, status: "Open", is_active: "Yes" });
  // A new project starts with the default task list; its managers can change the tasks afterwards.
  if (!name && saved?.name) {
    const { failed } = await addDefaultTasks(saved.name, await getDefaultTaskList());
    if (failed) notify({ tone: "info", title: "Some default tasks were not added", message: `${failed} task${failed === 1 ? "" : "s"} could not be created. Add them from the project's Tasks page.` });
  }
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
