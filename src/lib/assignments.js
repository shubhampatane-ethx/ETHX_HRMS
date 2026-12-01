// Project allocations ("assignments"): a Project Manager allocates an employee to a project with a role, a start date,
// an ETA (end date) and an allocation % of their day (hours per day follow from the daily hour limit). Each assignment is an ERPNext Task assigned to the employee's
// user, so it shows up in ERPNext too. The role / hours per day live in the task description.
// The employee's monthly timesheet is pre-filled from these (see EmpTimesheet.jsx).
import { frappe } from "./api/frappeClient";
import { listTry } from "./employeePortal";

export const ASSIGNMENT_MARK = "[ETHX Assignment]";

const pad = (n) => String(n).padStart(2, "0");
const nextDay = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  const n = new Date(y, m - 1, d + 1);
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};

/** Monday-Friday days between two ISO dates, inclusive. */
export function workingDays(start, end) {
  let count = 0;
  for (let d = start; d && end && d <= end; d = nextDay(d)) {
    const [y, m, day] = d.split("-").map(Number);
    const wd = new Date(y, m - 1, day).getDay();
    if (wd !== 0 && wd !== 6) count += 1;
  }
  return count;
}

// The assignee is also written into the description: ERPNext clears Task._assign when a task is completed or
// cancelled, which used to make finished assignments lose their employee.
export function composeAssignment({ role, hoursPerDay, allocationPct, notes, email, override }) {
  return [ASSIGNMENT_MARK, `Role: ${role}`, allocationPct != null && `Allocation: ${allocationPct}%`, `Hours per day: ${hoursPerDay}`, email && `Assignee: ${email}`, override && `Override: ${override}`, notes && `Notes: ${notes}`].filter(Boolean).join("\n");
}

/** Hours per day for an allocation % (100% = the daily hour limit). */
export const hoursForPct = (pct, limit = 8) => Math.round((Number(pct) || 0) * (Number(limit) || 8)) / 100;

const plain = (t = "") => String(t).replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const pick = (text, key) => new RegExp(`^\\s*${key}:\\s*(.*)$`, "mi").exec(text)?.[1]?.trim() || "";

/** Turn an assignment Task into { role, hoursPerDay, allocationPct, start, eta, end, assignees, ... }. */
export function parseAssignment(task) {
  const text = plain(task.description);
  const days = workingDays(task.exp_start_date, task.exp_end_date);
  const hoursPerDay = Number(pick(text, "Hours per day")) || (task.expected_time && days ? Math.round((task.expected_time / days) * 100) / 100 : 8);
  let assignees = [];
  try { assignees = JSON.parse(task._assign || "[]"); } catch { /* ignore */ }
  if (!assignees.length && pick(text, "Assignee")) assignees = [pick(text, "Assignee")];
  const finishedEarly = task.status === "Completed" && task.completed_on && task.completed_on < task.exp_end_date;
  return {
    name: task.name,
    subject: task.subject,
    project: task.project,
    status: task.status,
    role: pick(text, "Role") || task.subject,
    hoursPerDay,
    // Older assignments have hours per day only: their % is worked out from an 8-hour day.
    allocationPct: Number(pick(text, "Allocation").replace("%", "")) || Math.round((hoursPerDay / 8) * 100),
    override: pick(text, "Override"),
    notes: pick(text, "Notes"),
    start: task.exp_start_date,
    eta: task.exp_end_date,
    end: finishedEarly ? task.completed_on : task.exp_end_date,
    assignees,
  };
}

/**
 * Who an assignment is for: their login when they have one, otherwise their employee ID - people who have joined but
 * don't sign in yet can still be put on a project. The key is written in the assignment ("Assignee: …").
 */
export const assigneeKey = (e) => (e ? e.user_id || e.name || "" : "");
/** A login (email) rather than an employee ID. */
export const isLoginKey = (k) => String(k || "").includes("@");
/** employee lookup by either key: { [login]: employee, [employee ID]: employee } */
export function peopleIndex(employees) {
  const map = {};
  for (const e of employees || []) {
    map[e.name] = e;
    if (e.user_id) map[e.user_id] = e;
  }
  return map;
}
/** Does this assignment belong to this employee (by login or by employee ID)? */
export const assignedTo = (a, e) => Boolean(e) && (a.assignees || []).some((k) => k === e.name || (e.user_id && k === e.user_id));

const FIELDS = ["name", "subject", "project", "status", "exp_start_date", "exp_end_date", "expected_time", "description", "completed_on", "_assign", "modified"];
const BASIC = FIELDS.filter((f) => f !== "completed_on");

