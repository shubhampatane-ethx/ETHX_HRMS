// The full employee profile HR opens from Employees (a row, or ?open= from the app-wide search), laid out as in the
// ETHX Employee Profile Screen Guide: a summary header shown on every section, a section list on the left, and one
// section at a time on the right (Overview, Personal, Employment, Education, Documents, Family, Prior Employment,
// Leave, Compensation, Journey, Separation, Audit).
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ExitModal } from "./Lifecycle";
import { ArrowLeft, Camera, Edit3, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, TrendingUp, Upload, UserCheck, UserX } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { dmy, dmyHm, errMsg, getLeaveApplications, getLeaveBalance, getMyDocuments, money, useAsync } from "../../lib/employeePortal";
import { Button, DateField, LinkField } from "../../components/ui/primitives";
import { TRACKS } from "../../lib/gradeChart";
import { EMP_WORK_MODES, isModeBranch, modeFromBranch, OFFICE_FILTER, officeOf, whereOf, workModeOf } from "../../lib/workMode";
import { Async, Empty, Field, inputCls, Modal, Notice, StatusPill } from "../../components/employee/EmployeeShell";
import { ProfileRecords } from "../../components/employee/ProfileRecords";
import { CareerModal } from "./CareerGrades";
import { standingOf } from "../../lib/careerProgress";
import { assetLabel, assetsHeldBy } from "../../lib/assetTracking";
import { confirmDialog, notify } from "../../components/ui/dialogs";
import { FileList, FilePreview } from "../../components/ui/FileList";

const SECTIONS = [
  ["Profile", [["overview", "Overview"], ["personal", "Personal"], ["employment", "Employment"], ["education", "Education"], ["documents", "Documents"], ["family", "Family & Nominees"], ["prior", "Prior Employment"]]],
  ["Work & History", [["leave", "Leave"], ["compensation", "Compensation"], ["journey", "Journey"], ["separation", "Separation"], ["audit", "Audit"]]],
];
const TITLES = {
  overview: ["Employee Overview", "The employee's summary, work snapshot and what's still missing from their record."],
  personal: ["Personal and Contact Details", "Identity, contact information and addresses, grouped. Identity numbers are masked."],
  employment: ["Official and Employment Details", "The employee's work assignment, reporting line and schedule."],
  education: ["Education and Certifications", "Qualifications and credentials, most recent first."],
  documents: ["Document Vault", "Uploads organised by document type, and what still needs action."],
  family: ["Family, Dependants and Nominees", "Emergency contacts, dependants and family members."],
  prior: ["Previous Employers", "Work history before joining, with prior experience counted once for overlapping periods."],
  leave: ["Leave Balance and Requests", "The employee's current balances, requests and the next action."],
  compensation: ["Salary Structure and Payroll Setup", "The active salary structure, past versions and payroll setup."],
  journey: ["Employee Journey and History", "A dated timeline from joining to the latest approved change."],
  separation: ["Separation and Exit", "The exit request, clearance and handover."],
  audit: ["Audit and Change History", "Who changed what on this employee record, and when."],
};

const TONE = { green: "var(--color-green)", amber: "var(--color-amber)", red: "var(--color-red-hover)", blue: "var(--color-blue, #3b82f6)", muted: "var(--color-text-muted)" };
const Pill = ({ tone = "muted", children }) => <span className="inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${TONE[tone]} 14%, transparent)`, color: TONE[tone] }}>{children}</span>;
const initials = (n) => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const has = (v) => v !== null && v !== undefined && v !== "" && v !== 0 && v !== "0";
const val = (v) => (has(v) ? v : "—");
const date = (v) => (v ? dmy(v) : "—");
const mask = (v) => (has(v) ? `•••• ${String(v).slice(-4)}` : "—");
const yearsSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / (365.25 * 86400000) : null);
function tenure(iso) {
  const y = yearsSince(iso);
  if (y == null || y < 0) return "—";
  const months = Math.floor(y * 12);
  const yy = Math.floor(months / 12), mm = months % 12;
  return [yy && `${yy} year${yy === 1 ? "" : "s"}`, mm && `${mm} month${mm === 1 ? "" : "s"}`].filter(Boolean).join(" ") || "Less than a month";
}

