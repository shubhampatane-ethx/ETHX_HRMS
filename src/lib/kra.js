// ETHX KRA reviews on the client: the rating scale, the same scoring the server uses (for a live preview), and the
// calls HR, managers and employees make. Records and server rules: kraSetup.js.
import { frappe } from "./api/frappeClient";
import { listTry } from "./employeePortal";
import { bandOf } from "./gradeChart";
import { KRA_AREAS, KRA_REVIEW, KRA_STAGES, KRA_TEMPLATE } from "./kraSetup";

export { KRA_AREAS, KRA_REVIEW, KRA_STAGES, KRA_TEMPLATE };

/** The rating scale on the review sheet. */
export const RATING_SCALE = [
  { rating: 5, achieved: ">110%", label: "Exceeded All Expectations", short: "EA", tone: "#2563eb" },
  { rating: 4, achieved: "100–110%", label: "Exceeded Some Expectations", short: "ES", tone: "#0891b2" },
  { rating: 3, achieved: "100%", label: "Met All Expectations", short: "MA", tone: "var(--color-green)" },
  { rating: 2, achieved: "70–99%", label: "Met Some Expectations", short: "MS", tone: "var(--color-amber)" },
  { rating: 1, achieved: "<70%", label: "Below Expectations", short: "BE", tone: "var(--color-red-hover)" },
];
export const scaleOf = (rating) => RATING_SCALE.find((s) => s.rating === Math.max(1, Math.min(5, Math.round(Number(rating) || 0)))) || null;

/** % achieved -> rating, as on the sheet. */
export function ratingFor(pct) {
  if (pct > 110) return 5;
  if (pct > 100) return 4;
  if (pct >= 100) return 3;
  if (pct >= 70) return 2;
  return 1;
}

/** The same scoring as the server's "ETHX - KRA scoring" rule, for the live preview while a manager reviews. */
export function score(items) {
  let total = 0;
  let weights = 0;
  const rows = items.map((r) => {
    if (Number(r.not_applicable) || !Number(r.weight)) return { ...r, pct_achieved: 0, rating: 0, weighted: 0 };
    const target = Number(r.target) || 0;
    const pct = target > 0 ? ((Number(r.manager_achieved) || 0) / target) * 100 : 0;
    const rating = ratingFor(pct);
    total += (Number(r.weight) / 100) * rating;
    weights += Number(r.weight);
    return { ...r, pct_achieved: Math.round(pct * 10) / 10, rating, weighted: Math.round((Number(r.weight) / 100) * rating * 100) / 100 };
  });
  const final = weights > 0 ? Math.round(((total * 100) / weights) * 100) / 100 : 0;
  return { rows, final, scale: final ? scaleOf(final) : null };
}

/** KRA rows grouped by KPI area, in the sheet's order, with each area's total weightage. */
export function byArea(items) {
  const order = [...KRA_AREAS, ...new Set(items.map((r) => r.area).filter((a) => !KRA_AREAS.includes(a)))];
  return order
    .map((area) => {
      const rows = items.filter((r) => (r.area || "") === area);
      return { area, rows, weight: rows.reduce((n, r) => n + (Number(r.not_applicable) ? 0 : Number(r.weight) || 0), 0) };
    })
    .filter((g) => g.rows.length);
}