/** Every assignment this user may see (a Project Manager sees their company's). */
export function listAssignments() {
  return listTry("Task", { filters: [["description", "like", `%${ASSIGNMENT_MARK}%`]], fields: FIELDS, orderBy: "exp_end_date asc" }, BASIC);
}

/** The signed-in employee's own assignments that overlap [from, to]. */
export async function getMyAssignments(email, from, to, employeeId = "") {
  if (!email && !employeeId) return [];
  const common = [["description", "like", `%${ASSIGNMENT_MARK}%`], ["status", "!=", "Cancelled"], ["exp_start_date", "<=", to], ["exp_end_date", ">=", from]];
  const [open, done, byId] = await Promise.all([
    email ? listTry("Task", { filters: [["_assign", "like", `%"${email}"%`], ...common], fields: FIELDS, orderBy: "exp_start_date asc" }, BASIC) : [],
    // completed tasks no longer carry _assign; find them by the assignee line in the description
    email ? listTry("Task", { filters: [["description", "like", `%Assignee: ${email}%`], ["status", "=", "Completed"], ...common], fields: FIELDS, orderBy: "exp_start_date asc" }, BASIC).catch(() => []) : [],
    // assigned while they had no login: recorded against their employee ID
    employeeId ? listTry("Task", { filters: [["description", "like", `%Assignee: ${employeeId}%`], ...common], fields: FIELDS, orderBy: "exp_start_date asc" }, BASIC).catch(() => []) : [],
  ]);
  const seen = new Set();
  return [...open, ...done, ...byId].filter((t) => (seen.has(t.name) ? false : seen.add(t.name)));
}

/**
 * The highest total allocation % someone would have on any day of [start, end] with `pct` added, across their other
 * active allocations (the server checks the same). Returns { worst, at, others }.
 */
export function capacityCheck(active, key, start, end, pct, skip = "") {
  const others = active.filter((a) => a.name !== skip && a.assignees.includes(key) && a.start <= end && (a.end || a.eta) >= start);
  const points = [start, ...others.map((a) => a.start).filter((d) => d > start)];
  let worst = 0;
  let at = start;
  for (const p of points) {
    const total = Number(pct) + others.filter((a) => a.start <= p && (a.end || a.eta) >= p).reduce((n, a) => n + (Number(a.allocationPct) || 0), 0);
    if (total > worst) { worst = total; at = p; }
  }
  return { worst, at, others };
}

const expected = (hoursPerDay, start, end) => Math.round(Number(hoursPerDay) * workingDays(start, end) * 100) / 100;

export async function createAssignment({ project, projectLabel, email, role, start, eta, hoursPerDay, allocationPct, notes, override }) {
  const task = await frappe.createDoc("Task", {
    subject: `${role} - ${projectLabel || project}`,
    project,
    status: "Open",
    priority: "Medium",
    exp_start_date: start,
    exp_end_date: eta,
    expected_time: expected(hoursPerDay, start, eta),
    description: composeAssignment({ role, hoursPerDay, allocationPct, notes, email, override }),
  });
  if (!isLoginKey(email)) return task;
  try {
    await frappe.callMethod("frappe.desk.form.assign_to.add", {
      doctype: "Task",
      name: task.name,
      assign_to: [email],
      description: `Assigned as ${role} on ${projectLabel || project} until ${eta}`,
      notify: 0,
    });
  } catch (e) {
    await frappe.deleteDoc("Task", task.name).catch(() => {}); // don't leave an unassigned task behind
    throw e;
  }
  return task;
}

export function updateAssignment(name, { projectLabel, role, start, eta, hoursPerDay, allocationPct, notes, status, email, override }) {
  return frappe.updateDoc("Task", name, {
    subject: `${role} - ${projectLabel}`,
    exp_start_date: start,
    exp_end_date: eta,
    expected_time: expected(hoursPerDay, start, eta),
    description: composeAssignment({ role, hoursPerDay, allocationPct, notes, email, override }),
    ...(status ? { status } : {}),
  });
}

/** Complete / cancel. Pass the parsed assignment so its assignee is written down before ERPNext clears _assign. */
export function setAssignmentStatus(name, status, a) {
  const keep = a && a.assignees?.[0] ? { description: composeAssignment({ role: a.role, hoursPerDay: a.hoursPerDay, allocationPct: a.allocationPct, notes: a.notes, email: a.assignees[0], override: a.override }) } : {};
  return frappe.updateDoc("Task", name, { ...keep, status });
}