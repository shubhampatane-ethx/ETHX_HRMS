// Employee retention: keeping valuable employees engaged, satisfied and committed for the long term.
// Works out the retention numbers for the last 12 months, who may be at risk of leaving (and why), why people left,
// and the retention actions HR has taken. Actions are kept as notes on the employee record ("[ETHX Retention] …"),
// so they stay in the employee's history without a separate record type.
import { frappe } from "./api/frappeClient";
import { isoDate, listTry } from "./employeePortal";
import { listAssignments, parseAssignment, assignedTo } from "./assignments";

export const ACTION_MARK = "[ETHX Retention]";
export const ACTION_TYPES = ["Recognition", "Salary Revision", "Promotion / Career Discussion", "Training Plan", "Stay Interview", "Other"];

const parse = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
const daysAgo = (n) => { const d = parse(isoDate()); d.setDate(d.getDate() - n); return fmt(d); };
const yearsBetween = (a, b = isoDate()) => (a ? Math.max(0, (parse(b) - parse(a)) / (365.25 * 86400000)) : 0);
const stripTags = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const EMP_FIELDS = ["name", "employee_name", "designation", "department", "company", "status", "date_of_joining", "relieving_date", "reason_for_leaving", "resignation_letter_date", "user_id", "image", "custom_is_contractor", "custom_probation_status"];
const EMP_BASIC = ["name", "employee_name", "designation", "department", "company", "status", "date_of_joining", "relieving_date", "user_id"];

export async function loadRetention() {
  const since = daysAgo(365);
  const [employees, promotions, reviews, assignments, actions, training] = await Promise.all([
    listTry("Employee", { fields: EMP_FIELDS, orderBy: "employee_name asc" }, EMP_BASIC),
    frappe.getList("Employee Promotion", { filters: [["docstatus", "=", 1]], fields: ["employee", "promotion_date"], limit: 0 }).catch(() => []),
    frappe.getList("ETHX KRA Review", { filters: [["status", "in", ["Completed", "Acknowledged"]]], fields: ["employee", "final_score", "cycle_name", "modified"], orderBy: "modified desc", limit: 0 }).catch(() => []),
    listAssignments().then((r) => r.map(parseAssignment)).catch(() => []),
    frappe.getList("Comment", { filters: [["reference_doctype", "=", "Employee"], ["content", "like", `%${ACTION_MARK}%`]], fields: ["name", "reference_name", "content", "owner", "creation"], orderBy: "creation desc", limit: 500 }).catch(() => []),
    loadTraining(since),
  ]);
  return { employees, promotions, reviews, assignments, actions: actions.map(parseAction), training, since };
}

/** Who attended training since a date: { employee: lastDate } (null when training records can't be read). */
async function loadTraining(since) {
  try {
    const events = await frappe.getList("Training Event", { filters: [["start_time", ">=", `${since} 00:00:00`]], fields: ["name", "start_time"], limit: 0 });
    if (!events.length) return {};
    const rows = await frappe.getList("Training Event Employee", { parent: "Training Event", filters: [["parent", "in", events.map((e) => e.name)]], fields: ["parent", "employee"], limit: 0 });
    const when = Object.fromEntries(events.map((e) => [e.name, String(e.start_time).slice(0, 10)]));
    const out = {};
    rows.forEach((r) => { const d = when[r.parent]; if (!out[r.employee] || d > out[r.employee]) out[r.employee] = d; });
    return out;
  } catch {
    return null;
  }
}

function parseAction(c) {
  const text = stripTags(c.content).replace(ACTION_MARK, "").trim();
  const i = text.indexOf(":");
  const type = i > 0 ? text.slice(0, i).trim() : "Other";
  return { name: c.name, employee: c.reference_name, type: ACTION_TYPES.includes(type) ? type : "Other", note: i > 0 ? text.slice(i + 1).trim() : text, by: c.owner, date: String(c.creation).slice(0, 10) };
}

/** Record a retention action on the employee's history. */
export function logAction(employee, type, note, date) {
  return frappe.createDoc("Comment", { comment_type: "Comment", reference_doctype: "Employee", reference_name: employee, content: `${ACTION_MARK} ${type}: ${note || "-"}${date && date !== isoDate() ? ` (on ${date})` : ""}` });
}

