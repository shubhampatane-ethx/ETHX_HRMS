import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Check, Copy, Edit3, HardHat, KeyRound, Plus, RefreshCw, Search, Trash2, TrendingUp, UserCheck, Users, UserX, X } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { dmy, dmyHm, errMsg, getMyDocuments, isoDate, useAsync } from "../../lib/employeePortal";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../permissions/roles";
import { HrRecordForm } from "../../components/hr/HrRecordForm";
import { Button, Card, DateField, LinkField } from "../../components/ui/primitives";
import { Field, Grid, inputCls, Modal, Notice, Tabs } from "../../components/employee/EmployeeShell";
import { TRACKS } from "../../lib/gradeChart";
import CareerGrades, { CareerModal } from "./CareerGrades";
import { ensureDepartment, ensureDesignation, standingOf } from "../../lib/careerProgress";
import { isStandardDesignation, STANDARD_DESIGNATIONS } from "../../lib/designations";
import { createContractor } from "../../lib/contractors";
import { listAssignments, parseAssignment } from "../../lib/assignments";
import { assetLabel, assetsHeldBy } from "../../lib/assetTracking";
import { alertDialog, confirmDialog, notify } from "../../components/ui/dialogs";
import { ProfileRecords } from "../../components/employee/ProfileRecords";

const ALL_DEPARTMENTS = "All Departments";

/** Departments to suggest: the real ones, plus All Departments (for the company's leadership). */
const suggestDepartments = () => frappe.getList("Department", { fields: ["name", "is_group", "parent_department"], limit: 0 })
  .then((r) => [...new Set([...r.filter((d) => !Number(d.is_group)).map((d) => d.name), ...r.filter((d) => Number(d.is_group) && !d.parent_department).map((d) => d.name)])].sort())
  .catch(() => [ALL_DEPARTMENTS]);
/** Designations to suggest: ETHX's own, plus existing ETHX ones spelled differently. */
const suggestDesignations = () => frappe.getList("Designation", { fields: ["name"], limit: 0 })
  .then((r) => [...new Set([...STANDARD_DESIGNATIONS, ...r.map((d) => d.name).filter(isStandardDesignation)])].sort())
  .catch(() => STANDARD_DESIGNATIONS);

const FIELDS = [
  // ERPNext builds the full name (employee_name) from first / middle / last name; these three plus gender and date
  // of birth are mandatory on Employee.
  { name: "first_name", label: "First Name", required: true },
  { name: "last_name", label: "Last Name" },
  { name: "gender", label: "Gender", type: "link", linkDoctype: "Gender", required: true, linkFilters: [["name", "in", ["Male", "Female"]]] },
  { name: "date_of_birth", label: "Date of Birth", type: "date", required: true },
  { name: "date_of_joining", label: "Date of Joining", type: "date", required: true },
  { name: "status", label: "Status", type: "select", options: ["Active", "Inactive", "Suspended", "Left"] },
  { name: "company", label: "Company", type: "link", linkDoctype: "Company", required: true },
  // The office decides the employee's holiday list (set automatically by the Office Locations rule).
  { name: "branch", label: "Office Location", type: "link", linkDoctype: "Branch" },
  { name: "employee_number", label: "Employee Code", type: "text" },
  // "All Departments" (ERPNext's top department) is for the company's leadership - people with no Reports To.
  // Typed, with suggestions: a department or designation that doesn't exist yet is added when the employee is saved.
  { name: "department", label: "Department", type: "suggest", required: true, placeholder: "e.g. HR - ESPL, or type a new one", suggest: suggestDepartments },
  { name: "designation", label: "Designation", type: "suggest", required: true, placeholder: "e.g. Technical Consultant, or type a new one", suggest: suggestDesignations },
  { name: "employment_type", label: "Employment Type", type: "link", linkDoctype: "Employment Type" },
  { name: "grade", label: "Employee Grade", type: "link", linkDoctype: "Employee Grade" },
  // With the grade, the career track gives the employee's title on the progression chart (Employees › Grades & Roles).
  { name: "custom_career_track", label: "Career Track", type: "select", options: TRACKS },
  // The employee is added to this group's member list (server rule; see peopleSetup.js).
  { name: "custom_employee_group", label: "Employee Group", type: "link", linkDoctype: "Employee Group" },
  { name: "cell_number", label: "Mobile Number", type: "tel" },
  { name: "personal_email", label: "Personal Email", type: "email" },
  { name: "company_email", label: "Company Email", type: "email" },
  { name: "custom_pan_number", label: "PAN Number" },
  { name: "custom_aadhaar_number", label: "Aadhaar Number" },
  { name: "user_id", label: "User Account", type: "link", linkDoctype: "User" },
  { name: "blood_group", label: "Blood Group", type: "select", options: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] },
  { name: "marital_status", label: "Marital Status", type: "select", options: ["Single", "Married", "Divorced", "Widowed"] },
  { name: "current_address", label: "Current Address", type: "textarea" },
  { name: "permanent_address", label: "Permanent Address", type: "textarea" },
  { name: "person_to_be_contacted", label: "Emergency Contact Name" },
  { name: "relation", label: "Emergency Contact Relation" },
  { name: "emergency_phone_number", label: "Emergency Contact Phone", type: "tel" },
  { name: "health_insurance_provider", label: "Health Insurance Provider", type: "link", linkDoctype: "Employee Health Insurance" },
  { name: "health_insurance_no", label: "Health Insurance Number" },
];

/** The Company picker lists only the account's own companies. */
const withCompanies = (fields, list) => (list.length ? fields.map((x) => (x.name === "company" ? { ...x, linkFilters: [["name", "in", list]] } : x)) : fields);

// The New Employee form: the required details only (plus last name, part of the full name).
// The New Employee form also creates their portal login, if HR fills these in (not saved on the employee record).
const LOGIN_FIELDS = [
  { name: "login_email", label: "Login Email (Optional)", type: "email", virtual: true, hint: "Their sign-in for the employee portal. Leave empty to add a login later." },
  { name: "login_password", label: "Temporary Password", type: "password", virtual: true, minLength: 8, hint: "At least 8 characters. They choose their own password the first time they sign in." },
];
const NEW_FIELDS = [...FIELDS.filter((x) => x.required || x.name === "last_name"), ...LOGIN_FIELDS];

/** Companies this login can see (ERPNext applies the account's company restriction to the list). */
const myCompanies = () => frappe.getList("Company", { fields: ["name"], limit: 0, allCompanies: true }).then((r) => r.map((c) => c.name)).catch(() => []);

/** Saturday or Sunday, for an ISO date. */
const isWeekend = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); const wd = new Date(y, m - 1, d).getDay(); return y > 0 && (wd === 0 || wd === 6); };
const WEEKEND_JOINING = "The date of joining can't be a Saturday or Sunday. Choose a working day.";

/* ------------------------------ identity checks (BUG-004) ------------------------------ */

