// Employees' career track, grade and title against the career progression chart (gradeChart.js), and the HR actions
// on them: set or correct the track / grade / title, and promote (an Employee Promotion, which updates the record when
// it is submitted on or after its date).
import { frappe } from "./api/frappeClient";
import { isoDate, listTry } from "./employeePortal";
import { gradeStepsUp, guessTrack, MAX_GRADE_JUMP, nextGrade, normGrade, normRole, rowOf, targetOf, titlesFor } from "./gradeChart";
import { isStandardDesignation } from "./designations";

const FIELDS = ["name", "employee_name", "department", "designation", "grade", "custom_career_track", "company", "date_of_joining", "status"];
const BASIC = ["name", "employee_name", "department", "designation", "grade", "company", "date_of_joining", "status"];

/** Active employees (not contractors) with where they stand on the chart. */
export async function loadCareer() {
  const [emps, promos] = await Promise.all([
    listTry("Employee", { filters: [["status", "=", "Active"]], fields: [...FIELDS, "custom_is_contractor"], orderBy: "employee_name asc" }, BASIC),
    frappe.getList("Employee Promotion", { filters: [["docstatus", "=", 1]], fields: ["employee", "promotion_date"], orderBy: "promotion_date desc", limit: 0 }).catch(() => []),
  ]);
  const lastPromo = {};
  promos.forEach((p) => { if (!lastPromo[p.employee]) lastPromo[p.employee] = p.promotion_date; });
  return emps.filter((e) => !Number(e.custom_is_contractor)).map((e) => standing(e, lastPromo[e.name]));
}

/**
 * Where an employee stands: their track (recorded, or guessed from their title), grade, the chart's title for that
 * track and grade, whether their title matches it, the next grade and the next title milestone.
 */
export function standing(e, lastPromotion = null) {
  const grade = normGrade(e.grade) || (e.grade ? String(e.grade) : "");
  const track = e.custom_career_track || "";
  const suggestedTrack = track ? "" : guessTrack(e.designation, grade);
  const useTrack = track || suggestedTrack;
  const chartTitles = useTrack && normGrade(grade) ? titlesFor(useTrack, grade) : [];
  const matches = !chartTitles.length || chartTitles.some((t) => normRole(t) === normRole(e.designation));
  const row = rowOf(grade);
  // In the grade since the last promotion (or joining). Due once that reaches the grade's minimum role maturity.
  const since = lastPromotion || e.date_of_joining || "";
  const minYears = row ? parseInt(row.maturity, 10) : NaN;
  const inGrade = since ? Math.max(0, (Date.parse(isoDate()) - Date.parse(String(since).slice(0, 10))) / (365.25 * 86400000)) : null;
  const next = normGrade(grade) ? nextGrade(grade) : "";
  const due = Boolean(next && since && Number.isFinite(minYears) && inGrade >= minYears);
  const dueFrom = since && Number.isFinite(minYears) ? addYears(String(since).slice(0, 10), minYears) : "";
  return {
    ...e,
    grade,
    track,
    suggestedTrack,
    chartTitles,
    matches,
    onLadder: Boolean(normGrade(grade)),
    next,
    target: useTrack && normGrade(grade) ? targetOf(useTrack, grade) : null,
    band: row ? { exp: row.exp, maturity: row.maturity } : null,
    lastPromotion,
    inGrade,
    minYears: Number.isFinite(minYears) ? minYears : null,
    due,
    dueFrom: next ? dueFrom : "",
  };
}

const addYears = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); const dt = new Date(y + n, m - 1, d); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`; };

/** An employee's standing with their latest submitted promotion looked up (for one person, e.g. their details). */
export async function standingOf(emp) {
  const p = await frappe.getList("Employee Promotion", { filters: [["employee", "=", emp.name], ["docstatus", "=", 1]], fields: ["promotion_date"], orderBy: "promotion_date desc", limit: 1 }).catch(() => []);
  return standing(emp, p[0]?.promotion_date || null);
}

/** Make sure a grade exists as an Employee Grade (added the first time it is used). */
export async function ensureGrade(grade) {
  const g = normGrade(grade);
  if (!g) throw new Error(`"${grade}" isn't a grade on the ladder.`);
  const found = await frappe.getList("Employee Grade", { filters: [["name", "=", g]], fields: ["name"], limit: 1 }).catch(() => []);
  if (!found.length) await frappe.createDoc("Employee Grade", { __newname: g, name: g });
  return g;
}