/** The retention numbers for the last 12 months. */
export function summarise(d) {
  const today = isoDate();
  const start = d.since;
  const staff = d.employees.filter((e) => !Number(e.custom_is_contractor));
  const active = staff.filter((e) => e.status === "Active");
  const atStart = staff.filter((e) => e.date_of_joining && e.date_of_joining <= start && (!e.relieving_date || e.relieving_date >= start) && (e.status !== "Left" || e.relieving_date));
  const stayed = atStart.filter((e) => e.status === "Active" || (e.relieving_date && e.relieving_date > today));
  const leavers = staff.filter((e) => e.status === "Left" && e.relieving_date && e.relieving_date >= start && e.relieving_date <= today);
  const joiners = staff.filter((e) => e.date_of_joining && e.date_of_joining >= start && e.date_of_joining <= today);
  const joinersStayed = joiners.filter((e) => e.status === "Active");
  const avgHead = (atStart.length + active.length) / 2;
  const tenure = active.length ? active.reduce((n, e) => n + yearsBetween(e.date_of_joining), 0) / active.length : 0;
  // Leavers per month, oldest first.
  const months = [];
  for (let i = 11; i >= 0; i -= 1) {
    const dt = parse(today);
    dt.setDate(1);
    dt.setMonth(dt.getMonth() - i);
    const key = fmt(dt).slice(0, 7);
    months.push({ key, label: dt.toLocaleString("en", { month: "short" }), n: leavers.filter((e) => e.relieving_date.slice(0, 7) === key).length });
  }
  const count = (rows, key) => Object.entries(rows.reduce((m, e) => { const k = (key(e) || "Not recorded").trim() || "Not recorded"; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  return {
    active: active.length,
    retentionRate: atStart.length ? (stayed.length / atStart.length) * 100 : null,
    attritionRate: avgHead ? (leavers.length / avgHead) * 100 : null,
    newHireRetention: joiners.length ? (joinersStayed.length / joiners.length) * 100 : null,
    joiners: joiners.length,
    tenure,
    leavers,
    months,
    byDept: count(leavers, (e) => e.department),
    byReason: count(leavers, (e) => e.reason_for_leaving),
  };
}

/**
 * Who may be at risk of leaving, and why. Each signal adds to a score; a retention action in the last 90 days lowers it.
 * High at 40+, Medium at 20+.
 */
export function riskOf(d, e) {
  const today = isoDate();
  const signals = [];
  const add = (points, text) => signals.push({ points, text });
  if (e.resignation_letter_date) add(50, `Resigned on ${e.resignation_letter_date.split("-").reverse().join("/")}`);
  const lastPromo = d.promotions.filter((p) => p.employee === e.name).map((p) => p.promotion_date).sort().pop();
  const since = lastPromo || e.date_of_joining;
  const years = yearsBetween(since);
  if (years >= 3) add(30, `No promotion in ${Math.floor(years)} years`);
  else if (years >= 2) add(20, `No promotion in ${Math.floor(years)} years`);
  const review = d.reviews.find((r) => r.employee === e.name && Number(r.final_score));
  if (review && Number(review.final_score) < 2.5) add(25, `Low KRA rating (${Number(review.final_score).toFixed(2)}, ${review.cycle_name})`);
  if (e.custom_probation_status === "Extended") add(15, "Probation extended");
  const working = d.assignments.some((a) => assignedTo(a, e) && !["Completed", "Cancelled"].includes(a.status) && a.start <= today && (a.end || a.eta) >= today);
  if (d.assignments.length && !working && yearsBetween(e.date_of_joining) > 0.25) add(10, "On the bench (no project today)");
  if (d.training && yearsBetween(e.date_of_joining) >= 1 && !d.training[e.name]) add(10, "No training in the last 12 months");
  const recent = d.actions.filter((a) => a.employee === e.name && a.date >= daysAgo(90));
  const score = Math.max(0, signals.reduce((n, s) => n + s.points, 0) - (recent.length ? 10 : 0));
  return { score, level: score >= 40 ? "High" : score >= 20 ? "Medium" : "Low", signals, recent, lastPromo, years };
}