const fail = (message) => { const e = new Error(message); e.userMessage = message; throw e; };
// "shakti" -> "Shakti", "ram krishna" -> "Ram Krishna"; names already in mixed case are left as typed.
const capName = (v) => { const t = String(v || "").trim().replace(/\s+/g, " "); return t && t === t.toLowerCase() ? t.replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : t; };
const NAME_OK = /^[\p{L}][\p{L} .'-]*$/u;

/** Tidies and checks an employee before it's saved; the server rules check the same. */
async function validateEmployee(payload, { recordName, values = {} }) {
  const p = { ...payload };
  if (!recordName) {
    const email = String(values.login_email || "").trim();
    const pwd = String(values.login_password || "");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Enter a valid login email.");
    if (email && pwd.length < 8) fail("The temporary password needs at least 8 characters.");
    if (!email && pwd) fail("Enter the login email the temporary password is for, or clear the password.");
  }
  if (!recordName) p.status = "Active";
  // Only the companies this account may use (the server refuses the rest with a bare permission error).
  if (p.company) {
    const mine = await myCompanies();
    if (mine.length && !mine.includes(p.company)) {
      fail(mine.length === 1
        ? `You can only add employees to ${mine[0]}. "${p.company}" isn't a company your account works with.`
        : `"${p.company}" isn't one of your companies. Choose one of: ${mine.join(", ")}.`);
    }
  }
  if (p.date_of_joining && isWeekend(p.date_of_joining)) {
    // Older records may already have a weekend date: only a new or changed date is refused.
    const before = recordName ? (await frappe.getList("Employee", { filters: [["name", "=", recordName]], fields: ["date_of_joining"], limit: 1 }).catch(() => []))[0]?.date_of_joining : null;
    if (!recordName || before !== p.date_of_joining) fail(WEEKEND_JOINING);
  }
  for (const k of ["first_name", "last_name"]) if (p[k]) p[k] = capName(p[k]);
  if (!p.first_name || p.first_name.length < 2 || !NAME_OK.test(p.first_name)) fail("Enter the first name in letters (at least 2), e.g. Shakti.");
  if (p.last_name && !NAME_OK.test(p.last_name)) fail("The last name can only contain letters, spaces, dots, apostrophes and hyphens.");
  if (p.date_of_birth && p.date_of_birth >= isoDate()) fail("Date of birth must be in the past.");
  if (p.date_of_birth && p.date_of_joining && p.date_of_birth >= p.date_of_joining) fail("Date of birth must be before the date of joining.");
  if (p.date_of_birth) {
    const age = (Date.now() - new Date(p.date_of_birth).getTime()) / (365.25 * 86400000);
    if (age < 14 || age > 100) fail("Check the date of birth: the employee would be " + Math.floor(age) + " years old.");
  }
  if (p.custom_pan_number) { p.custom_pan_number = p.custom_pan_number.toUpperCase().replace(/\s/g, ""); if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(p.custom_pan_number)) fail("PAN must be 10 characters, like ABCDE1234F."); }
  if (p.custom_aadhaar_number) { p.custom_aadhaar_number = p.custom_aadhaar_number.replace(/[\s-]/g, ""); if (!/^\d{12}$/.test(p.custom_aadhaar_number)) fail("Aadhaar must be 12 digits."); }
  for (const k of ["personal_email", "company_email"]) if (p[k] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p[k])) fail(`Enter a valid ${k === "personal_email" ? "personal" : "company"} email address.`);
  if (p.cell_number && !/^\+?[\d\s-]{10,15}$/.test(p.cell_number)) fail("Enter a valid mobile number (10 to 15 digits).");
  if (p.department) p.department = await ensureDepartment(p.department, p.company || values.company).catch((e) => fail(e.message));
  if (p.designation) p.designation = await ensureDesignation(p.designation).catch((e) => fail(e.message));
  if (p.department) {
    const d = await frappe.getList("Department", { filters: [["name", "=", p.department]], fields: ["is_group", "company", "parent_department"], limit: 1 }).catch(() => []);
    const top = Number(d[0]?.is_group) && !d[0]?.parent_department;
    if (top && (p.reports_to || values.reports_to)) fail(`${p.department} is for the company's leadership (people with no Reports To). Choose the department this employee works in.`);
    if (Number(d[0]?.is_group) && !top) fail(`${p.department} is a group of departments. Choose the department the employee actually works in.`);
    if (d[0]?.company && p.company && d[0].company !== p.company) fail(`${p.department} belongs to ${d[0].company}, not ${p.company}. Choose a department of ${p.company}, or change the company.`);
  }
  // The same person twice: same PAN, Aadhaar, personal email, or the same name and date of birth.
  const fullName = [p.first_name, p.last_name].filter(Boolean).join(" ");
  const checks = [
    p.custom_pan_number && [["custom_pan_number", "=", p.custom_pan_number], "this PAN"],
    p.custom_aadhaar_number && [["custom_aadhaar_number", "=", p.custom_aadhaar_number], "this Aadhaar number"],
    p.personal_email && [["personal_email", "=", p.personal_email], "this personal email"],
    p.date_of_birth && [[["employee_name", "=", fullName], ["date_of_birth", "=", p.date_of_birth]], "the same name and date of birth"],
  ].filter(Boolean);
  for (const [filter, what] of checks) {
    const filters = [...(Array.isArray(filter[0]) ? filter : [filter]), ...(recordName ? [["name", "!=", recordName]] : [])];
    const twin = await frappe.getList("Employee", { filters, fields: ["name", "employee_name"], limit: 1 }).catch(() => []);
    if (twin[0]) fail(`${twin[0].employee_name} (${twin[0].name}) already has ${what}. Open that record instead of adding the person again.`);
  }
  return p;
}

/** What's wrong with a record as it stands: shown in the list so old data can be cleaned up. */
function issuesOf(row, groups, dupes) {
  const out = [];
  const name = String(row.employee_name || "").trim();
  if (name && name === name.toLowerCase()) out.push("Name in lower case");
  if (!row.department && !Number(row.custom_is_contractor)) out.push("No department");
  if (row.department && groups.has(row.department)) out.push("Group department");
  if (!row.designation && !Number(row.custom_is_contractor)) out.push("No designation");
  if (dupes.has(name.toLowerCase())) out.push("Possible duplicate");
  return out;
}

const PAGE_SIZE = 25;

const LIST_FIELDS = ["name", "employee_name", "first_name", "last_name", "department", "designation", "status", "company", "date_of_joining", "relieving_date", "user_id", "company_email", "personal_email", "custom_is_contractor"];
const LIST_FALLBACK = ["name", "employee_name", "department", "designation", "status", "company", "date_of_joining", "user_id"];
const PASSWORD_KEY = "hrms:defaultEmployeePassword";

/**
 * Give an employee a sign-in: an ERPNext User (email + the password HR chose) holding the
 * Employee role, linked to the Employee record through User ID. The employee is asked to
 * set their own password the first time they sign in (see the employee portal).
 */
/** Run one step and remember its name, so an error can say exactly what ERPNext refused. */
async function step(label, fn) {
  try {
    return await fn();
  } catch (e) {
    e.step = label;
    throw e;
  }
}

const methodMissing = (e) => e?.response?.status === 404 || /not found|not whitelisted|has no attribute|Failed to get method|No module named/i.test(String(e?.response?.data?.exception || ""));

/**
 * Preferred path: the server method installed by Admin › ERPNext Setup. It can only create or reset plain employee
 * logins (never HR or admin accounts) and always restricts them to the employee's own record and company - so HR
 * doesn't need rights over User or User Permission at all. Falls back to the older browser-side steps.
 */
async function createEmployeeLogin({ employee, email, password }) {
  try {
    return await step("Creating the login", () => frappe.callMethod("ethx_employee_login", { employee: employee.name, email, password, mode: "create" }));
  } catch (e) {
    if (!methodMissing(e)) throw e;
  }
  return createEmployeeLoginLegacy({ employee, email, password });
}

async function createEmployeeLoginLegacy({ employee, email, password }) {
  let existing = null;
  try { existing = await frappe.getDoc("User", email); } catch { /* not found */ }

  if (existing) {
    const held = (existing.roles || []).map((r) => r.role);
    if (held.some((r) => ["HR Manager", "HR User", "System Manager"].includes(r))) {
      throw new Error("That email already belongs to an HR/admin account. Use a different email for this employee.");
    }
    await step("Updating the existing user", () => frappe.updateDoc("User", email, { new_password: password, enabled: 1, last_password_reset_date: null }));
  } else {
    const first = employee.first_name || (employee.employee_name || "").split(" ")[0];
    const last = employee.last_name || (employee.employee_name || "").split(" ").slice(1).join(" ");
    await step("Creating the user", () => frappe.createDoc("User", { email, first_name: first, ...(last ? { last_name: last } : {}), enabled: 1, user_type: "System User", send_welcome_email: 0, new_password: password }));
  }

  // Linking the employee makes ERPNext add the Employee role itself, so a refusal here is not fatal.
  try {
    const doc = existing || (await frappe.getDoc("User", email));
    const roles = new Set((doc.roles || []).map((r) => r.role));
    roles.add("Employee");
    await frappe.updateDoc("User", email, { roles: [...roles].map((role) => ({ role })) });
  } catch { /* handled by the Employee link below */ }

  // ERPNext restricts the login to this employee/company by creating User Permissions. If HR may not
  // create those, link without them instead of failing - the Administrator can restrict it afterwards.
  try {
    await step("Linking the user to the employee", () => frappe.updateDoc("Employee", employee.name, { user_id: email, create_user_permission: 1 }));
    return { restricted: true };
  } catch (e) {
    const text = `${e?.response?.data?._server_messages || ""}${e?.response?.data?.exception || ""}`;
    if (e?.response?.data?.exc_type === "PermissionError" && /User Permission/i.test(text)) {
      await step("Linking the user to the employee", () => frappe.updateDoc("Employee", employee.name, { user_id: email, create_user_permission: 0 }));
      return { restricted: false };
    }
    throw e;
  }
}