/** New names are saved in Title Case ("oracle consultant" -> "Oracle Consultant"); capitals already typed stay. */
const titleCase = (s) => s.replace(/(^|[\s/(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

/** The title as an existing Designation (ignoring case and punctuation), or added as a new one. */
export async function ensureDesignation(title) {
  const t = String(title || "").trim().replace(/\s+/g, " ");
  if (!t) throw new Error("Choose or type the title.");
  const all = await frappe.getList("Designation", { fields: ["name"], limit: 0 }).catch(() => []);
  const found = all.find((d) => normRole(d.name) === normRole(t));
  if (found) return found.name;
  const name = titleCase(t);
  await frappe.createDoc("Designation", { designation_name: name });
  return name;
}

/**
 * Designations that aren't ETHX's own (ERPNext's built-in defaults, old spellings) and that no employee or job opening
 * uses - safe to delete. Anything still linked elsewhere is refused by ERPNext on delete.
 */
export async function unusedExtraDesignations() {
  const [all, emps, openings] = await Promise.all([
    frappe.getList("Designation", { fields: ["name"], limit: 0 }),
    frappe.getList("Employee", { fields: ["designation"], limit: 0 }).catch(() => []),
    frappe.getList("Job Opening", { fields: ["designation"], limit: 0 }).catch(() => []),
  ]);
  const used = new Set([...emps, ...openings].map((r) => r.designation).filter(Boolean));
  return all.map((d) => d.name).filter((n) => !used.has(n) && !isStandardDesignation(n)).sort();
}

/** Delete designations; returns { deleted, failed: [{ name, why }] }. */
export async function deleteDesignations(names) {
  const deleted = [];
  const failed = [];
  for (const name of names) {
    try { await frappe.deleteDoc("Designation", name); deleted.push(name); } catch (e) { failed.push({ name, why: e?.response?.data?.exc_type === "LinkExistsError" ? "still used by another record" : "refused" }); }
  }
  return { deleted, failed };
}

/**
 * The typed department as an existing one (its full name like "HR - ESPL", or just "HR" within the company), or a new
 * department of the company under All Departments. Returns the department's record name.
 */
export async function ensureDepartment(typed, company) {
  const t = String(typed || "").trim().replace(/\s+/g, " ");
  if (!t) throw new Error("Type the department.");
  const all = await frappe.getList("Department", { fields: ["name", "department_name", "company", "is_group", "parent_department"], limit: 0 }).catch(() => []);
  const k = t.toLowerCase();
  const exact = all.find((d) => d.name.toLowerCase() === k);
  if (exact) return exact.name;
  const same = all.filter((d) => String(d.department_name || "").toLowerCase() === k);
  const mine = same.find((d) => d.company === company) || same.find((d) => !d.company);
  if (mine) return mine.name;
  const root = all.find((d) => Number(d.is_group) && !d.parent_department)?.name || "All Departments";
  try {
    const made = await frappe.createDoc("Department", { department_name: titleCase(t), company: company || undefined, parent_department: root });
    return made.name;
  } catch (e) {
    throw new Error(`Couldn't add the new department "${t}": ${e?.response?.data?._server_messages ? "permission denied or a clash with an existing one" : "refused"}.`);
  }
}

/** HR sets or corrects an employee's track, grade and title (no promotion recorded). */
export async function setCareer(emp, { track, grade, title }) {
  const patch = { custom_career_track: track || null };
  if (grade) patch.grade = await ensureGrade(grade);
  if (title) patch.designation = await ensureDesignation(title);
  return frappe.updateDoc("Employee", emp.name, patch);
}

/**
 * Promote an employee: an Employee Promotion for the grade and title change (and revised CTC, if given). Submitted
 * straight away when its date has come (which updates the employee record); otherwise saved as a draft to submit on
 * the day from Lifecycle › Promotions. Returns { name, submitted }.
 */
export async function promote(emp, { grade, title, date, ctc, track }) {
  const full = await frappe.getDoc("Employee", emp.name);
  // Checked before any grade is created: a promotion moves up, and at most MAX_GRADE_JUMP grades at a time.
  const steps = gradeStepsUp(full.grade, grade);
  if (steps !== null && steps < 0) throw new Error(`${grade} is below ${full.grade}. A promotion moves up; correct the grade on the record instead.`);
  if (steps !== null && steps > MAX_GRADE_JUMP) throw new Error(`${full.grade} to ${grade} is ${steps} grades up. A promotion moves up at most ${MAX_GRADE_JUMP} grades at a time - promote in steps.`);
  const g = await ensureGrade(grade);
  const t = title ? await ensureDesignation(title) : emp.designation;
  const details = [];
  if (g !== full.grade) details.push({ property: "Grade", fieldname: "grade", current: full.grade || "", new: g });
  if (t && t !== full.designation) details.push({ property: "Designation", fieldname: "designation", current: full.designation || "", new: t });
  if (!details.length && !ctc) throw new Error("The new grade and title are the same as now - nothing to promote.");
  const doc = { employee: emp.name, promotion_date: date, company: full.company, promotion_details: details, revised_ctc: ctc ? Number(ctc) : 0, ...(ctc ? { current_ctc: full.ctc || 0, salary_currency: full.salary_currency || undefined } : {}) };
  const saved = await frappe.createDoc("Employee Promotion", doc);
  let submitted = false;
  if (date <= isoDate()) {
    await frappe.submitDoc(await frappe.getDoc("Employee Promotion", saved.name));
    submitted = true;
  }
  if (track && track !== full.custom_career_track) await frappe.updateDoc("Employee", emp.name, { custom_career_track: track }).catch(() => {});
  return { name: saved.name, submitted };
}

/**
 * The title HR most likely wants at a grade: the one they already have when it's the chart's title there (a step like
 * B1.1 keeps the B1 title), else the chart's first title, else their current title.
 */
export function defaultTitle(track, grade, current) {
  const titles = titlesFor(track, grade);
  if (!titles.length) return current || "";
  return titles.find((t) => normRole(t) === normRole(current)) ? current : titles[0];
}
