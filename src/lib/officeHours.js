// Office hours per company (set by the super admin on Admin › Modules & People): when the working day starts and ends,
// how many minutes late a punch-in may be before it counts as late (and the reminder fires), and how many hours worked
// make a full day. Kept as fields on the ERPNext Company.
//
// A person's hours for a day: their shift (an active Shift Assignment, else their default shift) when they have one,
// else their company's office hours, else the standard 09:30 - 18:30. The late allowance and full-day hours always
// come from the company. The same rule runs on the server (workdayPy) and in the app (useMyHours, companyHours).
import { useEffect, useState } from "react";
import { frappe } from "./api/frappeClient";
import { SUPER_ADMIN } from "./modules";

export const OFFICE_DEFAULTS = { start: "09:30", end: "18:30", fullDay: 8, grace: 15 };
export const OFFICE_FIELDNAMES = ["custom_office_start", "custom_office_end", "custom_full_day_hours", "custom_grace_minutes"];

/** "9:30:00" / "09:30" → 570 */
export const toMinutes = (t) => { const [h, m] = String(t || "").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
/** 570 → "09:30" */
export const toClock = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
/** "9:30:00" → "09:30" */
export const hhmm = (t) => (t ? toClock(toMinutes(t)) : "");

/** A company's office hours from its record; standard hours when it has none set. */
export function hoursOf(company) {
  if (!company?.custom_office_start) return { ...OFFICE_DEFAULTS, custom: false };
  return {
    start: hhmm(company.custom_office_start),
    end: hhmm(company.custom_office_end) || OFFICE_DEFAULTS.end,
    fullDay: Number(company.custom_full_day_hours) > 0 ? Number(company.custom_full_day_hours) : OFFICE_DEFAULTS.fullDay,
    grace: Number(company.custom_grace_minutes) >= 0 ? Number(company.custom_grace_minutes) : OFFICE_DEFAULTS.grace,
    custom: true,
  };
}

/** Office hours of every company the user can see: { [company]: hours }. Empty before setup (standard hours apply). */
export async function companyHours() {
  try {
    const rows = await frappe.getList("Company", { fields: ["name", ...OFFICE_FIELDNAMES], limit: 0 });
    return Object.fromEntries(rows.map((c) => [c.name, hoursOf(c)]));
  } catch {
    return {};
  }
}

/** Full-day hours for a company, from companyHours(). */
export const fullDayOf = (map, company) => map?.[company]?.fullDay ?? OFFICE_DEFAULTS.fullDay;

let mine = null;
/**
 * The signed-in person's hours today: { start, end, fullDay, grace, source: "shift" | "company" | "standard" }.
 * From ethx_my_shift; an older server (before the Administrator's next sign-in) only sends shift times.
 */
export function loadMyHours() {
  mine ||= frappe.callMethod("ethx_my_shift").catch(() => null).then((r) => ({
    start: hhmm(r?.start) || OFFICE_DEFAULTS.start,
    end: hhmm(r?.end) || OFFICE_DEFAULTS.end,
    fullDay: Number(r?.full_day_hours) > 0 ? Number(r.full_day_hours) : OFFICE_DEFAULTS.fullDay,
    grace: r?.grace != null ? Number(r.grace) : OFFICE_DEFAULTS.grace,
    source: r?.source || (r?.shift ? "shift" : "standard"),
    shift: r?.shift || null,
  }));
  return mine;
}
export const clearMyHours = () => { mine = null; };

export function useMyHours() {
  const [hours, setHours] = useState(null);
  useEffect(() => {
    let live = true;
    loadMyHours().then((h) => live && setHours(h));
    return () => { live = false; };
  }, []);
  return hours;
}

/** Save a company's office hours (super admin); null clears them back to the standard hours. */
export function saveOfficeHours(company, h) {
  return frappe.updateDoc("Company", company, h
    ? { custom_office_start: `${h.start}:00`, custom_office_end: `${h.end}:00`, custom_full_day_hours: Number(h.fullDay), custom_grace_minutes: Number(h.grace) }
    : { custom_office_start: null, custom_office_end: null, custom_full_day_hours: 0, custom_grace_minutes: 0 });
}

/** Problems with hours being set, or "" when they're fine. */
export function checkHours(h) {
  const s = toMinutes(h.start);
  const e = toMinutes(h.end);
  if (!h.start || !h.end) return "Set both the start and end of the working day.";
  if (e <= s) return "The working day must end after it starts, on the same day.";
  const full = Number(h.fullDay);
  if (!(full > 0)) return "Set the hours that make a full day.";
  if (full * 60 > e - s) return `A full day can't be longer than the office hours (${((e - s) / 60).toFixed(1).replace(/\.0$/, "")} hours).`;
  const grace = Number(h.grace);
  if (!(grace >= 0) || grace > 180 || !Number.isInteger(grace)) return "The late allowance must be a whole number of minutes, up to 180.";
  return "";
}

/* ---------------------------------- setup ---------------------------------- */

export const OFFICE_FIELDS = [
  { dt: "Company", fieldname: "custom_office_hours_section", label: "Office Hours (HRMS 360)", fieldtype: "Section Break", insert_after: "default_holiday_list", collapsible: 1 },
  { dt: "Company", fieldname: "custom_office_start", label: "Office Starts At", fieldtype: "Time", insert_after: "custom_office_hours_section", description: "Set by the super admin in HRMS 360. Blank = 09:30 - 18:30." },
  { dt: "Company", fieldname: "custom_office_end", label: "Office Ends At", fieldtype: "Time", insert_after: "custom_office_start" },
  { dt: "Company", fieldname: "custom_office_col", fieldtype: "Column Break", insert_after: "custom_office_end" },
  { dt: "Company", fieldname: "custom_full_day_hours", label: "Hours for a Full Day", fieldtype: "Float", insert_after: "custom_office_col" },
  { dt: "Company", fieldname: "custom_grace_minutes", label: "Late After (Minutes)", fieldtype: "Int", insert_after: "custom_full_day_hours" },
];

const OFFICE_GUARD = `
if frappe.session.user != "${SUPER_ADMIN}" and not doc.is_new() and doc.meta.has_field("custom_office_start"):
    old = doc.get_doc_before_save()
    if old:
        changed = False
        for f in ("custom_office_start", "custom_office_end"):
            a = doc.get(f)
            b = old.get(f)
            if (str(frappe.utils.get_time(a))[:5] if a else "") != (str(frappe.utils.get_time(b))[:5] if b else ""):
                changed = True
        if frappe.utils.flt(doc.get("custom_full_day_hours")) != frappe.utils.flt(old.get("custom_full_day_hours")):
            changed = True
        if frappe.utils.cint(doc.get("custom_grace_minutes")) != frappe.utils.cint(old.get("custom_grace_minutes")):
            changed = True
        if changed:
            frappe.throw("Only the super admin can change a company's office hours.")
`;

export const OFFICE_SCRIPTS = [
  { name: "ETHX - Office hours by super admin", script_type: "DocType Event", reference_doctype: "Company", doctype_event: "Before Save", script: OFFICE_GUARD, what: "Only the super admin changes a company's office hours" },
];

/* ------------------------------ server snippets ------------------------------ */

const indentPy = (code, indent) => code.trim().split("\n").map((l) => indent + l).join("\n");

/**
 * Python that sets <v>_co = {"start": minutes, "end": minutes, "full": hours, "grace": minutes, "source": ...}: the
 * company's office hours, else 09:30 - 18:30. <cache> (a dict made earlier in the script) keeps each company's hours,
 * for scripts that loop over many people.
 */
export function companyHoursPy({ company, v = "wd", cache = null, indent = "" }) {
  const read = `
${v}_row = frappe.db.get_value("Company", ${company}, ["custom_office_start", "custom_office_end", "custom_full_day_hours", "custom_grace_minutes"], as_dict=True) if ${company} and frappe.get_meta("Company").has_field("custom_office_start") else None
${v}_co = {"start": ${toMinutes(OFFICE_DEFAULTS.start)}, "end": ${toMinutes(OFFICE_DEFAULTS.end)}, "full": ${OFFICE_DEFAULTS.fullDay}.0, "grace": ${OFFICE_DEFAULTS.grace}, "source": "standard"}
if ${v}_row and ${v}_row.custom_office_start:
    ${v}_t = str(${v}_row.custom_office_start).split(":")
    ${v}_co["start"] = int(${v}_t[0]) * 60 + int(${v}_t[1])
    if ${v}_row.custom_office_end:
        ${v}_t = str(${v}_row.custom_office_end).split(":")
        ${v}_co["end"] = int(${v}_t[0]) * 60 + int(${v}_t[1])
    if frappe.utils.flt(${v}_row.custom_full_day_hours) > 0:
        ${v}_co["full"] = frappe.utils.flt(${v}_row.custom_full_day_hours)
    ${v}_co["grace"] = max(0, frappe.utils.cint(${v}_row.custom_grace_minutes))
    ${v}_co["source"] = "company"`;
  const code = cache
    ? `
if ${company} in ${cache}:
    ${v}_co = ${cache}[${company}]
else:
${indentPy(read, "    ")}
    ${cache}[${company}] = ${v}_co`
    : read;
  return indentPy(code, indent);
}

/**
 * Python that sets <v> = {"start": minutes, "end": minutes, "full": hours, "grace": minutes, "source": ...} for one
 * person on one day: their shift if they have one, else their company's office hours, else 09:30 - 18:30.
 */
export function workdayPy({ company, employee, defaultShift, day, v = "wd", cache = null, indent = "" }) {
  const code = `
${companyHoursPy({ company, v, cache })}
${v} = dict(${v}_co)
${v}_shift = ${defaultShift}
for ${v}_a in frappe.get_all("Shift Assignment", filters={"employee": ${employee}, "docstatus": 1, "status": "Active", "start_date": ["<=", ${day}]}, fields=["shift_type", "end_date"], order_by="start_date desc"):
    if not ${v}_a.end_date or str(${v}_a.end_date) >= str(${day}):
        ${v}_shift = ${v}_a.shift_type
        break
${v}_times = frappe.db.get_value("Shift Type", ${v}_shift, ["start_time", "end_time"], as_dict=True) if ${v}_shift else None
if ${v}_times and ${v}_times.start_time and ${v}_times.end_time:
    ${v}_t = str(${v}_times.start_time).split(":")
    ${v}["start"] = int(${v}_t[0]) * 60 + int(${v}_t[1])
    ${v}_t = str(${v}_times.end_time).split(":")
    ${v}["end"] = int(${v}_t[0]) * 60 + int(${v}_t[1])
    ${v}["source"] = "shift"
    ${v}["shift"] = ${v}_shift`;
  return indentPy(code, indent);
}