/** HR sets a new temporary password; the employee must change it again at next sign-in. */
async function resetEmployeePassword({ employee, email, password }) {
  try {
    return await step("Resetting the password", () => frappe.callMethod("ethx_employee_login", { employee: employee.name, password, mode: "reset" }));
  } catch (e) {
    if (!methodMissing(e)) throw e;
  }
  await step("Resetting the password", () => frappe.updateDoc("User", email, { new_password: password, last_password_reset_date: null }));
}

async function setLoginEnabled(employee, enable) {
  return step(enable ? "Enabling the login" : "Disabling the login", () => frappe.callMethod("ethx_employee_login_access", { employee: employee.name, enable: enable ? 1 : 0 }));
}

function loginError(e) {
  if (!e?.response) return e?.message || "Something went wrong.";
  const detail = errMsg(e, e.response.data?.exc_type || `HTTP ${e.response.status}`);
  const where = e.step ? `${e.step} failed. ` : "";
  const hint = e.response.data?.exc_type === "PermissionError" ? " Ask the Administrator to check this HR role in Admin > Roles & Permissions (use \"Check an account\")." : "";
  return `${where}${detail}.${hint}`;
}

/** After a new employee is saved: their portal login, when HR gave a login email and temporary password. */
async function createLoginAfterSave(saved, values) {
  const email = String(values.login_email || "").trim().toLowerCase();
  if (!email) return { login: null };
  const employee = { ...saved, first_name: values.first_name, last_name: values.last_name, employee_name: saved.employee_name || [values.first_name, values.last_name].filter(Boolean).join(" ") };
  const r = await createEmployeeLogin({ employee, email, password: values.login_password });
  return { login: email, restricted: r?.restricted !== false };
}

function reportLogin(saved, extra) {
  const who = saved?.employee_name || saved?.name || "The employee";
  if (extra?.error) notify({ tone: "warning", title: "Employee Created, Login Not Created", message: `${who} was added, but the login couldn't be created: ${loginError(extra.error)} Use the key icon on their row to try again.` });
  else if (extra?.login) notify({ tone: "success", title: "Employee and Login Created", message: `${who} can sign in as ${extra.login} with the temporary password, and will choose their own password at first sign-in.` });
}