/** A white card with a title, like the guide's "Work snapshot" and "Position and reporting" boxes. */
function Box({ title, action, children, className = "" }) {
  return (
    <section className={`rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 ${className}`}>
      {(title || action) && <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-[15px] font-semibold text-[var(--color-text)]">{title}</h3>{action}</div>}
      {children}
    </section>
  );
}

/** Label-over-value pairs in 2 or 3 columns, with a rule under each, as in the guide. */
function Facts({ items, cols = 3 }) {
  return (
    <dl className={`grid grid-cols-1 gap-x-8 sm:grid-cols-2 ${cols === 3 ? "lg:grid-cols-3" : ""}`}>
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="border-b border-[var(--color-border)] py-2.5">
          <dt className="text-[11.5px] text-[var(--color-text-muted)]">{k}</dt>
          <dd className="mt-0.5 break-words text-[13.5px] font-semibold text-[var(--color-text)]">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({ head, rows, empty }) {
  if (!rows.length) return <p className="py-4 text-[12.5px] text-[var(--color-text-muted)]">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[12.5px]">
        <thead><tr className="bg-[var(--color-surface-2)] text-[11px] font-semibold text-[var(--color-text-muted)]">{head.map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 first:rounded-l-md last:rounded-r-md">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-[var(--color-border)]">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-3 py-2.5 align-middle text-[var(--color-text)] ${j === 0 ? "font-semibold" : ""}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Callout({ tone = "amber", title, children }) {
  return (
    <div className="rounded-xl px-4 py-3" style={{ background: `color-mix(in srgb, ${TONE[tone]} 10%, transparent)` }}>
      <p className="text-[13px] font-semibold" style={{ color: TONE[tone] }}>{title}</p>
      <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{children}</p>
    </div>
  );
}

function Photo({ doc, size = 128, rounded = "rounded-2xl" }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden ${rounded} bg-[var(--color-red-wash)] font-semibold text-[var(--color-red-hover)]`} style={{ width: size, height: size, fontSize: size / 3 }}>
      {doc.image && !failed ? <img src={doc.image} alt="" className="h-full w-full object-cover" onError={() => setFailed(true)} /> : initials(doc.employee_name)}
    </span>
  );
}

/* ------------------------------------ in-place editing ------------------------------------ */

// Small bordered buttons for actions inside a section (Edit, Show, Upload, Manage...), and a quiet destructive one.
const EDIT_LINK = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2.5 text-[12px] font-medium text-[var(--color-text)] transition-colors hover:border-[var(--color-red-deep)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-red)]/40 disabled:opacity-50";
const DANGER_LINK = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2.5 text-[12px] font-medium text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-red-hover)] hover:bg-[var(--color-red-wash)] hover:text-[var(--color-red-hover)] disabled:opacity-50";
const isWeekend = (iso) => { const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number); const wd = new Date(y, m - 1, d).getDay(); return y > 0 && (wd === 0 || wd === 6); };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emailCheck = (v) => (v && !EMAIL.test(v) ? "Enter a valid email address." : "");

/** One input for an EditBox field: text, email, tel, number, date, select, textarea or a link to another record. */
function FieldInput({ x, value, onChange }) {
  if (x.type === "link") return <LinkField label={x.label} linkDoctype={x.link} value={value || ""} onChange={onChange} frappe={frappe} titleField={x.titleField} filters={x.filters} />;
  if (x.type === "date") return <DateField label={x.label} value={value || ""} onChange={onChange} />;
  const control = x.type === "select"
    ? <select className={inputCls} value={value || ""} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{x.options.map((o) => <option key={o}>{o}</option>)}</select>
    : x.type === "textarea"
      ? <textarea rows={3} className={inputCls} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
      : <input className={inputCls} type={x.type === "number" ? "number" : x.type || "text"} min={x.type === "number" ? 0 : undefined} value={value ?? ""} placeholder={x.placeholder} onChange={(e) => onChange(e.target.value)} />;
  return <Field label={x.label}>{control}</Field>;
}

/**
 * A Box with an Edit button: its facts turn into inputs and save straight to the Employee record.
 * fields: [{ name, label, type, options, link, titleField, filters, required, clean(v), check(v, doc) -> message }].
 * Fields the site doesn't have yet (not on the record) are left out.
 */
function EditBox({ title, doc, fields, items, cols = 3, reload, onChanged, extra, note, editTo, children }) {
  const [form, setForm] = useState(null); // null = viewing
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const live = fields.filter((x) => x.name in doc);
  const start = () => { setErr(""); setForm(Object.fromEntries(live.map((x) => [x.name, (x.init ? x.init(doc) : doc[x.name]) ?? ""]))); };
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  async function save(e) {
    e.preventDefault();
    const changes = {};
    for (const x of live) {
      let v = form[x.name];
      if (typeof v === "string") v = v.trim();
      if (x.clean && v) v = x.clean(v);
      if (x.required && (v === "" || v == null)) return setErr(`${x.label} is required.`);
      if (x.type === "number") v = v === "" || v == null ? null : Number(v);
      if (String(v ?? "") !== String(doc[x.name] ?? "")) changes[x.name] = v === "" ? null : v;
    }
    if (!Object.keys(changes).length) return setForm(null);
    if (changes.date_of_joining && isWeekend(changes.date_of_joining)) return setErr("The date of joining can't be a Saturday or Sunday. Choose a working day.");
    setBusy(true); setErr("");
    try {
      for (const x of live) {
        const m = x.check && x.name in changes ? await x.check(changes[x.name], doc) : "";
        if (m) { setErr(m); setBusy(false); return; }
      }
      await frappe.updateDoc("Employee", doc.name, changes);
      notify({ tone: "success", title: `${title} Updated` });
      setForm(null);
      (onChanged || reload)();
    } catch (x) { setErr(errMsg(x, "Couldn't save the changes.")); }
    setBusy(false);
  }
  return (
    <Box title={title} action={form ? null : <div className="flex items-center gap-2">{extra}{editTo ? <Link to={editTo} className={EDIT_LINK}><Pencil size={13} /> Edit</Link> : live.length > 0 && <button type="button" onClick={start} className={EDIT_LINK}><Pencil size={13} /> Edit</button>}</div>}>
      {form ? (
        <form onSubmit={save} className="space-y-3">
          <div className={`grid gap-3 sm:grid-cols-2 ${cols === 3 ? "lg:grid-cols-3" : ""}`}>
            {live.map((x) => <div key={x.name} className={x.type === "textarea" ? "col-span-full" : ""}><FieldInput x={x} value={form[x.name]} onChange={set(x.name)} /></div>)}
          </div>
          {note && <p className="text-[11.5px] text-[var(--color-text-faint)]">{note}</p>}
          {err && <Notice>{err}</Notice>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Changes"}</Button>
          </div>
        </form>
      ) : children ?? <Facts cols={cols} items={items} />}
    </Box>
  );
}

/** The office email is the employee's sign-in: a real login, not already someone else's. */
async function checkLogin(v, doc) {
  if (!v) return "";
  if (!EMAIL.test(v)) return "Enter a valid office email, like name@ethxsoftcon.com.";
  const other = await frappe.getList("Employee", { filters: [["user_id", "=", v], ["name", "!=", doc.name]], fields: ["name", "employee_name"], limit: 1 }).catch(() => []);
  if (other[0]) return `${v} is already the office email of ${other[0].employee_name} (${other[0].name}). Use a different one.`;
  const user = await frappe.getList("User", { filters: [["name", "=", v]], fields: ["name"], limit: 1 }).catch(() => null);
  if (user && !user.length) return `There's no login for ${v} yet. Leave Office Email empty, save, then use Create Login to make it.`;
  return "";
}

/**
 * Office Location (real offices only) and Work Mode. An old work-mode branch ("Remote") opens as the work mode with no
 * office, and saving moves it - but only once the site has the Work Mode field, so nothing is lost before then.
 */
function placeFields(doc) {
  const split = "custom_work_mode" in doc;
  return [
    { name: "branch", label: "Office Location", type: "link", link: "Branch", filters: OFFICE_FILTER, init: split ? officeOf : undefined },
    { name: "custom_work_mode", label: "Work Mode", type: "select", options: EMP_WORK_MODES, init: workModeOf },
  ];
}

/* ------------------------------------ the page ------------------------------------ */

export default function EmployeeProfile({ employee, refreshKey, isAdmin, onBack, onEdit, onLogin, onDelete, onRejoin, onRemove, onChanged }) {
  const [section, setSection] = useState("overview");
  const q = useAsync(async () => {
    const doc = await frappe.getDoc("Employee", employee.name);
    const names = [doc.reports_to].filter(Boolean);
    const people = names.length ? await frappe.getList("Employee", { filters: [["name", "in", names]], fields: ["name", "employee_name"], limit: 0 }).catch(() => []) : [];
    const groups = await frappe.getList("Employee Group Table", { parent: "Employee Group", filters: [["employee", "=", doc.name]], fields: ["parent"], limit: 0 }).then((r) => r.map((x) => x.parent)).catch(() => []);
    const files = await getMyDocuments(doc.name).catch(() => []);
    return { doc, manager: people.find((p) => p.name === doc.reports_to)?.employee_name || doc.reports_to, groups: [...new Set([...groups, doc.custom_employee_group].filter(Boolean))], files };
  }, [employee.name, refreshKey]);
  const doc = q.data?.doc;
  const name = employee.employee_name || employee.name;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"><ArrowLeft size={14} /> Employees</button>
        <span>/</span><span className="text-[var(--color-text)]">Employee Profile</span>
      </div>

      {/* Summary header, shown on every section */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[22px] font-bold text-[var(--color-text)]">{name}</h2>
            <StatusPill status={employee.status} />
            {Number(employee.custom_is_contractor) ? <Pill tone="blue">Contractor</Pill> : null}
          </div>
          <p className="mt-1 text-[13.5px] text-[var(--color-text-muted)]">{[employee.designation, employee.department].filter(Boolean).join("  /  ") || employee.name}</p>
        </div>
        <div className="flex flex-wrap gap-8 border-[var(--color-border)] sm:border-l sm:pl-8">
          <div><p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Work Location</p><p className="mt-1 text-[14px] font-semibold text-[var(--color-text)]">{(doc && whereOf(doc)) || "—"}</p></div>
          <div><p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Joined</p><p className="mt-1 text-[14px] font-semibold text-[var(--color-text)]">{date(employee.date_of_joining)}</p></div>
          <div><p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Company</p><p className="mt-1 text-[14px] font-semibold text-[var(--color-text)]">{employee.company || "—"}</p></div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        {/* Section list */}
        <nav className="h-fit rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 lg:sticky lg:top-4">
          <div className="mb-3 hidden items-center gap-3 px-1 lg:flex">
            {doc ? <Photo doc={doc} size={44} rounded="rounded-xl" /> : <span className="h-11 w-11 rounded-xl bg-[var(--color-surface-2)]" />}
            <div className="min-w-0"><p className="truncate text-[13.5px] font-semibold text-[var(--color-text)]">{name}</p><p className="text-[11.5px] text-[var(--color-text-muted)]">{employee.name}</p></div>
          </div>
          <div className="flex gap-1 overflow-x-auto lg:block">
            {SECTIONS.map(([group, items]) => (
              <div key={group} className="flex gap-1 lg:mb-3 lg:block">
                <p className="mb-1 mt-2 hidden px-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-faint)] lg:block">{group}</p>
                {items.map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setSection(id)} className={`block shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-left text-[13px] transition-colors lg:w-full ${section === id ? "bg-[var(--color-red-wash)] font-semibold text-[var(--color-red-hover)] lg:border-l-[3px] lg:border-[var(--color-red-hover)]" : "text-[var(--color-text)] hover:bg-[var(--color-surface-2)]"}`}>{label}</button>
                ))}
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-bold text-[var(--color-text)]">{TITLES[section][0]}</h2>
              <p className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">{TITLES[section][1]}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isAdmin && employee.status === "Left" && <>
                <Button variant="secondary" onClick={onRejoin}><UserCheck size={14} /> Rejoin</Button>
                <Button variant="secondary" onClick={onRemove}><UserX size={14} /> Remove</Button>
              </>}
              <Button variant="secondary" onClick={onLogin}><KeyRound size={14} /> {employee.user_id ? "Reset Password" : "Create Login"}</Button>
              <Button variant="secondary" onClick={onDelete} title="Delete Employee"><Trash2 size={14} /> Delete</Button>
              <Button onClick={onEdit}><Edit3 size={14} /> Edit Profile</Button>
            </div>
          </div>

          {q.loading && !doc && <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-10 text-center text-[13px] text-[var(--color-text-muted)]">Loading the profile…</div>}
          {q.error && <Notice>{errMsg(q.error, "Couldn't load this employee.")}</Notice>}
          {doc && (
            <>
              {section === "overview" && <Overview data={q.data} reload={q.reload} onChanged={onChanged} />}
              {section === "personal" && <Personal doc={doc} reload={q.reload} onChanged={onChanged} />}
              {section === "employment" && <Employment data={q.data} reload={q.reload} onChanged={onChanged} />}
              {["education", "family", "prior"].includes(section) && <Records doc={doc} section={section} reload={q.reload} onChanged={onChanged} who={name} />}
              {section === "documents" && <Documents data={q.data} reload={q.reload} />}
              {section === "leave" && <Leave doc={doc} />}
              {section === "compensation" && <Compensation doc={doc} reload={q.reload} onChanged={onChanged} />}
              {section === "journey" && <Journey doc={doc} reload={q.reload} onChanged={onChanged} />}
              {section === "separation" && <Separation doc={doc} reload={q.reload} onChanged={onChanged} />}
              {section === "audit" && <Audit doc={doc} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------ overview ------------------------------------ */

function checklistOf(doc, files) {
  const file = (re) => files.some((f) => re.test(f.file_name || ""));
  const rows = [
    ["Employment Record", doc.department && doc.designation && doc.date_of_joining ? "Complete" : "Incomplete"],
    ["Personal Details", doc.date_of_birth && doc.cell_number && doc.current_address ? "Complete" : "Incomplete"],
    ["Emergency Contact", doc.person_to_be_contacted && doc.emergency_phone_number ? "Complete" : (doc.custom_family_members || []).some((m) => Number(m.emergency_contact)) ? "Complete" : "Missing"],
    ["PAN", doc.custom_pan_number ? (file(/pan/i) ? "Verified" : "Pending Review") : "Missing"],
    ["Aadhaar / Identity Proof", doc.custom_aadhaar_number ? (file(/aadha?ar|identity/i) ? "Verified" : "Pending Review") : "Missing"],
    ["Bank Details", doc.bank_ac_no ? "Complete" : "Missing"],
    ["Portal Login", doc.user_id ? "Complete" : "Missing"],
  ];
  return rows;
}
const CHECK_TONE = { Complete: "green", Verified: "green", "Pending Review": "amber", Incomplete: "amber", Missing: "red" };

function Overview({ data, reload, onChanged }) {
  const { doc, manager, files } = data;
  const [promoting, setPromoting] = useState(false);
  const career = useAsync(() => standingOf(doc).catch(() => null), [doc.name, doc.modified]);
  const checks = checklistOf(doc, files);
  const done = checks.filter(([, s]) => ["Complete", "Verified"].includes(s)).length;
  const c = career.data;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <Box>
          <PhotoEditor doc={doc} reload={reload} onChanged={onChanged} />
          <h3 className="mt-4 text-[20px] font-bold text-[var(--color-text)]">{doc.employee_name}</h3>
          <p className="mt-0.5 text-[13.5px] text-[var(--color-text-muted)]">{doc.designation || "No designation"}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {doc.employment_type && <Pill tone="green">{doc.employment_type}</Pill>}
            {doc.grade && <Pill tone="blue">Grade {doc.grade}</Pill>}
            {doc.custom_career_track && <Pill>{doc.custom_career_track}</Pill>}
          </div>
          <div className="mt-4 border-t border-[var(--color-border)] pt-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Work Email</p>
            <p className="mt-1 break-all text-[13.5px] font-semibold text-[var(--color-text)]">{doc.company_email || doc.user_id || "—"}</p>
            {doc.cell_number && <><p className="mt-3 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Mobile</p><p className="mt-1 text-[13.5px] font-semibold text-[var(--color-text)]">{doc.cell_number}</p></>}
          </div>
        </Box>
        <div className="space-y-4">
          <EditBox title="Work Snapshot" doc={doc} reload={reload} onChanged={onChanged} cols={2} fields={[
            { name: "employee_number", label: "Employee Code" },
            { name: "department", label: "Department", type: "link", link: "Department", required: true },
            { name: "reports_to", label: "Reporting Manager", type: "link", link: "Employee", titleField: "employee_name", filters: [["status", "=", "Active"], ["name", "!=", doc.name]] },
            ...placeFields(doc),
            { name: "date_of_joining", label: "Date Joined", type: "date", required: true },
            { name: "status", label: "Employment Status", type: "select", options: ["Active", "Inactive", "Suspended", "Left"], required: true },
          ]} items={[["Employee ID", doc.employee_number ? `${doc.name} · ${doc.employee_number}` : doc.name], ["Department", val(doc.department)], ["Reporting Manager", val(manager)], ["Office Location", val(officeOf(doc))], ["Work Mode", val(workModeOf(doc))], ["Date Joined", date(doc.date_of_joining)], ["Employment Status", val(doc.status)]]} />
          <Box title="Profile Checklist" action={<span className="text-[12px] text-[var(--color-text-muted)]">{done} of {checks.length} complete</span>}>
            <ul className="divide-y divide-[var(--color-border)]">
              {checks.map(([k, s]) => <li key={k} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px] text-[var(--color-text)]"><span>{k}</span><Pill tone={CHECK_TONE[s]}>{s}</Pill></li>)}
            </ul>
          </Box>
        </div>
      </div>
      {c && doc.status === "Active" && !Number(doc.custom_is_contractor) && (
        <Box title="Career">
          <Facts cols={2} items={[["Grade", c.grade || "Not set"], ["Career Track", c.track || (c.suggestedTrack ? `${c.suggestedTrack} (suggested)` : "Not set")], ["Time in Grade", c.grade ? `${c.inGrade == null ? "—" : c.inGrade < 1 ? `${Math.round(c.inGrade * 12)} months` : `${c.inGrade.toFixed(1)} years`}${c.lastPromotion ? ` (since ${dmy(c.lastPromotion)})` : " (since joining)"}` : "—"], ["Next Grade", c.next ? `${c.next}${c.target ? ` · ${c.target.titles.join(" / ")}` : ""}` : c.onLadder ? "Highest grade" : "—"]]} />
          {c.due ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-2.5" style={{ background: "color-mix(in srgb, var(--color-green) 10%, transparent)" }}>
              <p className="text-[12.5px] text-[var(--color-text)]"><b className="text-[var(--color-green)]">Due for promotion.</b> The minimum for {c.grade} is {c.minYears} year{c.minYears === 1 ? "" : "s"}.</p>
              <Button onClick={() => setPromoting(true)}><TrendingUp size={14} /> Promote to {c.next}</Button>
            </div>
          ) : c.next && c.dueFrom ? <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">Due for promotion from {dmy(c.dueFrom)}.</p> : null}
        </Box>
      )}
      {promoting && c && <CareerModal mode="promote" emp={c} onClose={() => setPromoting(false)} onSaved={(msg) => { setPromoting(false); notify({ tone: "success", title: msg }); reload(); onChanged?.(); }} />}
    </div>
  );
}

function PhotoEditor({ doc, reload, onChanged }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  async function upload(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) return notify({ tone: "error", title: "Choose an Image", message: "The photo must be a JPG, PNG or WebP image." });
    if (file.size > 5 * 1024 * 1024) return notify({ tone: "error", title: "Photo Too Large", message: "Choose an image under 5 MB." });
    setBusy(true);
    try {
      const f = await frappe.uploadFile(file, { doctype: "Employee", docname: doc.name, isPrivate: false, allowDuplicate: true });
      await frappe.updateDoc("Employee", doc.name, { image: f.file_url });
      notify({ tone: "success", title: "Photo Updated" });
      reload(); onChanged?.();
    } catch (x) { notify({ tone: "error", title: "Couldn't Upload the Photo", message: errMsg(x) }); }
    setBusy(false);
  }
  async function remove() {
    if (!(await confirmDialog({ title: "Remove Photo", message: `Remove ${doc.employee_name}'s photo?`, confirmLabel: "Remove", danger: true }))) return;
    setBusy(true);
    try { await frappe.updateDoc("Employee", doc.name, { image: null }); reload(); onChanged?.(); }
    catch (x) { notify({ tone: "error", title: "Couldn't Remove the Photo", message: errMsg(x) }); }
    setBusy(false);
  }
  return (
    <div>
      <Photo doc={doc} />
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="mt-3 flex items-center gap-2">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className={EDIT_LINK}><Camera size={13} /> {busy ? "Working…" : doc.image ? "Replace Photo" : "Upload Photo"}</button>
        {doc.image && !busy && <button type="button" onClick={remove} className={DANGER_LINK}><Trash2 size={13} /> Remove</button>}
      </div>
    </div>
  );
}

/* ------------------------------------ personal ------------------------------------ */

const EMERGENCY_FIELDS = [
  { name: "person_to_be_contacted", label: "Name" },
  { name: "relation", label: "Relation" },
  { name: "emergency_phone_number", label: "Phone", type: "tel" },
];

function Personal({ doc, reload, onChanged }) {
  const [reveal, setReveal] = useState(false);
  const age = yearsSince(doc.date_of_birth);
  const same = doc.current_address && doc.permanent_address && doc.current_address.trim() === doc.permanent_address.trim();
  const fam = (doc.custom_family_members || []).filter((m) => Number(m.emergency_contact));
  const edit = { doc, reload, onChanged };
  return (
    <div className="space-y-4">
      <EditBox title="Identity" {...edit} note="The full name is built from the first, middle and last name." fields={[
        { name: "salutation", label: "Salutation", type: "link", link: "Salutation" },
        { name: "first_name", label: "First Name", required: true },
        { name: "middle_name", label: "Middle Name" },
        { name: "last_name", label: "Last Name" },
        { name: "gender", label: "Gender", type: "link", link: "Gender", required: true },
        { name: "date_of_birth", label: "Date of Birth", type: "date", required: true, check: (v) => (v && v > new Date().toISOString().slice(0, 10) ? "The date of birth can't be in the future." : "") },
        { name: "blood_group", label: "Blood Group", type: "select", options: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] },
        { name: "marital_status", label: "Marital Status", type: "select", options: ["Single", "Married", "Divorced", "Widowed"] },
      ]} items={[["First Name", val(doc.first_name)], ["Middle Name", val(doc.middle_name)], ["Last Name", val(doc.last_name)], ["Full Name", val(doc.employee_name)], ["Gender", val(doc.gender)], ["Date of Birth", doc.date_of_birth ? `${dmy(doc.date_of_birth)}${age ? ` (${Math.floor(age)} yrs)` : ""}` : "—"], ["Blood Group", val(doc.blood_group)], ["Marital Status", val(doc.marital_status)], doc.salutation && ["Salutation", doc.salutation]]} />
      <EditBox title="Identity Numbers" {...edit} extra={<button type="button" onClick={() => setReveal(!reveal)} className={EDIT_LINK}>{reveal ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Show</>}</button>} fields={[
        { name: "custom_pan_number", label: "PAN Number", placeholder: "ABCDE1234F", clean: (v) => v.toUpperCase().replace(/\s/g, ""), check: (v) => (v && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? "A PAN is 10 characters, like ABCDE1234F." : "") },
        { name: "custom_aadhaar_number", label: "Aadhaar Number", placeholder: "12 digits", clean: (v) => v.replace(/\s/g, ""), check: (v) => (v && !/^\d{12}$/.test(v) ? "An Aadhaar number is 12 digits." : "") },
        { name: "passport_number", label: "Passport Number", clean: (v) => v.toUpperCase() },
        { name: "valid_upto", label: "Passport Valid Until", type: "date" },
        { name: "place_of_issue", label: "Place of Issue" },
      ]} items={[["PAN Number", reveal ? val(doc.custom_pan_number) : mask(doc.custom_pan_number)], ["Aadhaar Number", reveal ? val(doc.custom_aadhaar_number) : mask(doc.custom_aadhaar_number)], ["Passport Number", reveal ? val(doc.passport_number) : mask(doc.passport_number)], doc.passport_number && ["Passport Valid Until", date(doc.valid_upto)], doc.passport_number && ["Place of Issue", val(doc.place_of_issue)]]} />
      <EditBox title="Contact" {...edit} fields={[
        { name: "cell_number", label: "Mobile Number", type: "tel", check: (v) => (v && !/^\+?[\d\s-]{7,15}$/.test(v) ? "Enter a valid mobile number." : "") },
        { name: "personal_email", label: "Personal Email", type: "email", clean: (v) => v.toLowerCase(), check: emailCheck },
        { name: "company_email", label: "Company Email", type: "email", clean: (v) => v.toLowerCase(), check: emailCheck },
      ]} items={[["Mobile Number", val(doc.cell_number)], ["Personal Email", val(doc.personal_email)], ["Company Email", val(doc.company_email)]]} />
      <EditBox title="Address" {...edit} fields={[
        { name: "current_address", label: "Current Address", type: "textarea" },
        { name: "permanent_address", label: "Permanent Address", type: "textarea" },
      ]}>
        <div className="grid gap-4 md:grid-cols-2">
          <div><p className="text-[11.5px] text-[var(--color-text-muted)]">Current Address</p><p className="mt-1 whitespace-pre-line text-[13.5px] font-semibold text-[var(--color-text)]">{val(doc.current_address)}</p></div>
          <div><p className="text-[11.5px] text-[var(--color-text-muted)]">Permanent Address {same && <Pill tone="green">Same as Current</Pill>}</p><p className="mt-1 whitespace-pre-line text-[13.5px] font-semibold text-[var(--color-text)]">{val(doc.permanent_address)}</p></div>
        </div>
      </EditBox>
      <EditBox title="Emergency Contact" {...edit} fields={EMERGENCY_FIELDS}>
        <Facts items={[["Name", val(doc.person_to_be_contacted)], ["Relation", val(doc.relation)], ["Phone", val(doc.emergency_phone_number)]]} />
        {fam.length > 0 && <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">Also marked as emergency contacts: {fam.map((m) => `${m.member_name} (${m.relationship}${m.phone ? `, ${m.phone}` : ""})`).join("; ")}</p>}
      </EditBox>
      <EditBox title="Health Insurance" {...edit} fields={[
        { name: "health_insurance_provider", label: "Provider", type: "link", link: "Employee Health Insurance" },
        { name: "health_insurance_no", label: "Policy Number" },
      ]} items={[["Provider", val(doc.health_insurance_provider)], ["Policy Number", val(doc.health_insurance_no)]]} />
      <InsuranceDocs doc={doc} reload={reload} onChanged={onChanged} />
    </div>
  );
}

const INSURANCE_SLOTS = [["custom_insurance_card", "Insurance card"], ["custom_insurance_policy", "Policy document"]];

/** HR attaches the insurance card and the policy document. They're private; the employee sees them under Benefits & Insurance. */
function InsuranceDocs({ doc, reload, onChanged }) {
  const [busy, setBusy] = useState("");
  async function attach(field, file) {
    setBusy(field);
    try {
      const r = await frappe.uploadFiles([file], { doctype: "Employee", docname: doc.name, isPrivate: true });
      if (!r.ok.length) throw new Error(r.failed[0]?.error?.message || "The file couldn't be attached.");
      await frappe.updateDoc("Employee", doc.name, { [field]: r.ok[0].file_url });
      notify({ tone: "success", title: "Insurance Document Saved", message: `${file.name} is now shown to ${doc.employee_name || "the employee"}.` });
      (onChanged || reload)?.();
    } catch (e) {
      notify({ tone: "error", title: "Not Attached", message: errMsg(e, "The file couldn't be attached.") });
    }
    setBusy("");
  }
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-[var(--color-border)] p-4">
      <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Insurance documents</p>
      <p className="text-[12px] text-[var(--color-text-muted)]">Private: HR and the employee can open them. A new file replaces the old one.</p>
      {INSURANCE_SLOTS.map(([field, label]) => (
        <div key={field} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <span className="text-[var(--color-text)]">
            {label}: {doc[field] ? <a href={doc[field]} target="_blank" rel="noreferrer" className="text-[var(--color-red-hover)] hover:underline">open</a> : <span className="text-[var(--color-text-faint)]">not attached</span>}
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--color-border)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-2)]">
            <Upload size={12} /> {busy === field ? "Attaching…" : doc[field] ? "Replace" : "Attach"}
            <input type="file" className="hidden" disabled={Boolean(busy)} accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) attach(field, f); }} />
          </label>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------ employment ------------------------------------ */

function Employment({ data, reload, onChanged }) {
  const { doc, manager, groups } = data;
  const edit = { doc, reload, onChanged };
  const user = { type: "link", link: "User", filters: [["enabled", "=", 1], ["user_type", "=", "System User"]] };
  const probation = doc.custom_probation_status
    ? `${doc.custom_probation_status}${doc.custom_confirmed_on ? ` ${dmy(doc.custom_confirmed_on)}` : doc.custom_probation_end ? ` · ends ${dmy(doc.custom_probation_end)}` : ""}`
    : doc.final_confirmation_date ? `Confirmed ${dmy(doc.final_confirmation_date)}` : doc.scheduled_confirmation_date ? `Due ${dmy(doc.scheduled_confirmation_date)}` : "—";
  return (
    <div className="space-y-4">
      <EditBox title="Position and Reporting" {...edit} note="Changing a grade here doesn't record a promotion. Use Promote on the Overview for that." fields={[
        { name: "company", label: "Entity", type: "link", link: "Company", required: true },
        { name: "date_of_joining", label: "Joining Date", type: "date", required: true },
        { name: "department", label: "Department", type: "link", link: "Department", required: true },
        { name: "designation", label: "Designation", type: "link", link: "Designation", required: true },
        { name: "reports_to", label: "Reporting Manager", type: "link", link: "Employee", titleField: "employee_name", filters: [["status", "=", "Active"], ["name", "!=", doc.name]] },
        { name: "grade", label: "Grade", type: "link", link: "Employee Grade" },
        { name: "custom_career_track", label: "Career Track", type: "select", options: TRACKS },
        ...placeFields(doc),
        { name: "employment_type", label: "Employment Type", type: "link", link: "Employment Type" },
        { name: "payroll_cost_center", label: "Cost Centre", type: "link", link: "Cost Center" },
      ]} items={[["Employee ID", doc.name], ["Entity", val(doc.company)], ["Joining Date", date(doc.date_of_joining)], ["Department", val(doc.department)], ["Designation", val(doc.designation)], ["Reporting Manager", val(manager)], ["Grade", val(doc.grade)], ["Career Track", val(doc.custom_career_track)], ["Office Location", val(officeOf(doc))], ["Work Mode", val(workModeOf(doc))], ["Employment Type", val(doc.employment_type)], ["Cost Centre", val(doc.payroll_cost_center)], ["Tenure", tenure(doc.date_of_joining)]]} />
      <EditBox title="Work Policies" {...edit} fields={[
        { name: "default_shift", label: "Shift", type: "link", link: "Shift Type" },
        { name: "holiday_list", label: "Holiday List", type: "link", link: "Holiday List" },
        { name: "notice_number_of_days", label: "Notice Period (Days)", type: "number" },
        { name: "scheduled_confirmation_date", label: "Confirmation Due", type: "date" },
        { name: "final_confirmation_date", label: "Confirmed On", type: "date" },
        { name: "contract_end_date", label: "Contract End", type: "date" },
        { name: "date_of_retirement", label: "Retirement Date", type: "date" },
        { name: "company_email", label: "Work Email", type: "email", clean: (v) => v.toLowerCase(), check: emailCheck },
        { name: "attendance_device_id", label: "Attendance ID" },
        { name: "employee_number", label: "Employee Code" },
      ]} items={[["Shift", val(doc.default_shift)], ["Holiday List", val(doc.holiday_list)], ["Notice Period", has(doc.notice_number_of_days) ? `${doc.notice_number_of_days} days` : "—"], ["Probation / Confirmation", probation], ["Contract End", date(doc.contract_end_date)], ["Retirement Date", date(doc.date_of_retirement)], ["Work Email", val(doc.company_email)], ["Attendance ID", val(doc.attendance_device_id)], ["Employee Code", val(doc.employee_number)]]} />
      <EditBox title="Approvers and Groups" {...edit} fields={[
        { name: "leave_approver", label: "Leave Approver", ...user },
        { name: "expense_approver", label: "Expense Approver", ...user },
        { name: "shift_request_approver", label: "Shift Approver", ...user },
        { name: "custom_employee_group", label: "Employee Group", type: "link", link: "Employee Group" },
        { name: "user_id", label: "Office Email (Login)", type: "email", placeholder: "name@ethxsoftcon.com", clean: (v) => v.toLowerCase(), check: checkLogin },
      ]} items={[["Leave Approver", val(doc.leave_approver)], ["Expense Approver", val(doc.expense_approver)], ["Shift Approver", val(doc.shift_request_approver)], ["Employee Groups", groups.join(", ") || "—"], ["Office Email (Login)", val(doc.user_id)]]} />
    </div>
  );
}

/* ------------------------------ education, family, prior ------------------------------ */

const ONLY = { education: "education", family: "custom_family_members", prior: "external_work_history" };
function Records({ doc, section, reload, onChanged, who }) {
  const records = { custom_family_members: doc.custom_family_members || [], education: doc.education || [], external_work_history: doc.external_work_history || [], available: "custom_family_members" in doc };
  async function save(table, rows) { await frappe.updateDoc("Employee", doc.name, { [table]: rows }); reload(); }
  return (
    <div className="space-y-4">
      {section === "family" && (
        <EditBox title="Emergency Contact" doc={doc} reload={reload} onChanged={onChanged} fields={EMERGENCY_FIELDS} items={[["Name", val(doc.person_to_be_contacted)], ["Relation", val(doc.relation)], ["Phone", val(doc.emergency_phone_number)]]} />
      )}
      <ProfileRecords records={records} onSave={save} hrView who={who} only={ONLY[section]} />
    </div>
  );
}

/* ------------------------------------ documents ------------------------------------ */

const DOC_TYPES = [
  ["Identity Proof (Aadhaar)", "Required", /aadha?ar|identity/i, "custom_aadhaar_number"],
  ["PAN Card", "Required", /\bpan\b|pan[\s_-]?card/i, "custom_pan_number"],
  ["Address Proof", "Required", /address/i],
  ["Résumé", "Required", /resume|résumé|\brsum\b|\bcv\b/i],
  ["Appointment / Offer Letter", "Required", /appointment|offer/i],
  ["Experience / Relieving Letter", "If Applicable", /experience|relieving/i],
  ["Previous Payslips", "If Applicable", /payslip|salary[\s_-]?slip/i],
  ["Bank Proof", "If Applicable", /bank|cheque|passbook/i, "bank_ac_no"],
  ["Passport", "If Applicable", /passport/i, "passport_number"],
  ["Driving Licence", "If Applicable", /driving|licen[cs]e/i],
];

function Documents({ data, reload }) {
  const { doc, files } = data;
  const [uploading, setUploading] = useState(null); // null, or the document type to upload
  const [viewing, setViewing] = useState(null);
  // Deletes without asking (FileList asks first); the checklist row asks in removeFile.
  async function dropFile(f) {
    await frappe.deleteDoc("File", f.name);
    if (doc.image && doc.image === f.file_url) await frappe.updateDoc("Employee", doc.name, { image: null }).catch(() => {});
    notify({ tone: "success", title: "Document Deleted", message: f.file_name });
    reload();
  }
  async function removeFile(f) {
    if (!(await confirmDialog({ title: "Delete Document", message: `Delete ${f.file_name} from ${doc.employee_name}'s file? It can't be recovered.`, confirmLabel: "Delete", danger: true }))) return;
    try { await dropFile(f); } catch (x) { notify({ tone: "error", title: "Couldn't Delete the Document", message: errMsg(x) }); }
  }
  const rows = DOC_TYPES.map(([label, req, re, field]) => {
    const matched = files.filter((f) => re.test(f.file_name || ""));
    const status = matched.length ? "Uploaded" : field && doc[field] ? "Number Only" : "Not Uploaded";
    return { label, req, matched, status };
  });
  const missing = rows.filter((r) => r.req === "Required" && r.status !== "Uploaded");
  const tone = { Uploaded: "green", "Number Only": "amber", "Not Uploaded": "muted" };
  return (
    <div className="space-y-4">
      <Box title="Employee File Checklist" action={<Button onClick={() => setUploading(DOC_TYPES[0][0])}><Upload size={14} /> Upload Document</Button>}>
        <Table head={["Document", "Requirement", "Versions", "Latest Upload", "Status", ""]} empty="" rows={rows.map((r) => [
          r.label, r.req, r.matched.length ? `v${r.matched.length}` : "—",
          r.matched[0] ? <button type="button" onClick={() => setViewing(r.matched[0])} className="text-[var(--color-red-hover)] hover:underline">{dmy(r.matched[0].creation)}</button> : "—",
          <Pill tone={tone[r.status]}>{r.status}</Pill>,
          <span className="flex items-center gap-2 whitespace-nowrap">
            <button type="button" onClick={() => setUploading(r.label)} className={EDIT_LINK}><Upload size={13} /> {r.matched.length ? "Replace" : "Upload"}</button>
            {r.matched[0] && <button type="button" onClick={() => removeFile(r.matched[0])} title="Delete the Latest Upload" className={DANGER_LINK}><Trash2 size={13} /> Delete</button>}
          </span>,
        ])} />
      </Box>
      {missing.length > 0 && <Callout title="Needs Action">{missing.map((r) => r.label).join(", ")} {missing.length === 1 ? "is" : "are"} still missing. Use Upload on the row to add it.</Callout>}
      <Box title={`All Files (${files.length})`}>
        <FileList files={files} inUse={doc.image} onDelete={dropFile} empty="No files are attached to this employee yet." />
      </Box>
      {viewing && <FilePreview file={viewing} onClose={() => setViewing(null)} />}
      {uploading && <UploadModal doc={doc} initialType={uploading} replacing={rows.find((r) => r.label === uploading)?.matched[0]} onClose={() => setUploading(null)} onDone={() => { setUploading(null); reload(); }} />}
    </div>
  );
}

function UploadModal({ doc, initialType, replacing, onClose, onDone }) {
  const [type, setType] = useState(initialType || DOC_TYPES[0][0]);
  const [file, setFile] = useState(null);
  // Replacing: the new file is the latest version; the old one can be deleted at the same time.
  const [dropOld, setDropOld] = useState(Boolean(replacing));
  const old = type === initialType ? replacing : null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!file) return setErr("Choose a file to upload.");
    if (file.size > 10 * 1024 * 1024) return setErr("The file must be under 10 MB.");
    setBusy(true); setErr("");
    try {
      // The type goes in the file name, so the checklist can match it.
      const named = new File([file], `${type.replace(/[^\p{L}\p{N}\s()-]/gu, " ").replace(/\s+/g, " ").trim()} - ${file.name}`, { type: file.type });
      await frappe.uploadFile(named, { doctype: "Employee", docname: doc.name, isPrivate: true });
      if (old && dropOld) await frappe.deleteDoc("File", old.name).catch(() => {});
      notify({ tone: "success", title: old && dropOld ? "Document Replaced" : "Document Uploaded", message: `${type} added to ${doc.employee_name}'s file.` });
      onDone();
    } catch (x) { setErr(errMsg(x, "Couldn't upload the document.")); setBusy(false); }
  }
  return (
    <Modal title={`Upload Document · ${doc.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Document Type"><select className={inputCls} value={type} onChange={(e) => setType(e.target.value)}>{DOC_TYPES.map(([l]) => <option key={l}>{l}</option>)}</select></Field>
        <Field label="File" hint="PDF, image or Word file, up to 10 MB. Stored privately: only HR and the employee can open it."><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
        {old && <label className="flex items-center gap-2 text-[12.5px] text-[var(--color-text)]"><input type="checkbox" checked={dropOld} onChange={(e) => setDropOld(e.target.checked)} /> Delete the current file ({old.file_name}) after uploading</label>}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Uploading…" : "Upload"}</Button></div>
      </form>
    </Modal>
  );
}

/* ------------------------------------ leave ------------------------------------ */

function Leave({ doc }) {
  const data = useAsync(async () => {
    const [balances, apps] = await Promise.all([getLeaveBalance(doc.name).catch(() => []), getLeaveApplications(doc.name, 50).catch(() => [])]);
    return { balances, apps };
  }, [doc.name]);
  return (
    <Async state={data}>
      {({ balances, apps }) => {
        const pending = apps.filter((a) => a.status === "Open" && Number(a.docstatus) === 0);
        const pendingDays = pending.reduce((n, a) => n + (Number(a.total_leave_days) || 0), 0);
        return (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {balances.slice(0, 3).map((b) => <div key={b.leave_type} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3"><p className="text-[12px] text-[var(--color-text-muted)]">{b.leave_type} Available</p><p className="mt-1 text-[22px] font-bold text-[var(--color-text)]">{b.remaining} day{b.remaining === 1 ? "" : "s"}</p><p className="text-[11px] text-[var(--color-text-faint)]">{b.total} allocated · {b.taken} used</p></div>)}
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3"><p className="text-[12px] text-[var(--color-text-muted)]">Leave Awaiting Approval</p><p className="mt-1 text-[22px] font-bold text-[var(--color-text)]">{pendingDays} day{pendingDays === 1 ? "" : "s"}</p><p className="text-[11px] text-[var(--color-text-faint)]">{pending.length} request{pending.length === 1 ? "" : "s"}</p></div>
            </div>
            {balances.length > 0 && (
              <Box title="Balances">
                <Table head={["Leave Type", "Entitlement", "Used", "Pending", "Available"]} empty="" rows={balances.map((b) => [b.leave_type, b.total, b.taken, b.pending, <b>{b.remaining}</b>])} />
              </Box>
            )}
            <Box title="Request History" action={<Link to="/hr/leave" className={EDIT_LINK}><Pencil size={13} /> Manage Leave</Link>}>
              <Table head={["Request", "Type", "Dates", "Duration", "Approver", "Status"]} empty="No leave requests yet." rows={apps.map((a) => [
                a.name, a.leave_type, a.from_date === a.to_date ? dmy(a.from_date) : `${dmy(a.from_date)} – ${dmy(a.to_date)}`,
                `${Number(a.total_leave_days) || 0} day${Number(a.total_leave_days) === 1 ? "" : "s"}${Number(a.half_day) ? " (half)" : ""}`,
                a.leave_approver_name || a.leave_approver || "—", <StatusPill status={Number(a.docstatus) === 0 && a.status === "Open" ? "Pending" : a.status} />,
              ])} />
            </Box>
            {pending[0] && <Callout tone="green" title="Approval Owner">{pending[0].name} is with {pending[0].leave_approver_name || pending[0].leave_approver || "the leave approver"}. Balances and attendance update when it's approved.</Callout>}
            {!balances.length && <p className="text-[12px] text-[var(--color-text-muted)]">No leave is allocated to {doc.employee_name} for this period. Allocate leave from Time & Leave › Leave.</p>}
          </div>
        );
      }}
    </Async>
  );
}

/* ------------------------------------ compensation ------------------------------------ */

function Compensation({ doc, reload, onChanged }) {
  const [reveal, setReveal] = useState(false);
  const edit = { doc, reload, onChanged };
  const data = useAsync(() => frappe.getList("Salary Structure Assignment", { filters: [["employee", "=", doc.name], ["docstatus", "<", 2]], fields: ["name", "salary_structure", "from_date", "base", "variable", "currency", "docstatus"], orderBy: "from_date desc", limit: 0 }).catch((e) => (e?.response?.status === 403 ? null : [])), [doc.name]);
  const cur = doc.salary_currency || "INR";
  return (
    <div className="space-y-4">
      <EditBox title="Pay Summary" {...edit} fields={[
        { name: "ctc", label: "Current CTC (Annual)", type: "number" },
        { name: "salary_currency", label: "Currency", type: "link", link: "Currency" },
        { name: "salary_mode", label: "Salary Mode", type: "select", options: ["Bank", "Cash", "Cheque"] },
        { name: "payroll_cost_center", label: "Payroll Cost Centre", type: "link", link: "Cost Center" },
      ]} items={[["Current CTC (Annual)", has(doc.ctc) ? money(doc.ctc, cur) : "—"], ["Monthly (CTC ÷ 12)", has(doc.ctc) ? money(doc.ctc / 12, cur) : "—"], ["Currency", cur], ["Salary Mode", val(doc.salary_mode)], ["Payroll Cost Centre", val(doc.payroll_cost_center)], ["Grade", val(doc.grade)]]} />
      <EditBox title="Bank and Statutory Setup" {...edit} extra={<button type="button" onClick={() => setReveal(!reveal)} className={EDIT_LINK}>{reveal ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Show</>}</button>} fields={[
        { name: "bank_name", label: "Bank" },
        { name: "bank_ac_no", label: "Account Number", clean: (v) => v.replace(/\s/g, ""), check: (v) => (v && !/^[A-Za-z0-9]{6,34}$/.test(v) ? "Enter the account number without spaces or symbols." : "") },
        { name: "custom_ifsc_code", label: "IFSC Code", placeholder: "ABCD0123456", clean: (v) => v.toUpperCase(), check: (v) => (v && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v) ? "An IFSC code is 11 characters, like ABCD0123456." : "") },
        { name: "iban", label: "IBAN", clean: (v) => v.toUpperCase().replace(/\s/g, "") },
        { name: "custom_pan_number", label: "PAN", placeholder: "ABCDE1234F", clean: (v) => v.toUpperCase().replace(/\s/g, ""), check: (v) => (v && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? "A PAN is 10 characters, like ABCDE1234F." : "") },
      ]} items={[["Bank", val(doc.bank_name)], ["Account Number", reveal ? val(doc.bank_ac_no) : mask(doc.bank_ac_no)], ["IFSC / IBAN", reveal ? val(doc.iban || doc.custom_ifsc_code) : mask(doc.iban || doc.custom_ifsc_code)], ["PAN", reveal ? val(doc.custom_pan_number) : mask(doc.custom_pan_number)], ["Bank Details", doc.bank_ac_no ? <Pill tone="green">Recorded</Pill> : <Pill tone="red">Missing</Pill>], ["PAN Status", doc.custom_pan_number ? <Pill tone="green">Recorded</Pill> : <Pill tone="red">Missing</Pill>]]} />
      <Box title="Salary Structure History" action={<Link to="/hr/payroll" className={EDIT_LINK}><Pencil size={13} /> Manage in Payroll</Link>}>
        {data.loading ? <p className="text-[12.5px] text-[var(--color-text-muted)]">Loading…</p> : data.data === null ? <p className="text-[12.5px] text-[var(--color-text-muted)]">Your account can't see salary structures. Payroll or the Administrator can.</p> : (
          <Table head={["Effective From", "Structure", "Base", "Variable", "Status"]} empty="No salary structure has been assigned yet. Assign one from Expenses & Payroll › Payroll." rows={data.data.map((s, i) => [
            dmy(s.from_date), s.salary_structure, money(s.base, s.currency || cur), has(s.variable) ? money(s.variable, s.currency || cur) : "—",
            Number(s.docstatus) === 0 ? <Pill tone="amber">Draft</Pill> : i === data.data.findIndex((x) => Number(x.docstatus) === 1) ? <Pill tone="green">Active</Pill> : <Pill>Superseded</Pill>,
          ])} />
        )}
      </Box>
    </div>
  );
}

/* ------------------------------------ journey ------------------------------------ */

const KIND_TONE = { Joining: "blue", Employment: "green", Career: "blue", Transfer: "amber", Pay: "green", Exit: "red", Recognition: "green", Training: "blue", Other: "muted" };
const EVENT_KINDS = ["Employment", "Career", "Transfer", "Pay", "Recognition", "Training", "Exit", "Other"];
/** Events HR added by hand (and the joining position, id "joining"), kept on the Employee record as JSON. */
const journeyOf = (doc) => { try { const v = JSON.parse(doc.custom_journey_events || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
// The position at joining: these employee fields.
const POSITION = [["designation", "Designation", "Designation"], ["department", "Department", "Department"], ["branch", "Office Location", "Branch"], ["custom_work_mode", "Work Mode", null], ["employment_type", "Employment Type", "Employment Type"], ["grade", "Grade", "Employee Grade"]];
// Fields a promotion or transfer row can change, and the record each one links to.
const LINK_OF = { designation: "Designation", department: "Department", grade: "Employee Grade", branch: "Branch", employment_type: "Employment Type", reports_to: "Employee", company: "Company", holiday_list: "Holiday List", default_shift: "Shift Type", payroll_cost_center: "Cost Center" };
// Approved records: the date field, the table of changes, and the words for them.
const RECORD = {
  "Employee Promotion": { date: "promotion_date", table: "promotion_details", noun: "promotion" },
  "Employee Transfer": { date: "transfer_date", table: "transfer_details", noun: "transfer" },
  "Salary Structure Assignment": { date: "from_date", noun: "salary assignment" },
};

function Journey({ doc, reload, onChanged }) {
  const [kind, setKind] = useState("");
  const [editing, setEditing] = useState(null); // { event } or { event: null } for a new one
  const ready = "custom_journey_events" in doc;
  const data = useAsync(async () => {
    const list = (dt, fields, df) => frappe.getList(dt, { filters: [["employee", "=", doc.name], ["docstatus", "=", 1]], fields, orderBy: `${df} desc`, limit: 20 }).catch(() => []);
    const [promos, transfers, pay, exits] = await Promise.all([
      list("Employee Promotion", ["name", "promotion_date"], "promotion_date"),
      list("Employee Transfer", ["name", "transfer_date", "new_company", "company"], "transfer_date"),
      list("Salary Structure Assignment", ["name", "from_date", "salary_structure", "base", "currency"], "from_date"),
      frappe.getList("Employee Separation", { filters: [["employee", "=", doc.name], ["docstatus", "<", 2]], fields: ["name", "boarding_begins_on", "resignation_letter_date", "creation"], limit: 5 }).catch(() => []),
    ]);
    const detail = async (dt, name, table) => (await frappe.getDoc(dt, name).catch(() => null))?.[table] || [];
    const moves = []; // promotions and transfers, with their rows
    const events = [];
    for (const p of promos) {
      const rows = await detail("Employee Promotion", p.name, "promotion_details");
      moves.push({ date: p.promotion_date, rows });
      events.push({ date: p.promotion_date, kind: "Career", title: "Promotion", text: rows.map((r) => `${r.property}: ${r.current} → ${r.new}`).join("; ") || p.name, ref: p.name, refDt: "Employee Promotion" });
    }
    for (const t of transfers) {
      const rows = await detail("Employee Transfer", t.name, "transfer_details");
      moves.push({ date: t.transfer_date, rows });
      events.push({ date: t.transfer_date, kind: "Transfer", title: t.new_company && t.new_company !== t.company ? `Transferred to ${t.new_company}` : "Transfer", text: rows.map((r) => `${r.property}: ${r.current} → ${r.new}`).join("; ") || t.name, ref: t.name, refDt: "Employee Transfer" });
    }
    // Position at joining: what HR recorded, else each field's value before its first change, else today's value.
    const saved = journeyOf(doc).find((m) => m.id === "joining") || {};
    const first = {};
    for (const m of [...moves].sort((a, b) => String(a.date).localeCompare(String(b.date)))) for (const r of m.rows) if (r.fieldname && !(r.fieldname in first)) first[r.fieldname] = r.current;
    const pos = Object.fromEntries(POSITION.map(([f]) => [f, saved[f] ?? first[f] ?? (f === "custom_work_mode" ? workModeOf(doc) : f === "branch" ? officeOf(doc) : doc[f]) ?? ""]));
    // A work mode kept as a branch ("Remote") is read as the work mode.
    if ("custom_work_mode" in doc && isModeBranch(pos.branch)) { pos.custom_work_mode = pos.custom_work_mode || modeFromBranch(pos.branch); pos.branch = ""; }
    events.push({ date: doc.date_of_joining, kind: "Joining", title: `Joined ${doc.company}`, text: [pos.designation, pos.department, pos.branch, pos.custom_work_mode].filter(Boolean).join(", "), edit: "joining", pos, moved: moves.length > 0 });
    if (doc.custom_confirmed_on || doc.final_confirmation_date) events.push({ date: doc.custom_confirmed_on || doc.final_confirmation_date, kind: "Employment", title: "Probation Confirmed", text: "Employment confirmed after probation", edit: "confirm" });
    for (const s of pay) events.push({ date: s.from_date, kind: "Pay", title: "Salary Structure Assigned", text: `${s.salary_structure}${has(s.base) ? ` · base ${money(s.base, s.currency || "INR")}` : ""}`, ref: s.name, refDt: "Salary Structure Assignment" });
    for (const x of exits) events.push({ date: x.resignation_letter_date || x.boarding_begins_on || String(x.creation).slice(0, 10), kind: "Exit", title: "Exit Started", text: `Separation ${x.name}`, ref: x.name, lifecycle: true });
    if (doc.relieving_date) events.push({ date: doc.relieving_date, kind: "Exit", title: "Last Working Day", text: doc.reason_for_leaving || "Relieved", edit: "exit" });
    for (const m of journeyOf(doc)) if (m.id !== "joining") events.push({ ...m, manual: true });
    return events.filter((e) => e.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [doc.name, doc.modified]);

  const done = (msg) => { setEditing(null); notify({ tone: "success", title: msg }); (onChanged || reload)(); data.reload(); };
  async function remove(e) {
    if (!(await confirmDialog({ title: "Delete Event", message: `Delete "${e.title}" (${dmy(e.date)}) from ${doc.employee_name}'s journey?`, confirmLabel: "Delete", danger: true }))) return;
    try {
      await frappe.updateDoc("Employee", doc.name, { custom_journey_events: JSON.stringify(journeyOf(doc).filter((m) => m.id !== e.id)) });
      done("Event Deleted");
    } catch (x) { notify({ tone: "error", title: "Couldn't Delete the Event", message: errMsg(x) }); }
  }
  const add = () => (ready ? setEditing({ event: null }) : notify({ tone: "error", title: "Not Set Up Yet", message: "Journey events are added the next time the Administrator signs in (or uses Apply Again in ERPNext Setup)." }));

  return (
    <Async state={data}>
      {(events) => {
        const kinds = [...new Set(events.map((e) => e.kind))];
        const shown = events.filter((e) => !kind || e.kind === kind);
        return (
          <Box title="Employee Timeline" action={
            <div className="flex items-center gap-2">
              <select aria-label="Event Type" className="h-8 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2.5 text-[12px] text-[var(--color-text)]" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All Event Types</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select>
              <Button size="sm" onClick={add}><Plus size={14} /> Add Event</Button>
            </div>
          }>
            {shown.length === 0 ? <Empty text="No events yet." /> : (
              <ol className="relative mt-2">
                {shown.map((e, i) => (
                  <li key={e.id || `${e.kind}-${e.ref || ""}-${i}`} className="grid grid-cols-[100px_20px_minmax(0,1fr)] gap-3 pb-6 last:pb-0 sm:grid-cols-[120px_20px_minmax(0,1fr)_auto]">
                    <span className="pt-0.5 text-[13px] font-semibold text-[var(--color-text-muted)]">{dmy(e.date)}</span>
                    <span className="relative flex justify-center">
                      <span className="z-10 mt-1.5 h-3 w-3 rounded-full bg-[var(--color-red-hover)]" />
                      {i < shown.length - 1 && <span className="absolute top-3 h-[calc(100%+12px)] w-px bg-[var(--color-border-strong)]" />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><p className="text-[14.5px] font-semibold text-[var(--color-text)]">{e.title}</p><Pill tone={KIND_TONE[e.kind]}>{e.kind}</Pill></div>
                      {e.text && <p className="mt-0.5 whitespace-pre-line text-[12.5px] text-[var(--color-text-muted)]">{e.text}</p>}
                    </div>
                    <span className="col-start-3 flex flex-wrap items-start gap-2 sm:col-start-auto">
                      {e.lifecycle
                        ? <Link to="/hr/lifecycle" className={EDIT_LINK}><Pencil size={13} /> Edit in Lifecycle</Link>
                        : <Button size="sm" variant="secondary" onClick={() => setEditing({ event: e })}><Pencil size={13} /> Edit</Button>}
                      {e.manual && <Button size="sm" variant="danger" onClick={() => remove(e)} title="Delete Event"><Trash2 size={13} /> Delete</Button>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {editing && (editing.event?.refDt
              ? <RecordModal doc={doc} event={editing.event} onClose={() => setEditing(null)} onDone={done} />
              : <EventModal doc={doc} event={editing.event} ready={ready} onClose={() => setEditing(null)} onDone={done} />)}
          </Box>
        );
      }}
    </Async>
  );
}

const MODAL_ACTIONS = "flex justify-end gap-2 border-t border-[var(--color-border)] pt-3";

/** Edit a journey event: joining (date and position), confirmation, last working day, or an event HR added. */
function EventModal({ doc, event, ready, onClose, onDone }) {
  const mode = event?.edit || "manual";
  const [f, setF] = useState(() => (
    mode === "joining" ? { date: doc.date_of_joining || "", ...event.pos }
      : mode === "confirm" ? { date: doc.final_confirmation_date || doc.custom_confirmed_on || "" }
        : mode === "exit" ? { date: doc.relieving_date || "", text: doc.reason_for_leaving || "" }
          : { date: event?.date || "", kind: event?.kind || "Employment", title: event?.title || "", text: event?.text || "" }
  ));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }));
  async function submit(e) {
    e.preventDefault();
    if (!f.date) return setErr("Choose the date.");
    if (mode === "manual" && !f.title.trim()) return setErr("Give the event a title.");
    if (mode === "joining" && isWeekend(f.date)) return setErr("The date of joining can't be a Saturday or Sunday. Choose a working day.");
    if (mode === "joining" && !f.designation) return setErr("Choose the designation at joining.");
    if (mode === "exit" && doc.date_of_joining && f.date < doc.date_of_joining) return setErr("The last working day can't be before the joining date.");
    let changes;
    if (mode === "joining") {
      changes = { date_of_joining: f.date };
      const pos = Object.fromEntries(POSITION.map(([k]) => [k, f[k] || ""]));
      const changed = POSITION.some(([k]) => (pos[k] || "") !== (event.pos[k] || ""));
      if (changed && !event.moved) {
        // No promotion or transfer since joining: the position at joining is today's position.
        for (const [k] of POSITION) if (k in doc) changes[k] = pos[k] || null;
      } else if (changed) {
        // Later promotions changed the position: keep the joining position as part of the journey.
        if (!ready) return setErr("The joining position can be saved after the Administrator next signs in (Journey events aren't set up yet). The date can be saved now: put the position back to save only the date.");
        changes.custom_journey_events = JSON.stringify([...journeyOf(doc).filter((m) => m.id !== "joining"), { id: "joining", ...pos }]);
      }
    } else if (mode === "confirm") changes = "custom_confirmed_on" in doc && doc.custom_confirmed_on ? { custom_confirmed_on: f.date } : { final_confirmation_date: f.date };
    else if (mode === "exit") changes = { relieving_date: f.date, reason_for_leaving: f.text.trim() || null };
    else {
      const row = { id: event?.id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, date: f.date, kind: f.kind, title: f.title.trim(), text: f.text.trim() };
      const list = journeyOf(doc);
      changes = { custom_journey_events: JSON.stringify(event ? list.map((m) => (m.id === event.id ? row : m)) : [...list, row]) };
    }
    setBusy(true); setErr("");
    try {
      await frappe.updateDoc("Employee", doc.name, changes);
      onDone(event ? "Event Updated" : "Event Added");
    } catch (x) { setErr(errMsg(x, "Couldn't save the event.")); setBusy(false); }
  }
  const title = mode === "joining" ? "Edit Joining" : mode === "confirm" ? "Edit Confirmation" : mode === "exit" ? "Edit Last Working Day" : event ? "Edit Event" : "Add Event";
  return (
    <Modal title={`${title} · ${doc.employee_name}`} onClose={onClose} wide={mode === "joining"}>
      <form onSubmit={submit} className="space-y-3">
        <DateField label={mode === "joining" ? "Date of Joining" : mode === "exit" ? "Last Working Day" : "Date"} value={f.date} onChange={set("date")} required />
        {mode === "joining" && <>
          <p className="pt-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Position at Joining</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {POSITION.filter(([k]) => k in doc).map(([k, label, link]) => (link
              ? <LinkField key={k} label={label} linkDoctype={link} value={f[k] || ""} onChange={set(k)} frappe={frappe} filters={k === "branch" ? OFFICE_FILTER : undefined} />
              : <Field key={k} label={label}><select className={inputCls} value={f[k] || ""} onChange={set(k)}><option value="">—</option>{EMP_WORK_MODES.map((m) => <option key={m}>{m}</option>)}</select></Field>))}
          </div>
          <p className="text-[11.5px] text-[var(--color-text-faint)]">{event.moved ? "Promotions or transfers changed the position since joining, so this only corrects the journey. Today's position is on the Employment section." : "No promotion or transfer since joining, so this is also the employee's current position."} The joining date is used for tenure, leave and payroll.</p>
        </>}
        {mode === "manual" && <>
          <Field label="Event Type"><select className={inputCls} value={f.kind} onChange={set("kind")}>{EVENT_KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Title"><input className={inputCls} value={f.title} onChange={set("title")} placeholder="e.g. Employee of the Quarter, Moved to Project Atlas" /></Field>
        </>}
        {(mode === "manual" || mode === "exit") && <Field label={mode === "exit" ? "Reason for Leaving" : "Details (Optional)"}><textarea rows={3} className={inputCls} value={f.text} onChange={set("text")} /></Field>}
        {err && <Notice>{err}</Notice>}
        <div className={MODAL_ACTIONS}><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Changes"}</Button></div>
      </form>
    </Modal>
  );
}

/**
 * Edit an approved promotion, transfer or salary assignment. ERPNext doesn't change approved records in place, so
 * saving cancels the original (kept in the history as Cancelled) and approves the corrected copy in its place.
 */
function RecordModal({ doc, event, onClose, onDone }) {
  const spec = RECORD[event.refDt];
  const original = useAsync(() => frappe.getDoc(event.refDt, event.ref), [event.refDt, event.ref]);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const o = original.data;
  if (o && !f) {
    setF({ date: o[spec.date] || "", rows: (spec.table ? o[spec.table] || [] : []).map((r) => ({ property: r.property, fieldname: r.fieldname, current: r.current ?? "", new: r.new ?? "" })), base: o.base ?? "", variable: o.variable ?? "" });
  }
  const setRow = (i, k) => (v) => setF((x) => ({ ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, [k]: v?.target ? v.target.value : v } : r)) }));
  async function submit(e) {
    e.preventDefault();
    if (!f.date) return setErr("Choose the date.");
    if (f.date < (doc.date_of_joining || "")) return setErr("The date can't be before the employee joined.");
    if (f.rows.some((r) => !String(r.new).trim())) return setErr("Every change needs its new value.");
    if (spec.date === "from_date" && !(Number(f.base) > 0)) return setErr("Enter the base pay.");
    setBusy(true); setErr("");
    let cancelled = false;
    try {
      await frappe.cancelDoc(event.refDt, event.ref);
      cancelled = true;
      const copy = Object.fromEntries(Object.entries(o).filter(([k, v]) => !["name", "docstatus", "creation", "modified", "modified_by", "owner", "idx", "amended_from", "_user_tags", "_comments", "_assign", "_liked_by"].includes(k) && !Array.isArray(v)));
      copy.amended_from = event.ref;
      copy[spec.date] = f.date;
      if (spec.table) copy[spec.table] = f.rows.map((r) => ({ property: r.property, fieldname: r.fieldname, current: r.current, new: String(r.new).trim() }));
      if (spec.date === "from_date") { copy.base = Number(f.base); copy.variable = f.variable === "" ? 0 : Number(f.variable); }
      const saved = await frappe.createDoc(event.refDt, copy);
      await frappe.submitDoc({ ...saved, doctype: event.refDt });
      onDone(`${spec.noun[0].toUpperCase()}${spec.noun.slice(1)} Corrected`);
    } catch (x) {
      setErr(cancelled ? `${event.ref} was cancelled, but the corrected ${spec.noun} couldn't be approved: ${errMsg(x)} Record it again from ${spec.noun === "salary assignment" ? "Payroll" : spec.noun === "transfer" ? "Lifecycle" : "Career & Grades"}.` : errMsg(x, `Couldn't change this ${spec.noun}.`));
      setBusy(false);
    }
  }
  return (
    <Modal title={`Edit ${event.title} · ${doc.employee_name}`} onClose={onClose} wide>
      {original.loading || !f ? <p className="py-6 text-center text-[13px] text-[var(--color-text-muted)]">{original.error ? errMsg(original.error, "Couldn't open this record.") : "Loading…"}</p> : (
        <form onSubmit={submit} className="space-y-3">
          <DateField label={spec.date === "from_date" ? "Effective From" : `${spec.noun[0].toUpperCase()}${spec.noun.slice(1)} Date`} value={f.date} onChange={(v) => setF({ ...f, date: v })} required />
          {f.rows.length > 0 && (
            <div className="space-y-2">
              <p className="pt-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">Changes</p>
              {f.rows.map((r, i) => (
                <div key={i} className="grid items-end gap-3 rounded-lg border border-[var(--color-border)] p-3 sm:grid-cols-[140px_1fr_1fr]">
                  <p className="pb-2 text-[13px] font-semibold text-[var(--color-text)]">{r.property}</p>
                  {LINK_OF[r.fieldname]
                    ? <><LinkField label="From" linkDoctype={LINK_OF[r.fieldname]} value={r.current} onChange={setRow(i, "current")} frappe={frappe} /><LinkField label="To" linkDoctype={LINK_OF[r.fieldname]} value={r.new} onChange={setRow(i, "new")} frappe={frappe} /></>
                    : <><Field label="From"><input className={inputCls} value={r.current} onChange={setRow(i, "current")} /></Field><Field label="To"><input className={inputCls} value={r.new} onChange={setRow(i, "new")} /></Field></>}
                </div>
              ))}
            </div>
          )}
          {spec.date === "from_date" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`Base (${o.currency || "INR"})`}><input type="number" min="0" className={inputCls} value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} /></Field>
              <Field label={`Variable (${o.currency || "INR"})`}><input type="number" min="0" className={inputCls} value={f.variable} onChange={(e) => setF({ ...f, variable: e.target.value })} /></Field>
            </div>
          )}
          <p className="text-[11.5px] text-[var(--color-text-faint)]">This {spec.noun} is approved. Saving cancels {event.ref} (kept in the history as Cancelled) and approves the corrected one in its place, updating the employee record.</p>
          {err && <Notice>{err}</Notice>}
          <div className={MODAL_ACTIONS}><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Correction"}</Button></div>
        </form>
      )}
    </Modal>
  );
}

/* ------------------------------------ separation ------------------------------------ */

function Separation({ doc, reload, onChanged }) {
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState("");
  const data = useAsync(async () => {
    const exits = await frappe.getList("Employee Separation", { filters: [["employee", "=", doc.name], ["docstatus", "<", 2]], fields: ["name", "boarding_status", "resignation_letter_date", "boarding_begins_on", "docstatus", "creation"], orderBy: "creation desc", limit: 5 }).catch(() => []);
    const tasks = exits[0] ? ((await frappe.getDoc("Employee Separation", exits[0].name).catch(() => null))?.activities || []) : [];
    const assets = await assetsHeldBy(doc.name).catch(() => []);
    return { exits, tasks, assets };
  }, [doc.name]);
  return (
    <Async state={data}>
      {({ exits, tasks, assets }) => {
        const ex = exits[0];
        return (
          <div className="space-y-4">
            <EditBox title="Exit Request" doc={doc} reload={reload} onChanged={onChanged}
              extra={ex ? null : <Button size="sm" onClick={() => setStarting(true)}>Start Exit</Button>}
              editTo={ex ? `/hr/exits/${encodeURIComponent(ex.name)}` : undefined}
              note="Setting a last working day doesn't mark the employee as Left. Change the status on the Overview when they've gone."
              fields={[
                { name: "resignation_letter_date", label: "Resignation Date", type: "date" },
                { name: "notice_number_of_days", label: "Notice Period (Days)", type: "number" },
                { name: "relieving_date", label: "Last Working Day", type: "date", check: (v) => (v && doc.date_of_joining && v < doc.date_of_joining ? "The last working day can't be before the joining date." : "") },
                { name: "reason_for_leaving", label: "Reason", type: "textarea" },
              ]}>
              {!ex && !doc.relieving_date ? <p className="text-[12.5px] text-[var(--color-text-muted)]">No exit is in progress for {doc.employee_name}. Start one from Lifecycle › Exits, or use Edit to record the dates here.</p> : (
                <Facts items={[["Exit Record", ex ? ex.name : "—"], ["Status", ex ? <StatusPill status={ex.boarding_status || (Number(ex.docstatus) === 1 ? "Submitted" : "Draft")} /> : val(doc.status)], ["Resignation Date", date(ex?.resignation_letter_date || doc.resignation_letter_date)], ["Notice Period", has(doc.notice_number_of_days) ? `${doc.notice_number_of_days} days` : "—"], ["Last Working Day", date(doc.relieving_date)], ["Reason", val(doc.reason_for_leaving)]]} />
              )}
            </EditBox>
            {tasks.length > 0 && (
              <Box title="Clearance Tasks">
                <Table head={["Task", "Owner", "Due", "Status"]} empty="" rows={tasks.map((t) => [t.activity_name, t.user || t.role || "—", date(t.begin_on), <Pill tone={t.task ? "amber" : "muted"}>{t.task ? "Task Created" : "Not Started"}</Pill>])} />
              </Box>
            )}
            {note && <Notice tone="info">{note}</Notice>}
            {starting && <ExitModal employee={doc.name} onClose={() => setStarting(false)} onSaved={(warning) => { setStarting(false); setNote(warning || "Exit started. Open the exit case to work through it."); data.reload(); reload?.(); onChanged?.(); }} />}
            <Box title={`Assets to Return (${assets.length})`}>
              <Table head={["Asset", "Where", "Since"]} empty={`No company assets are with ${doc.employee_name}.`} rows={assets.map((a) => [assetLabel(a), a.location || "—", date(a.custom_assigned_on)])} />
            </Box>
            <Box title="Access">
              <Facts cols={2} items={[["Portal Login", doc.user_id || "No login"], ["Employment Status", val(doc.status)]]} />
            </Box>
          </div>
        );
      }}
    </Async>
  );
}

/* ------------------------------------ audit ------------------------------------ */

const SENSITIVE = /pan|aadhaar|bank_ac|iban|passport|ctc|password/i;
const pretty = (k) => k.replace(/^custom_/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const shown = (k, v) => (v === null || v === undefined || v === "" ? "empty" : SENSITIVE.test(k) ? "•••• (restricted)" : String(v).replace(/<[^>]*>/g, " ").slice(0, 80));

function Audit({ doc }) {
  const [field, setField] = useState("");
  const data = useAsync(() => frappe.getList("Version", { filters: [["ref_doctype", "=", "Employee"], ["docname", "=", doc.name]], fields: ["name", "data", "owner", "creation"], orderBy: "creation desc", limit: 200 }).catch((e) => (e?.response?.status === 403 ? null : [])), [doc.name, doc.modified]);
  const rows = useMemo(() => (data.data || []).flatMap((v) => {
    let d; try { d = JSON.parse(v.data || "{}"); } catch { d = {}; }
    const changes = (d.changed || []).map(([k, a, b]) => ({ k, text: `${pretty(k)}: ${shown(k, a)} → ${shown(k, b)}` }));
    const tables = ["added", "removed", "row_changed"].flatMap((t) => (d[t] || []).map((r) => ({ k: r[0], text: `${pretty(r[0])}: row ${t === "added" ? "added" : t === "removed" ? "removed" : "changed"}` })));
    return [...changes, ...tables].map((c) => ({ ...c, when: v.creation, who: v.owner }));
  }), [data.data]);
  const sections = [...new Set(rows.map((r) => pretty(r.k)))].sort();
  const list = rows.filter((r) => !field || pretty(r.k) === field);
  return (
    <div className="space-y-4">
      <Box title="Change History" action={sections.length > 0 && <select aria-label="Field" className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-1 text-[12px] text-[var(--color-text)]" value={field} onChange={(e) => setField(e.target.value)}><option value="">All Fields</option>{sections.map((s) => <option key={s}>{s}</option>)}</select>}>
        {data.loading ? <p className="text-[12.5px] text-[var(--color-text-muted)]">Loading…</p> : data.data === null ? <p className="text-[12.5px] text-[var(--color-text-muted)]">Your account can't see the change history. The Administrator can.</p> : (
          <Table head={["When", "Changed By", "Change"]} empty="No changes recorded since this employee was created." rows={list.map((r) => [dmyHm(r.when), r.who, <span className="font-normal">{r.text}</span>])} />
        )}
      </Box>
      <p className="text-[11.5px] text-[var(--color-text-faint)]">Created {dmyHm(doc.creation)} by {doc.owner} · last changed {dmyHm(doc.modified)} by {doc.modified_by}. Identity, bank and pay values are masked.</p>
    </div>
  );
}

