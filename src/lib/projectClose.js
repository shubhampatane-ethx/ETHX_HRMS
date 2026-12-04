// Review, billing and closure of a project (Project & Time Management, stages 4 and 5). Server: projectCloseSetup.js.
import { frappe } from "./api/frappeClient";

/** Approved / pending / billable hours, planned vs total hours allocated and (Time & Material) the amount; null before setup. */
export const getProjectHours = (project) => frappe.callMethod("ethx_project_hours", { project }).catch(() => null);

/** What still blocks closing the project, with its hours (nothing is changed). */
export const reviewClosure = (project) => frappe.callMethod("ethx_close_project", { project, preview: 1 });

/** Confirm Closure: release this project's allocations, complete its task assignments, mark it Closed. */
export const closeProject = (project, signoff, archive) => frappe.callMethod("ethx_close_project", { project, signoff, archive: archive ? 1 : 0 });

/** Budget use as a level against the Admin's warning / critical %: "ok" | "warning" | "critical". */
export function budgetLevel(used, budget, rules) {
  if (!(budget > 0)) return "ok";
  const pct = (used / budget) * 100;
  if (pct >= (Number(rules?.budget_critical_pct) || 100)) return "critical";
  if (pct >= (Number(rules?.budget_warning_pct) || 80)) return "warning";
  return "ok";
}