/** Every employee, or with `contractorsOnly` just the contractors and the projects they're on. */
export default function Employees({ contractorsOnly = false }) {
  const [employees, setEmployees] = useState([]);
  const assignments = useAsync(() => (contractorsOnly ? listAssignments() : Promise.resolve([])), [contractorsOnly]);
  const projectsOf = useMemo(() => {
    const map = {};
    for (const a of (assignments.data || []).map(parseAssignment)) {
      if (["Completed", "Cancelled"].includes(a.status)) continue;
      for (const email of a.assignees) (map[email] ||= []).push(a.subject || `${a.role} - ${a.project}`);
    }
    return map;
  }, [assignments.data]);
  const [state, setState] = useState("loading");
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loginFor, setLoginFor] = useState(null);
  const [addingContractor, setAddingContractor] = useState(false);
  const [detail, setDetail] = useState(null);
  const [leaver, setLeaver] = useState(null); // { row, kind: "rejoin" | "remove" }
  const [loginEnabled, setLoginEnabled] = useState({}); // user_id -> 1 / 0, when this account may read User
  const { user } = useAuth();
  const isAdmin = hasPermission(user, "dashboard.admin");
  const [q, setQ] = useState("");
  const [fDept, setFDept] = useState("");
  const [fStatus, setFStatus] = useState("Active");
  const [fCompany, setFCompany] = useState("");
  const [fLogin, setFLogin] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const companies = useAsync(myCompanies, []);
  const groups = useAsync(() => frappe.getList("Department", { filters: [["is_group", "=", 1]], fields: ["name", "parent_department"], limit: 0 }).then((r) => new Set(r.filter((d) => d.parent_department).map((d) => d.name))).catch(() => new Set()), []);
  const groupSet = useMemo(() => groups.data || new Set(), [groups.data]);
  const dupes = useMemo(() => {
    const seen = {};
    employees.forEach((e) => { const k = String(e.employee_name || "").trim().toLowerCase(); if (k) seen[k] = (seen[k] || 0) + 1; });
    return new Set(Object.keys(seen).filter((k) => seen[k] > 1));
  }, [employees]);
  const withIssues = useMemo(() => employees.map((e) => ({ ...e, _issues: issuesOf(e, groupSet, dupes) })), [employees, groupSet, dupes]);
  const options = (key) => [...new Set(employees.map((e) => e[key]).filter(Boolean))].sort();
  const needle = q.trim().toLowerCase();
  const filtered = withIssues
    .filter((e) => !needle || [e.employee_name, e.name, e.designation, e.department, e.user_id, e.company_email, e.personal_email].some((v) => String(v || "").toLowerCase().includes(needle)))
    .filter((e) => !fDept || e.department === fDept)
    .filter((e) => !fStatus || e.status === fStatus)
    .filter((e) => !fCompany || e.company === fCompany)
    .filter((e) => !fLogin || (fLogin === "yes" ? Boolean(e.user_id) : !e.user_id))
    .filter((e) => !onlyIssues || e._issues.length)
    .sort((a, b) => (sort === "name" ? String(a.employee_name || "").localeCompare(String(b.employee_name || "")) : sort === "joined" ? String(b.date_of_joining || "").localeCompare(String(a.date_of_joining || "")) : 0));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const issueCount = withIssues.filter((e) => e._issues.length).length;
  const filtersOn = Boolean(needle || fDept || fStatus !== "Active" || fCompany || fLogin || onlyIssues);
  const resetFilters = () => { setQ(""); setFDept(""); setFStatus("Active"); setFCompany(""); setFLogin(""); setOnlyIssues(false); setPage(1); };
  const filterSel = "w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]";

  async function load() {
    setState("loading");
    try {
      const opts = { limit: 0, orderBy: "creation desc" };
      // Before setup has run there's no contractor field, so there are simply no contractors to list.
      const records = contractorsOnly
        ? await frappe.getList("Employee", { ...opts, fields: LIST_FIELDS, filters: [["custom_is_contractor", "=", 1], ["custom_contractor_removed", "=", 0]] }).catch(() => [])
        : await frappe.getList("Employee", { ...opts, fields: LIST_FIELDS }).catch(() => frappe.getList("Employee", { ...opts, fields: LIST_FALLBACK }));
      setEmployees(records);
      setState("ready");
      // Whether each login is actually enabled (HR usually can't read User; then the column just says a login exists).
      const ids = records.map((r) => r.user_id).filter(Boolean);
      const users = ids.length ? await frappe.getList("User", { filters: [["name", "in", ids]], fields: ["name", "enabled"], limit: 0 }).catch(() => []) : [];
      setLoginEnabled(Object.fromEntries(users.map((u) => [u.name, Number(u.enabled)])));
    } catch {
      setEmployees([]);
      setState("error");
    }
  }

  useEffect(() => { load(); }, [contractorsOnly]);

  // ?open=EMP-0001 (from the app-wide search) opens that person's details once the list has loaded.
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");
  const view = !contractorsOnly && params.get("view") === "grades" ? "grades" : "list";
  useEffect(() => {
    if (!openId || !employees.length) return;
    const row = employees.find((e) => e.name === openId);
    if (row) setDetail(row);
    setParams((p) => { const next = new URLSearchParams(p); next.delete("open"); return next; }, { replace: true });
  }, [openId, employees, setParams]);

  async function removeEmployee(employee) {
    if (!(await confirmDialog(`Delete ${employee.employee_name || employee.name}? This cannot be undone.`))) return;
    try {
      await frappe.deleteDoc("Employee", employee.name);
      load();
    } catch (error) {
      alertDialog({ tone: "error", message: errMsg(error, "Couldn't delete this employee.") });
    }
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-red-hover)]"><Users size={14} /> People operations</div>
            <h2 className="text-lg font-semibold text-[var(--color-text)]">{contractorsOnly ? "Contractors" : "Employees"}</h2>
            <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">{contractorsOnly ? "People who work on projects but aren't staff. Give them a role on a project under Assignments." : "Create and maintain employee records, and give each employee a sign-in for the employee portal."}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={load} disabled={state === "loading"}><RefreshCw size={14} className={state === "loading" ? "animate-spin" : ""} /> Refresh</Button>
            {!contractorsOnly && <Link to="/hr/employee-groups"><Button variant="secondary"><Users size={14} /> Employee Groups</Button></Link>}
            {!contractorsOnly && <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={14} /> Add Employee</Button>}
            <Button variant={contractorsOnly ? "primary" : "secondary"} onClick={() => setAddingContractor(true)}><HardHat size={14} /> Add Contractor</Button>
          </div>
        </div>
      </section>

      {!contractorsOnly && <Tabs value={view} onChange={(v) => setParams((p) => { const next = new URLSearchParams(p); if (v === "list") next.delete("view"); else next.set("view", v); return next; })} tabs={[{ id: "list", label: "Employees" }, { id: "grades", label: "Grades & Roles" }]} />}
      {view === "grades" && <CareerGrades />}

      {formOpen && companies.data && <HrRecordForm modal title={editing ? `Edit Employee · ${employees.find((r) => r.name === editing)?.employee_name || editing}` : "New Employee"} doctype="Employee" fields={withCompanies(editing ? FIELDS : NEW_FIELDS, companies.data)} recordName={editing} defaults={companies.data.length === 1 ? { company: companies.data[0] } : undefined} validate={validateEmployee} preview={!editing} afterSave={editing ? undefined : createLoginAfterSave} onCancel={closeForm} onSaved={(saved, extra) => { closeForm(); load(); reportLogin(saved, extra); }} />}

      {view === "list" && <Card className="overflow-hidden p-5">
        {/* search, filters, sort (BUG-005) */}
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(220px,2fr)_repeat(5,minmax(0,1fr))]">
          <div className="relative"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" /><input aria-label="Search Employees" className={`${inputCls} pl-8`} placeholder="Search name, code, email, role…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
          {!contractorsOnly && <select aria-label="Department" className={filterSel} value={fDept} onChange={(e) => { setFDept(e.target.value); setPage(1); }}><option value="">All Departments</option>{options("department").map((d) => <option key={d} value={d}>{d}{groupSet.has(d) ? " (group)" : ""}</option>)}</select>}
          <select aria-label="Status" className={filterSel} value={fStatus} onChange={(e) => { setFStatus(e.target.value); setPage(1); }}><option value="">All Statuses</option>{["Active", "Inactive", "Suspended", "Left"].map((x) => <option key={x}>{x}</option>)}</select>
          <select aria-label="Company" className={filterSel} value={fCompany} onChange={(e) => { setFCompany(e.target.value); setPage(1); }}><option value="">All Companies</option>{options("company").map((c) => <option key={c}>{c}</option>)}</select>
          <select aria-label="Portal Login" className={filterSel} value={fLogin} onChange={(e) => { setFLogin(e.target.value); setPage(1); }}><option value="">Any Login</option><option value="yes">Has a Login</option><option value="no">No Login</option></select>
          <select aria-label="Sort" className={filterSel} value={sort} onChange={(e) => setSort(e.target.value)}><option value="newest">Newest First</option><option value="name">Name A–Z</option><option value="joined">Recently Joined</option></select>
        </div>
        {state === "ready" && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-text-muted)]">
            <span>{filtered.length === employees.length ? `${employees.length} ${contractorsOnly ? "contractors" : "employees"}` : `${filtered.length} of ${employees.length} match`}{filtersOn && <button type="button" onClick={resetFilters} className="ml-2 text-[var(--color-red-hover)] hover:underline">Clear Filters</button>}</span>
            {issueCount > 0 && <button type="button" onClick={() => { setOnlyIssues(!onlyIssues); setFStatus(""); setPage(1); }} className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] ${onlyIssues ? "border-[var(--color-red)] bg-[var(--color-red-wash)] text-[var(--color-text)]" : "border-[var(--color-border)] text-[var(--color-amber)] hover:bg-[var(--color-surface-2)]"}`}><AlertTriangle size={13} /> {issueCount} record{issueCount === 1 ? "" : "s"} need{issueCount === 1 ? "s" : ""} attention</button>}
          </div>
        )}
        {state === "loading" && <div className="flex h-40 items-center justify-center text-[13px] text-[var(--color-text-muted)]">Loading employees...</div>}
        {state === "error" && <div className="p-6 text-[13px] text-[var(--color-text-muted)]">Could not load employee records. Check your permissions and connection.</div>}
        {state === "ready" && <Grid columns={[
          { key: "employee_name", label: "Name", render: (row) => <div><button type="button" onClick={() => setDetail(row)} className="text-left font-medium text-[var(--color-text)] hover:text-[var(--color-red-hover)] hover:underline">{row.employee_name || row.name}</button><div className="text-[11px] text-[var(--color-text-faint)]">{row.name}</div>{row._issues.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{row._issues.map((i) => <span key={i} className="rounded bg-[color-mix(in_srgb,var(--color-amber)_15%,transparent)] px-1.5 py-px text-[10px] font-semibold text-[var(--color-amber)]">{i}</span>)}</div>}</div> },
          ...(contractorsOnly ? [
            { key: "user_id", label: "Email" },
            { key: "_projects", label: "Projects and Roles", render: (row) => [...(projectsOf[row.user_id] || []), ...(projectsOf[row.name] || [])].join(", ") || "—" },
          ] : [
            { key: "department", label: "Department", render: (row) => (!row.department ? <span className="text-[var(--color-text-faint)]">Not set</span> : groupSet.has(row.department) ? <span className="text-[var(--color-text-faint)]" title={`${row.department} is a group, not a department`}>Not assigned</span> : row.department) },
            { key: "designation", label: "Designation", render: (row) => row.designation || <span className="text-[var(--color-text-faint)]">Not set</span> },
          ]),
          { key: "company", label: "Company" },
          { key: "status", label: "Status", render: (row) => <span className={row.status === "Active" ? "text-[var(--color-green)]" : "text-[var(--color-text-muted)]"}>{row.status || "-"}{Number(row.custom_is_contractor) ? " · Contractor" : ""}</span> },
          { key: "user_id", label: "Portal Login", render: (row) => !row.user_id
            ? <span className="text-[var(--color-amber)]">No login</span>
            : loginEnabled[row.user_id] === 0
              ? <span className="text-[var(--color-text-muted)]" title={row.user_id}>Disabled</span>
              : <span className="text-[var(--color-green)]" title={row.user_id}>Active</span> },
          { key: "_actions", label: "", render: (row) => <div className="flex items-center justify-end gap-1">
            {isAdmin && row.status === "Left" && <>
              <button type="button" title="Bring This Employee Back as Active" onClick={() => setLeaver({ row, kind: "rejoin" })} className="flex items-center gap-1 rounded px-1.5 py-1 text-[12px] text-[var(--color-green)] hover:bg-[var(--color-surface-2)]"><UserCheck size={14} /> Rejoin</button>
              <button type="button" title="Close this employee's access, or delete the record" onClick={() => setLeaver({ row, kind: "remove" })} className="mr-1 flex items-center gap-1 rounded px-1.5 py-1 text-[12px] text-[var(--color-red-hover)] hover:bg-[var(--color-surface-2)]"><UserX size={14} /> Remove</button>
            </>}
            <button type="button" title={row.user_id ? "Reset password" : "Create login"} onClick={() => setLoginFor(row)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><KeyRound size={14} /></button>
            <button type="button" title="Edit Employee" onClick={() => { setEditing(row.name); setFormOpen(true); }} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><Edit3 size={14} /></button>
            <button type="button" title="Delete Employee" onClick={() => removeEmployee(row)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:!text-[var(--color-red-hover)]"><Trash2 size={14} /></button>
          </div> },
        ]} rows={shown} empty={employees.length ? "No one matches these filters." : contractorsOnly ? "No contractors yet." : "No employees found."} />}
        {state === "ready" && pages > 1 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-text-muted)]">
            <span>Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, filtered.length)} of {filtered.length}</span>
            <div className="flex items-center gap-1">
              <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</Button>
              <span className="px-2">Page {current} of {pages}</span>
              <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>}

      {detail && <EmployeeDetail employee={detail} onChanged={load} onClose={() => setDetail(null)} onEdit={() => { setEditing(detail.name); setFormOpen(true); setDetail(null); }} onLogin={() => { setLoginFor(detail); setDetail(null); }} />}
      {loginFor && <LoginModal employee={loginFor} onClose={() => setLoginFor(null)} onDone={load} />}
      {leaver?.kind === "rejoin" && <RejoinModal employee={leaver.row} onClose={() => setLeaver(null)} onDone={(text, ok) => { setLeaver(null); load(); alertDialog({ tone: ok ? "info" : "error", title: ok ? "Employee Rejoined" : "Rejoined, With Problems", message: text }); }} />}
      {leaver?.kind === "remove" && <RemoveModal employee={leaver.row} onClose={() => setLeaver(null)} onDone={(text) => { setLeaver(null); load(); alertDialog({ tone: "info", title: "Employee Removed", message: text }); }} />}
      {addingContractor && <ContractorModal onClose={() => setAddingContractor(false)} onSaved={() => { setAddingContractor(false); load(); }} />}
    </div>
  );
}

// Super admin only. The Administrator changes User directly, so this also works for HR and manager logins, which
// the HR-side login rule (ethx_employee_login_access) deliberately won't touch.
const setUserEnabled = (email, enabled) => frappe.updateDoc("User", email, { enabled: enabled ? 1 : 0 });
const noteOn = (employee, content) => frappe.createDoc("Comment", { comment_type: "Info", reference_doctype: "Employee", reference_name: employee, content }).catch(() => {});
const sentence = (text) => text.replace(/[.\s]*$/, ".");

// ERPNext allows a login on only one Active employee. These are the other Active records using this one's login
// (typically a fresh record HR created for someone who came back).
const sharingLogin = (employee) => (employee.user_id
  ? frappe.getList("Employee", { filters: [["user_id", "=", employee.user_id], ["status", "=", "Active"], ["name", "!=", employee.name]], fields: ["name", "employee_name", "date_of_joining"], limit: 0 }).catch(() => [])
  : Promise.resolve([]));
const recordLabel = (r) => `${r.name}${r.date_of_joining ? ` (joined ${dmy(r.date_of_joining)})` : ""}`;

/** Bring a Left employee back: drop any open exit, set them Active again and clear the leaving details. */
function RejoinModal({ employee, onClose, onDone }) {
  const name = employee.employee_name || employee.name;
  const [date, setDate] = useState(isoDate());
  const [newJoining, setNewJoining] = useState(false);
  const [enableLogin, setEnableLogin] = useState(Boolean(employee.user_id));
  const [loginChoice, setLoginChoice] = useState(""); // when another Active record has the login: "move" | "none"
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const others = useAsync(() => sharingLogin(employee), [employee.name]);
  const clash = others.data || [];
  const otherNames = clash.map((r) => r.name).join(", ");

  async function submit(e) {
    e.preventDefault();
    if (newJoining && isWeekend(date)) return setErr(WEEKEND_JOINING);
    setBusy(true);
    setErr("");
    const problems = [];
    // Free the login first, or ERPNext refuses to make this record Active.
    if (clash.length && loginChoice === "move") {
      for (const r of clash) {
        try {
          const leaving = r.date_of_joining && r.date_of_joining > date ? r.date_of_joining : date;
          await frappe.updateDoc("Employee", r.name, { user_id: null, status: "Left", relieving_date: leaving });
          await noteOn(r.name, `Login moved to ${employee.name} when ${name} rejoined; this record was marked as Left`);
        } catch (x) {
          setErr(`${sentence(errMsg(x, `Couldn't free the login from ${r.name}.`))} ${r === clash[0] ? "Nothing was changed." : "Earlier records were already updated."}`);
          setBusy(false);
          return;
        }
      }
    }
    const unlink = clash.length > 0 && loginChoice === "none";
    try {
      await frappe.updateDoc("Employee", employee.name, { status: "Active", relieving_date: null, resignation_letter_date: null, reason_for_leaving: null, ...(newJoining ? { date_of_joining: date } : {}), ...(unlink ? { user_id: null } : {}) });
    } catch (x) {
      setErr(`${sentence(errMsg(x, "Couldn't update the employee."))} ${clash.length && loginChoice === "move" ? `The login was already moved off ${otherNames}.` : "Nothing was changed."}`);
      setBusy(false);
      return;
    }
    const exits = await frappe.getList("Employee Separation", { filters: [["employee", "=", employee.name], ["docstatus", "<", 2]], fields: ["name", "docstatus"], limit: 0 }).catch(() => []);
    for (const s of exits) {
      try {
        if (Number(s.docstatus) === 1) await frappe.cancelDoc("Employee Separation", s.name);
        else await frappe.deleteDoc("Employee Separation", s.name);
      } catch (x) { problems.push(`Exit ${s.name} is still open (${errMsg(x, "refused")}): cancel it from HR › Lifecycle › Exits.`); }
    }
    if (enableLogin && employee.user_id && !unlink) {
      try { await setUserEnabled(employee.user_id, true); } catch (x) { problems.push(`The portal login wasn't re-enabled (${errMsg(x, "refused")}).`); }
    }
    await noteOn(employee.name, `Rejoined on ${dmy(date)}`);
    const moved = clash.length && loginChoice === "move" ? ` Their login now belongs to this record, and ${otherNames} is marked as Left.` : unlink ? " This record has no login; they keep signing in as before." : "";
    onDone(`${name} is Active again from ${dmy(date)}.${moved}${problems.length ? ` ${problems.join(" ")}` : ""}`, problems.length === 0);
  }

  const loginOption = (value, title, text) => (
    <label className={`flex cursor-pointer gap-2 rounded-lg border p-3 ${loginChoice === value ? "border-[var(--color-red-hover)]" : "border-[var(--color-border)]"}`}>
      <input type="radio" name="rejoin-login" checked={loginChoice === value} onChange={() => setLoginChoice(value)} className="mt-0.5" />
      <span><span className="block font-medium">{title}</span><span className="text-[12px] text-[var(--color-text-muted)]">{text}</span></span>
    </label>
  );

  return (
    <Modal title={`Rejoin · ${name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-[13px] text-[var(--color-text)]">
        <p>{name} is marked as Left{employee.relieving_date ? ` from ${dmy(employee.relieving_date)}` : ""}. Rejoining will:</p>
        <ul className="list-disc space-y-1 pl-5 text-[var(--color-text-muted)]">
          <li>Set the status to Active</li>
          <li>Clear the relieving date, resignation date and reason for leaving</li>
          <li>Cancel any exit still open for them</li>
        </ul>
        <DateField label="Rejoining Date" value={date} onChange={setDate} required />
        <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={newJoining} onChange={(e) => setNewJoining(e.target.checked)} /> Use this as the new Date of Joining{employee.date_of_joining ? ` (currently ${dmy(employee.date_of_joining)})` : ""}</label>
        {clash.length > 0 && <div className="space-y-2">
          <Notice tone="info">Their login ({employee.user_id}) is already used by another active record: {clash.map(recordLabel).join(", ")}. A login can belong to only one active employee, so choose which record keeps it. If {otherNames} is now their record, cancel and use Remove on this one instead.</Notice>
          {loginOption("move", "Move the Login to This Record", `${otherNames} is marked as Left from ${dmy(date)} and unlinked from the login. Its history stays on it.`)}
          {loginOption("none", "Rejoin This Record Without a Login", `The login stays on ${otherNames}. This record becomes Active with no login.`)}
        </div>}
        {employee.user_id && !(clash.length && loginChoice === "none") && <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={enableLogin} onChange={(e) => setEnableLogin(e.target.checked)} /> Enable their portal login ({employee.user_id})</label>}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || others.loading || (clash.length > 0 && !loginChoice)}>{busy ? "Saving…" : "Rejoin Employee"}</Button></div>
      </form>
    </Modal>
  );
}

/** Finish off a Left employee: close their access but keep their history, or delete the record outright. */
function RemoveModal({ employee, onClose, onDone }) {
  const name = employee.employee_name || employee.name;
  const [mode, setMode] = useState("disable");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const deleting = mode === "delete";
  const others = useAsync(() => sharingLogin(employee), [employee.name]);
  const clash = others.data || [];
  const otherNames = clash.map((r) => r.name).join(", ");
  // The login is still in use on an Active record: unlink it from this old one instead of disabling it.
  const shared = Boolean(employee.user_id) && clash.length > 0;
  const loginDone = !employee.user_id ? "" : shared ? ` The login stays with ${otherNames}.` : " Their portal login is disabled.";

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (shared && !deleting) await frappe.updateDoc("Employee", employee.name, { user_id: null });
      else if (employee.user_id && !shared) await setUserEnabled(employee.user_id, false);
      if (deleting) {
        try {
          await frappe.deleteDoc("Employee", employee.name);
        } catch (x) {
          setErr(`${sentence(errMsg(x, "Couldn't delete the record."))} ERPNext keeps employees that have attendance, leave, payroll or other history: choose "Close Access, Keep Records" instead.${employee.user_id && !shared ? " Their portal login has been disabled." : ""}`);
          setBusy(false);
          return;
        }
        onDone(`${name}'s employee record ${employee.name} has been deleted.${loginDone}`);
      } else {
        await noteOn(employee.name, shared ? `Login unlinked; it belongs to ${otherNames}` : "Portal access closed after leaving");
        onDone(`${employee.name} is kept as Left with its history.${employee.user_id ? (shared ? ` It is no longer linked to the login, which stays with ${otherNames}.` : ` ${name} can no longer sign in.`) : ""}`);
      }
    } catch (x) {
      setErr(`${sentence(errMsg(x, "Couldn't close access."))} Nothing was changed.`);
      setBusy(false);
    }
  }

  const choice = (value, title, text) => (
    <label className={`flex cursor-pointer gap-2 rounded-lg border p-3 ${mode === value ? "border-[var(--color-red-hover)]" : "border-[var(--color-border)]"}`}>
      <input type="radio" name="remove-mode" checked={mode === value} onChange={() => setMode(value)} className="mt-0.5" />
      <span><span className="block font-medium">{title}</span><span className="text-[12px] text-[var(--color-text-muted)]">{text}</span></span>
    </label>
  );

  return (
    <Modal title={`Remove · ${name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-[13px] text-[var(--color-text)]">
        {shared && <Notice tone="info">Their login ({employee.user_id}) is also used by the active record {clash.map(recordLabel).join(", ")}, so it won't be disabled.</Notice>}
        {choice("disable", "Close Access, Keep Records (Recommended)", `${!employee.user_id ? "" : shared ? `Unlinks the login from this old record. ` : `Disables the portal login (${employee.user_id}). `}The record stays as Left, with attendance, leave and payroll history intact.`)}
        {choice("delete", "Delete Employee Permanently", "Removes the employee record. ERPNext refuses this if they have any history. This cannot be undone.")}
        {deleting && <Field label={`Type ${employee.name} to Confirm`}><input className={inputCls} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={employee.name} /></Field>}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || others.loading || (deleting && typed.trim() !== employee.name)}>{busy ? "Working…" : deleting ? "Delete Employee" : "Close Access"}</Button></div>
      </form>
    </Modal>
  );
}

function LoginModal({ employee, onClose, onDone }) {
  const reset = Boolean(employee.user_id);
  const [email, setEmail] = useState(employee.user_id || employee.company_email || employee.personal_email || "");
  const [password, setPassword] = useState(() => { try { return localStorage.getItem(PASSWORD_KEY) || ""; } catch { return ""; } });
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [unrestricted, setUnrestricted] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (reset) await resetEmployeePassword({ employee, email, password });
      else setUnrestricted((await createEmployeeLogin({ employee, email: email.trim(), password })).restricted === false);
      try { if (remember) localStorage.setItem(PASSWORD_KEY, password); } catch { /* ignore */ }
      setDone(true);
      onDone();
    } catch (err) {
      setError(loginError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Email: ${email}\nPassword: ${password}`);
      setCopied(true);
    } catch { /* ignore */ }
  }

  const inputCls = "w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-md rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <h2 className="text-[14px] font-semibold text-[var(--color-text)]">{reset ? "Reset password" : "Create login"} - {employee.employee_name}</h2>

        {done ? (
          <div className="mt-4 space-y-3">
            <p className="text-[13px] text-[var(--color-text-muted)]">{reset ? "Password reset." : "Login created."} Share these details with the employee. They'll be asked to choose their own password the first time they sign in.</p>
            {unrestricted && <p className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[12px] text-[var(--color-amber)]">This login isn't restricted to the employee's own record yet. Ask the Administrator to open Roles & Permissions → Employee record restrictions and click Restrict.</p>}
            <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[13px] text-[var(--color-text)]">
              <p><span className="text-[var(--color-text-muted)]">Email:</span> {email}</p>
              <p><span className="text-[var(--color-text-muted)]">Temporary password:</span> {password}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}</Button>
              <Button onClick={onClose}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">Login Email</span>
              <input type="email" required readOnly={reset} className={`${inputCls} ${reset ? "opacity-70" : ""}`} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">Temporary Password</span>
              <input type="text" required minLength={8} autoComplete="off" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
              <span className="mt-1 block text-[11px] text-[var(--color-text-faint)]">At least 8 characters with a mix of letters, numbers and symbols.</span>
            </label>
            <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Use this as the default password on this browser</label>
            {error && <Notice>{error}</Notice>}
            <div className="flex justify-end gap-2 pt-1">
              {reset && <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={async () => {
                if (!(await confirmDialog(`Disable ${employee.employee_name}'s portal login? They won't be able to sign in until it's enabled again.`))) return;
                setBusy(true); setError("");
                try { await setLoginEnabled(employee, false); onDone(); onClose(); } catch (err) { setError(methodMissing(err) ? "Disabling logins needs the automatic setup first (Admin › Roles & Permissions › Apply Again)." : loginError(err)); setBusy(false); }
              }}>Disable login</Button>}
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Working…" : reset ? "Reset Password" : "Create Login"}</Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ----------------------------- full employee details ----------------------------- */

const SKIP = new Set(["name", "owner", "creation", "modified", "modified_by", "docstatus", "idx", "doctype", "naming_series", "amended_from", "lft", "rgt", "old_parent", "image", "parent", "parentfield", "parenttype", "unsaved"]);
const GROUPS = [
  ["Employment", ["employee", "employee_name", "first_name", "middle_name", "last_name", "company", "department", "designation", "branch", "grade", "employment_type", "status", "date_of_joining", "scheduled_confirmation_date", "final_confirmation_date", "contract_end_date", "notice_number_of_days", "date_of_retirement", "relieving_date", "reason_for_leaving", "reports_to", "leave_policy", "holiday_list", "default_shift", "attendance_device_id", "expense_approver", "leave_approver", "shift_request_approver", "payroll_cost_center", "cost_center", "ctc", "salary_currency", "salary_mode", "bank_name", "bank_ac_no", "iban"]],
  ["Personal", ["salutation", "gender", "date_of_birth", "blood_group", "marital_status", "family_background", "health_details", "bio"]],
  ["Contact", ["cell_number", "personal_email", "company_email", "prefered_contact_email", "prefered_email", "current_address", "current_accommodation_type", "permanent_address", "permanent_accommodation_type"]],
  ["Documents & insurance", ["passport_number", "valid_upto", "date_of_issue", "place_of_issue", "health_insurance_provider", "health_insurance_no"]],
  ["Sign-in", ["user_id", "create_user_permission"]],
];
// Always shown at the top of the details, with "—" when not filled in, so missing contact / ID details are obvious.
const KEY_DETAILS = [["Mobile Number", "cell_number"], ["Personal Email", "personal_email"], ["Company Email", "company_email"], ["Login Email", "user_id"], ["PAN Number", "custom_pan_number"], ["Aadhaar Number", "custom_aadhaar_number"], ["Employee Grade", "grade"]];
const RECORD_TABLES = ["custom_family_members", "education", "external_work_history"];
const EMERGENCY = [["Name", "person_to_be_contacted"], ["Relation", "relation"], ["Phone", "emergency_phone_number"]];
const PROFILE_TABS = [{ id: "overview", label: "Overview" }, { id: "personal", label: "Personal & Contact" }, { id: "records", label: "Family, Education & Experience" }, { id: "more", label: "Assets & Login" }];
const pretty = (k) => k.replace(/^custom_/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
function show(v) {
  if (v === 1 || v === "1") return "Yes";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.length > 10 ? dmyHm(v) : dmy(v);
  return String(v).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
const filled = (v) => v !== null && v !== undefined && v !== "" && v !== 0 && v !== "0" && typeof v !== "object";

/** Grade, track, time in grade and next step; Promote appears once the employee is due (crossed the stage). */
function CareerSection({ c, onPromote }) {
  const yrs = (n) => (n == null ? "—" : n < 1 ? `${Math.round(n * 12)} month${Math.round(n * 12) === 1 ? "" : "s"}` : `${n.toFixed(1)} years`);
  const rows = [
    ["Grade", c.grade || "Not set"],
    ["Career Track", c.track || (c.suggestedTrack ? `${c.suggestedTrack} (suggested)` : "Not set")],
    ["Time in Grade", c.grade ? `${yrs(c.inGrade)}${c.lastPromotion ? ` (since promotion on ${dmy(c.lastPromotion)})` : " (since joining)"}` : "—"],
    ["Next Grade · Target", c.next ? `${c.next}${c.target ? ` · ${c.target.titles.join(" / ")}` : ""}` : c.onLadder ? "Highest grade" : "—"],
  ];
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Career</h3>
      <dl className="grid grid-cols-1 gap-x-8 gap-y-2.5 sm:grid-cols-2">
        {rows.map(([k, v]) => <div key={k}><dt className="text-[11px] text-[var(--color-text-faint)]">{k}</dt><dd className="text-[13px] text-[var(--color-text)]">{v}</dd></div>)}
      </dl>
      {c.due ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--color-green)_40%,transparent)] bg-[color-mix(in_srgb,var(--color-green)_8%,transparent)] px-3 py-2.5">
          <p className="text-[12.5px] text-[var(--color-text)]"><b className="font-semibold text-[var(--color-green)]">Due for promotion.</b> {yrs(c.inGrade)} in {c.grade}; the minimum for this grade is {c.minYears} year{c.minYears === 1 ? "" : "s"}.</p>
          <Button onClick={onPromote}><TrendingUp size={14} /> Promote to {c.next}</Button>
        </div>
      ) : c.next && c.dueFrom ? (
        <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">Due for promotion from {dmy(c.dueFrom)} ({c.minYears} year{c.minYears === 1 ? "" : "s"} in {c.grade}).</p>
      ) : !c.onLadder ? (
        <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">Set a grade under Employees › Grades &amp; Roles to track promotions.</p>
      ) : null}
    </section>
  );
}

