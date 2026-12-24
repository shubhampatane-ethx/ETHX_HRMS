// Project work tasks and who works on them (Project & Time Management, stage 2). Tasks are ERPNext Tasks of the project
// (not the "[ETHX Assignment]" allocations); a task assignment puts an allocated person on a task with an hour cap.
// Server rules: projectWorkSetup.js.
import { frappe } from "./api/frappeClient";
import { listTry } from "./employeePortal";
import { ASSIGNMENT_MARK } from "./assignments";
import { TASK_ASSIGNMENT } from "./projectWorkSetup";

export const PRIORITIES = ["Low", "Medium", "High", "Urgent"];
const TASK_FIELDS = ["name", "subject", "status", "priority", "exp_start_date", "exp_end_date", "expected_time", "progress", "parent_task", "is_group", "is_milestone", "custom_billable", "custom_task_type", "description", "completed_on", "custom_git_key"];
const TASK_BASIC = ["name", "subject", "status", "priority", "exp_start_date", "exp_end_date", "expected_time", "progress", "parent_task", "is_group"];
const TA_FIELDS = ["name", "project", "task", "allocation", "assignee", "employee_name", "max_hours", "status", "progress", "completed_on", "note"];

/** The project's work tasks (not its allocations), oldest first. */
export async function listProjectTasks(project) {
  const rows = await listTry("Task", { filters: [["project", "=", project]], fields: TASK_FIELDS, orderBy: "creation asc" }, TASK_BASIC);
  return rows.filter((t) => !String(t.description || "").includes(ASSIGNMENT_MARK));
}

/** Who is on the project's tasks (empty before setup has run). */
export const listTaskAssignments = (project) => frappe.getList(TASK_ASSIGNMENT, { filters: [["project", "=", project]], fields: TA_FIELDS, orderBy: "creation asc", limit: 0 }).catch(() => []);

export const saveTask = (name, doc) => (name ? frappe.updateDoc("Task", name, doc) : frappe.createDoc("Task", { status: "Open", ...doc }));
export const assignTask = (doc) => frappe.createDoc(TASK_ASSIGNMENT, { status: "Active", ...doc });
export const updateTaskAssignment = (name, doc) => frappe.updateDoc(TASK_ASSIGNMENT, name, doc);

/** Hours already capped on a task (active and completed assignments; released ones free their hours). */
export const cappedHours = (assignments, task, skip = "") => assignments.filter((a) => a.task === task && a.status !== "Released" && a.name !== skip).reduce((n, a) => n + (Number(a.max_hours) || 0), 0);

/* ------------------------------ employee side ------------------------------ */

/** The signed-in employee's task assignments: [{ ...assignment, task: {...}, project: {...} }]. */
export async function getMyTasks() {
  const r = await frappe.callMethod("ethx_my_tasks");
  const tasks = Object.fromEntries((r?.tasks || []).map((t) => [t.name, t]));
  const projects = Object.fromEntries((r?.projects || []).map((p) => [p.name, p]));
  // A sub-task's phase is its parent group's subject (e.g. "Testing & Quality Assurance").
  const phases = Object.fromEntries((r?.groups || []).map((g) => [g.name, g.subject]));
  return (r?.rows || []).map((a) => {
    const t = tasks[a.task];
    const taskDoc = t ? { ...t, phase: phases[t.parent_task] || "" } : { name: a.task, subject: a.task, phase: "" };
    return { ...a, taskDoc, projectDoc: projects[a.project] || { name: a.project } };
  });
}

/** Progress or Mark Complete on one of my rows. A row with no assignment yet (a project task I'm allocated to) is taken on by the server. */
export const updateMyProgress = (row, progress, complete = false) => frappe.callMethod("ethx_task_progress", { assignment: row.name || "", task: row.task, progress, complete: complete ? 1 : 0 });