/* ---- templates (HR) ---- */
export async function listTemplates() {
  const list = await frappe.getList(KRA_TEMPLATE, { fields: ["name", "template_name", "grades", "disabled", "notes"], limit: 0, orderBy: "template_name asc" });
  return Promise.all(list.map(async (t) => ({ ...t, items: (await frappe.getDoc(KRA_TEMPLATE, t.name)).items || [] })));
}
/** The template for an employee's grade ("B1.2" matches a template listing B1 or B1.2). */
export function templateForGrade(templates, grade) {
  const g = String(grade || "").trim().toUpperCase();
  if (!g) return null;
  const has = (t) => String(t.grades || "").toUpperCase().split(/[,\s]+/).filter(Boolean);
  return templates.find((t) => !Number(t.disabled) && has(t).includes(g)) || templates.find((t) => !Number(t.disabled) && has(t).includes(bandOf(g))) || null;
}
const ITEM_KEYS = ["area", "kra", "weight", "not_applicable", "description", "benchmark", "target"];
const cleanItems = (items) => items.map((r) => Object.fromEntries(ITEM_KEYS.map((k) => [k, r[k] ?? (k === "not_applicable" ? 0 : "")])));
export function saveTemplate(existing, t) {
  const doc = { template_name: t.template_name.trim(), grades: t.grades, notes: t.notes || null, disabled: t.disabled ? 1 : 0, items: cleanItems(t.items) };
  return existing ? frappe.updateDoc(KRA_TEMPLATE, existing.name, doc) : frappe.createDoc(KRA_TEMPLATE, doc);
}

/* ---- reviews (HR) ---- */
const REVIEW_FIELDS = ["name", "employee", "employee_name", "designation", "grade", "manager", "manager_user", "cycle_name", "period_start", "period_end", "template", "status", "final_score", "rating_label", "pip_required", "modified"];
export const listReviews = (cycle) => listTry(KRA_REVIEW, { filters: cycle ? [["cycle_name", "=", cycle]] : [], fields: REVIEW_FIELDS, orderBy: "employee_name asc" }, ["name", "employee", "employee_name", "cycle_name", "status", "final_score"]);
export const getReview = (name) => frappe.getDoc(KRA_REVIEW, name);

/** One review per employee for a cycle, from the template of their grade (or the one HR picks). Skips existing ones. */
export async function createReviews({ cycle, start, end, employees, templates, fallback }) {
  const have = new Set((await frappe.getList(KRA_REVIEW, { filters: [["cycle_name", "=", cycle]], fields: ["employee"], limit: 0 }).catch(() => [])).map((r) => r.employee));
  const managers = {};
  const out = { created: 0, skipped: [], failed: [] };
  for (const e of employees) {
    if (have.has(e.name)) { out.skipped.push(`${e.employee_name} (already has one)`); continue; }
    const t = templateForGrade(templates, e.grade) || templates.find((x) => x.name === fallback);
    if (!t) { out.skipped.push(`${e.employee_name} (no template for grade ${e.grade || "not set"})`); continue; }
    if (e.reports_to && !(e.reports_to in managers)) managers[e.reports_to] = (await frappe.getList("Employee", { filters: [["name", "=", e.reports_to]], fields: ["user_id"], limit: 1 }).catch(() => []))[0]?.user_id || "";
    try {
      await frappe.createDoc(KRA_REVIEW, {
        employee: e.name, grade: e.grade || "", manager: e.reports_to || null, manager_user: e.reports_to ? managers[e.reports_to] || null : null,
        cycle_name: cycle, period_start: start, period_end: end, template: t.name, status: "Draft", items: cleanItems(t.items),
      });
      out.created += 1;
    } catch (x) {
      out.failed.push(`${e.employee_name}: ${x?.response?.data?.exception?.split(": ").slice(1).join(": ") || "refused"}`);
    }
  }
  return out;
}

/** HR edits a review directly (any field, any stage); the server rescores it. */
export const hrSaveReview = (review, patch) => frappe.updateDoc(KRA_REVIEW, review.name, patch);

/* ---- employees and managers ---- */
export const myReviews = () => frappe.callMethod("ethx_kra_mine", {});
/** Save the parts this person may change now; `action`: "save" | "submit" | "return". */
export const saveMyReview = (review, data, action = "save") => frappe.callMethod("ethx_kra_save", { review: review.name, action, data: JSON.stringify(data) });

/** Who acts next on a review, in words. */
export function nextStep(r) {
  return {
    Draft: "Manager sets the targets",
    "Self Appraisal": "Employee fills the self appraisal",
    "Manager Review": "Manager reviews and rates",
    Completed: "Employee acknowledges",
    Acknowledged: "Closed",
  }[r.status] || "";
}