function EmployeeDetail({ employee, onClose, onEdit, onLogin, onChanged }) {
  const [promoting, setPromoting] = useState(false);
  const [tab, setTab] = useState("overview");
  const q = useAsync(async () => {
    const doc = await frappe.getDoc("Employee", employee.name);
    const career = await standingOf(doc).catch(() => null);
    let login = null;
    if (doc.user_id) { try { login = await frappe.getDoc("User", doc.user_id); } catch { /* HR may not be allowed to read users */ } }
    const groups = await frappe.getList("Employee Group Table", { parent: "Employee Group", filters: [["employee", "=", doc.name]], fields: ["parent"], limit: 0 }).then((rows) => rows.map((r) => r.parent)).catch(() => null);
    const assets = await assetsHeldBy(doc.name).catch(() => null);
    return { doc, login, groups, assets, career };
  }, [employee.name]);
  const career = q.data?.career;
  const doc = q.data?.doc;
  const login = q.data?.login;

  const used = new Set(["custom_employee_group", ...KEY_DETAILS.map(([, k]) => k), ...EMERGENCY.map(([, k]) => k)]);
  const memberOf = [...new Set([...(q.data?.groups || []), doc?.custom_employee_group].filter(Boolean))];
  const keyRows = doc ? [...KEY_DETAILS.map(([label, k]) => [label, filled(doc[k]) ? show(doc[k]) : "—"]), ["Employee Group", memberOf.join(", ") || "—"]] : [];
  const groups = doc ? GROUPS.map(([title, keys]) => {
    const rows = keys.filter((k) => filled(doc[k])).map((k) => { used.add(k); return [pretty(k), show(doc[k])]; });
    return [title, rows];
  }) : [];
  const other = doc ? Object.keys(doc).filter((k) => !used.has(k) && !SKIP.has(k) && filled(doc[k])).map((k) => [pretty(k), show(doc[k])]) : [];
  const tables = doc ? Object.keys(doc).filter((k) => Array.isArray(doc[k]) && doc[k].length && !RECORD_TABLES.includes(k)) : [];
  const records = doc ? { ...Object.fromEntries(RECORD_TABLES.map((k) => [k, doc[k] || []])), available: "custom_family_members" in doc } : null;
  const emergencyRows = doc ? EMERGENCY.map(([label, k]) => [label, filled(doc[k]) ? show(doc[k]) : "—"]) : [];
  const section = (title, rows) => (
    <section key={title}>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-8 gap-y-2.5 sm:grid-cols-2">
        {rows.map(([k, v]) => <div key={k}><dt className="text-[11px] text-[var(--color-text-faint)]">{k}</dt><dd className="text-[13px] text-[var(--color-text)]">{v}</dd></div>)}
      </dl>
    </section>
  );
  const byTitle = Object.fromEntries(groups);
  async function saveRecords(table, rows) {
    await frappe.updateDoc("Employee", doc.name, { [table]: rows });
    q.reload();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--color-text)]">{employee.employee_name || employee.name}</h2>
            <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{employee.name}{employee.designation ? ` · ${employee.designation}` : ""}{employee.company ? ` · ${employee.company}` : ""}</p>
          </div>
          <button type="button" onClick={onClose} className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><X size={16} /></button>
        </div>

        {q.loading && !doc && <p className="py-8 text-center text-[13px] text-[var(--color-text-muted)]">Loading details…</p>}
        {q.error && <p className="text-[13px] text-[var(--color-red-hover)]">{errMsg(q.error, "Couldn't load this employee.")}</p>}

        {doc && <Tabs value={tab} onChange={setTab} tabs={PROFILE_TABS.map((t) => (t.id === "records" ? { ...t, count: RECORD_TABLES.reduce((n, k) => n + (doc[k]?.length || 0), 0) || undefined } : t))} />}

        {doc && tab === "overview" && (
          <div className="space-y-5 pt-4">
            {career && doc.status === "Active" && !Number(doc.custom_is_contractor) && <CareerSection c={career} onPromote={() => setPromoting(true)} />}
            {section("Contact & ID", keyRows)}
            {byTitle.Employment?.length > 0 && section("Employment", byTitle.Employment)}
          </div>
        )}

        {doc && tab === "personal" && (
          <div className="space-y-5 pt-4">
            {byTitle.Personal?.length > 0 ? section("Personal", byTitle.Personal) : <p className="text-[12.5px] text-[var(--color-text-muted)]">No personal details recorded yet. Use Edit Employee to add them.</p>}
            {byTitle.Contact?.length > 0 && section("Contact & Address", byTitle.Contact)}
            {section("Emergency Contact", emergencyRows)}
            {(doc.custom_family_members || []).some((m) => Number(m.emergency_contact)) && <p className="-mt-3 text-[11.5px] text-[var(--color-text-faint)]">Also marked as emergency contacts: {(doc.custom_family_members || []).filter((m) => Number(m.emergency_contact)).map((m) => `${m.member_name} (${m.relationship}${m.phone ? `, ${m.phone}` : ""})`).join("; ")}</p>}
            {byTitle["Documents & insurance"]?.length > 0 && section("Passport & Insurance", byTitle["Documents & insurance"])}
          </div>
        )}

        {doc && tab === "records" && (
          <div className="pt-4">
            <ProfileRecords records={records} onSave={saveRecords} hrView who={employee.employee_name || "this employee"} />
          </div>
        )}

        {doc && tab === "more" && (
          <div className="space-y-5 pt-4">
            {q.data?.assets && (
              <section>
                <h3 className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  <span>Assets With {employee.employee_name?.split(" ")[0] || "This Employee"} ({q.data.assets.length})</span>
                  <Link to="/hr/assets" className="normal-case tracking-normal text-[var(--color-red-hover)] hover:underline">Asset Management</Link>
                </h3>
                {q.data.assets.length === 0 ? <p className="text-[12px] text-[var(--color-text-muted)]">No company assets are with {employee.employee_name || "this employee"}.</p> : (
                  <>
                    {doc.status === "Left" && <p className="mb-2 rounded-md border border-[var(--color-red-deep)] bg-[var(--color-red-wash)] px-3 py-2 text-[12px] text-[var(--color-red-hover)]">This employee has left but still holds {q.data.assets.length} asset(s) - recover them and record the return on Asset Management.</p>}
                    <div className="overflow-x-auto rounded-md border border-[var(--color-border)]">
                      <table className="w-full text-left text-[12px]">
                        <thead><tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]"><th className="px-3 py-1.5 font-medium">Asset</th><th className="px-3 py-1.5 font-medium">Where</th><th className="px-3 py-1.5 font-medium">Since</th><th className="px-3 py-1.5 font-medium">Condition</th></tr></thead>
                        <tbody>{q.data.assets.map((a) => <tr key={a.name} className="border-b border-[var(--color-border)] last:border-0"><td className="px-3 py-1.5 text-[var(--color-text)]"><b className="font-medium">{assetLabel(a)}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[a.asset_name, a.asset_category, a.custom_serial_number && `S/N ${a.custom_serial_number}`].filter(Boolean).join(" · ")}</span></td><td className="px-3 py-1.5 text-[var(--color-text)]">{a.location || "—"}</td><td className="px-3 py-1.5 text-[var(--color-text)]">{a.custom_assigned_on ? dmy(a.custom_assigned_on) : "—"}</td><td className="px-3 py-1.5 text-[var(--color-text)]">{Number(a.docstatus) === 0 ? "Draft" : a.custom_condition || "—"}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            )}

            {doc.user_id && (
              <section>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Portal Login</h3>
                {login ? (
                  <dl className="grid grid-cols-1 gap-x-8 gap-y-2.5 sm:grid-cols-2">
                    {[["Account", login.enabled ? "Enabled" : "Disabled"], ["Last login", dmyHm(login.last_login) || "Never"], ["Last active", dmyHm(login.last_active) || "—"], ["Roles", (login.roles || []).map((r) => r.role).join(", ") || "—"]].map(([k, v]) => <div key={k}><dt className="text-[11px] text-[var(--color-text-faint)]">{k}</dt><dd className="text-[13px] text-[var(--color-text)]">{v}</dd></div>)}
                  </dl>
                ) : <p className="text-[12px] text-[var(--color-text-muted)]">Login details aren't visible to your account.</p>}
              </section>
            )}

            {byTitle["Sign-in"]?.length > 0 && section("Sign-in", byTitle["Sign-in"])}
            {other.length > 0 && section("Other Details", other)}
            {tables.map((k) => {
              const cols = [...new Set(doc[k].flatMap((r) => Object.keys(r)))].filter((c) => !SKIP.has(c) && doc[k].some((r) => filled(r[c]))).slice(0, 6);
              return (
                <section key={k}>
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{pretty(k)}</h3>
                  <div className="overflow-x-auto rounded-md border border-[var(--color-border)]">
                    <table className="w-full text-left text-[12px]">
                      <thead><tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">{cols.map((c) => <th key={c} className="px-3 py-1.5 font-medium">{pretty(c)}</th>)}</tr></thead>
                      <tbody>{doc[k].map((r, i) => <tr key={r.name || i} className="border-b border-[var(--color-border)] last:border-0">{cols.map((c) => <td key={c} className="px-3 py-1.5 text-[var(--color-text)]">{filled(r[c]) ? show(r[c]) : "—"}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                </section>
              );
            })}
            <EmployeeFiles employee={employee} />
            <p className="text-[11px] text-[var(--color-text-faint)]">Created {dmyHm(doc.creation)} by {doc.owner} · last changed {dmyHm(doc.modified)} by {doc.modified_by}</p>
          </div>
        )}

        {promoting && career && <CareerModal mode="promote" emp={career} onClose={() => setPromoting(false)} onSaved={(msg) => { setPromoting(false); notify({ tone: "success", title: msg }); q.reload(); onChanged?.(); }} />}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onLogin}><KeyRound size={14} /> {employee.user_id ? "Reset Password" : "Create Login"}</Button>
          <Button onClick={onEdit}><Edit3 size={14} /> Edit Employee</Button>
        </div>
      </div>
    </div>
  );
}

/** A contractor is created here by HR, then the Administrator or a Project Manager assigns them a role under Assignments. */
function ContractorModal({ onClose, onSaved }) {
  const [f, setF] = useState({ name: "", email: "", password: "", company: "", branch: "", joining: new Date().toISOString().slice(0, 10) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await createContractor({ fullName: f.name.trim(), email: f.email.trim(), password: f.password, company: f.company, branch: f.branch, joining: f.joining });
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't create the contractor."));
      setBusy(false);
    }
  }

  return (
    <Modal title="Add Contractor" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Full Name"><input required className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email (Their Login)"><input required type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Temporary Password" hint="They must change it at first sign-in."><input required type="password" autoComplete="new-password" minLength={8} className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <LinkField label="Company" linkDoctype="Company" value={f.company} onChange={(v) => setF({ ...f, company: v })} required frappe={frappe} />
        <LinkField label="Office Location (Optional)" linkDoctype="Branch" value={f.branch} onChange={(v) => setF({ ...f, branch: v })} frappe={frappe} />
        <DateField label="Start Date" value={f.joining} onChange={(v) => setF({ ...f, joining: v })} required />
        <p className="text-[11px] text-[var(--color-text-faint)]">Next, the Administrator or a Project Manager gives them a role on a project under Assignments. They sign in to see only their projects and timesheet.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create Contractor"}</Button></div>
      </form>
    </Modal>
  );
}

/** Documents on the employee's record: what they uploaded (PAN, Aadhaar, bank) and what HR attached. */
function EmployeeFiles({ employee }) {
  const files = useAsync(() => getMyDocuments(employee.name), [employee.name]);
  if (!files.data?.length) return null;
  return (
    <section className="mt-4">
      <h3 className="mb-2 text-[13px] font-semibold text-[var(--color-text)]">Documents</h3>
      <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
        {files.data.map((d) => (
          <li key={d.name} className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]">
            <span className="min-w-0 truncate text-[var(--color-text)]">{d.file_name}</span>
            <a href={d.file_url} target="_blank" rel="noreferrer" className="shrink-0 text-[var(--color-red-hover)] hover:underline">Open</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
