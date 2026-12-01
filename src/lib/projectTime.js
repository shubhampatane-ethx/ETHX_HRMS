// Billable time against caps (Project & Time Management, stage 3): hours used on each task, cap extension requests
// and adjustment requests for approved hours. Server side: projectTimeSetup.js.
import { frappe } from "./api/frappeClient";
import { CAP_REQUEST, TIME_ADJUSTMENT } from "./projectTimeSetup";

/** Hours used (submitted, pending + approved) and approved on each of my task assignments, plus my requests. */
export async function getMyTime() {
  try {
    const r = await frappe.callMethod("ethx_my_time");
    return { usage: r?.usage || {}, caps: r?.caps || [], adjustments: r?.adjustments || [] };
  } catch {
    return { usage: {}, caps: [], adjustments: [] };
  }
}

export const requestCap = (assignment, extraHours, reason) => frappe.callMethod("ethx_request_cap", { assignment, extra_hours: extraHours, reason });
export const requestAdjustment = (timesheet, detail, newHours, reason) => frappe.callMethod("ethx_request_adjustment", { timesheet, detail, new_hours: newHours, reason });

const CAP_FIELDS = ["name", "task_assignment", "project", "task", "assignee", "employee_name", "current_cap", "used_hours", "extra_hours", "reason", "status", "decision_note", "decided_by", "creation"];
const ADJ_FIELDS = ["name", "timesheet", "detail", "employee", "employee_name", "project", "task", "work_date", "original_hours", "new_hours", "reason", "status", "decision_note", "decided_by", "creation"];

/** Requests on the given projects (empty before setup has run). */
export const listCapRequests = (projects) => (projects?.length ? frappe.getList(CAP_REQUEST, { filters: [["project", "in", projects]], fields: CAP_FIELDS, orderBy: "creation desc", limit: 200 }).catch(() => []) : Promise.resolve([]));
export const listAdjustments = (projects) => (projects?.length ? frappe.getList(TIME_ADJUSTMENT, { filters: [["project", "in", projects]], fields: ADJ_FIELDS, orderBy: "creation desc", limit: 200 }).catch(() => []) : Promise.resolve([]));

export const decideCap = (name, status, note) => frappe.updateDoc(CAP_REQUEST, name, { status, decision_note: note || null });
export const decideAdjustment = (name, status, note) => frappe.updateDoc(TIME_ADJUSTMENT, name, { status, decision_note: note || null });
