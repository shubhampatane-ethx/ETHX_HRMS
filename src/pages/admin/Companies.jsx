// Admin › Modules & People: the super admin's page for the client chosen in the sidebar - the one place a company is picked.
// The super admin adds companies, decides which HRMS 360 modules each one has and which approval steps of each cycle it
// follows (every step is on - the HRMS flow - unless left out for that company), and assigns the people who run it
// (admins, HR and Project Managers are tied to their company with an ERPNext "Company" user permission), and sets its
// office hours (lib/officeHours.js) and offer letter templates. Only the Administrator account can open it (permissions/pageAccess.js).
import { useMemo, useState } from "react";
import { Boxes, Building2, ClipboardList, Clock, FileText, GitBranch, KeyRound, ShieldCheck, UserCog, UserPlus, Users } from "lucide-react";
import { MODULE_ICONS } from "../../components/layout/navSections";
import { frappe } from "../../lib/api/frappeClient";
import { Button } from "../../components/ui/primitives";
import { Async, Empty, Field, inputCls, Modal, Notice, PageHeader, Panel } from "../../components/employee/EmployeeShell";
import { confirmDialog, notify } from "../../components/ui/dialogs";
import { errMsg, useAsync } from "../../lib/employeePortal";
import { MODULE_SETTINGS, MODULES, PRODUCT_NAME, STEP_PREFIX, STEPS, stepsOff, SUPER_ADMIN } from "../../lib/modules";
import { clearStepsCache } from "../../lib/steps";
import { useClientScope } from "../../lib/clientScope";
import { setUserCompany } from "./Users";
import { listLetterTemplates } from "../../lib/offerLetter";
import { LetterTemplatesModal } from "../hr/recruitment/OfferLetter";
import { checkHours, clearMyHours, hoursOf, OFFICE_DEFAULTS, saveOfficeHours, toClock, toMinutes } from "../../lib/officeHours";

const ROLE_LABELS = [["System Manager", "Admin"], ["HR Manager", "HR Manager"], ["HR User", "HR User"], ["Projects Manager", "Project Manager"]];
const STAFF_ROLES = ROLE_LABELS.map(([r]) => r);
const parse = (raw) => String(raw || "").split(",").map((x) => x.trim()).filter((id) => MODULES.some((m) => m.id === id));
const missing = (e) => e?.response?.status === 404 || /DoesNotExist|not found/i.test(String(e?.response?.data?.exc_type || e?.response?.data?.exception || ""));

async function load(client) {
  const [company, employees, users, roles, tied, defaults] = await Promise.all([
    frappe.getDoc("Company", client),
    frappe.getList("Employee", { filters: [["company", "=", client], ["status", "=", "Active"]], fields: ["name", "employee_name", "user_id"], limit: 0 }),
    frappe.getList("User", { filters: [["enabled", "=", 1], ["user_type", "=", "System User"]], fields: ["name", "full_name"], orderBy: "full_name asc", limit: 0 }).catch(() => []),
    frappe.getList("Has Role", { parent: "User", filters: [["parenttype", "=", "User"], ["role", "in", STAFF_ROLES]], fields: ["parent", "role"], limit: 0 }).catch(() => []),
    frappe.getList("User Permission", { filters: [["allow", "=", "Company"]], fields: ["user", "for_value"], limit: 0 }).catch(() => []),
    frappe.getDoc("Global Defaults", "Global Defaults").catch(() => null),
  ]);
  // Office hours are fields on the Company, added the next time the Administrator signs in (setup).
  const officeReady = await frappe.getList("Custom Field", { filters: [["dt", "=", "Company"], ["fieldname", "=", "custom_office_start"]], fields: ["name"], limit: 1 }).then((r) => r.length > 0).catch(() => false);

  let modulesReady = true;
  let record = null;
  try {
    const rows = await frappe.getList(MODULE_SETTINGS, { filters: [["name", "=", client]], fields: ["name", "disabled_modules"], limit: 1 });
    record = rows[0] || null;
  } catch (e) {
    if (!missing(e)) throw e;
    modulesReady = false;
  }

  const tiedTo = Object.fromEntries(tied.map((p) => [p.user, p.for_value]));
  const empUsers = new Set(employees.map((e) => e.user_id).filter(Boolean));
  const isDefault = defaults?.default_company === client;
  // People who run this company: staff roles, tied to it - or, untied, its employees (or anyone, for the default company).
  const belongs = (u) => (tiedTo[u] ? tiedTo[u] === client : empUsers.has(u) || isDefault);
  const rolesOf = {};
  for (const r of roles) (rolesOf[r.parent] ||= []).push(r.role);
  const staff = users
    .filter((u) => u.name !== SUPER_ADMIN && rolesOf[u.name] && belongs(u.name))
    .map((u) => ({ user: u.name, name: u.full_name || u.name, roles: rolesOf[u.name], tied: tiedTo[u.name] === client }));

  return {
    company,
    isDefault,
    modulesReady,
    officeReady,
    hasRecord: Boolean(record),
    off: parse(record?.disabled_modules),
    stepsOff: stepsOff(record?.disabled_modules),
    employees: employees.length,
    logins: empUsers.size,
    staff,
    // Accounts that can be assigned here: everyone not already tied to this company.
    assignable: users.filter((u) => u.name !== SUPER_ADMIN && tiedTo[u.name] !== client).map((u) => ({ ...u, current: tiedTo[u.name] || "" })),
  };
}

export default function Companies() {
  const client = useClientScope();
  const data = useAsync(() => (client ? load(client) : Promise.resolve(null)), [client]);
  const [assigning, setAssigning] = useState(false);

  return (
    <div className="space-y-5">
      <PageHeader icon={Building2} title="Modules & People" subtitle={`Which parts of ${PRODUCT_NAME} the client has, and who runs it. Choose or add the client in the sidebar.`} />
      {!client ? (
        <Panel><Empty icon={Building2} text="Choose a client under Viewing Client in the sidebar, or add the first one with + Add there." /></Panel>
      ) : (
        <Async state={data}>
          {(d) => d && <CompanyView d={d} reload={data.reload} onAssign={() => setAssigning(true)} />}
        </Async>
      )}
      {assigning && data.data && <AssignUser company={client} people={data.data.assignable} onClose={() => setAssigning(false)} onDone={() => { setAssigning(false); data.reload(); }} />}
    </div>
  );
}

function CompanyView({ d, reload, onAssign }) {
  const { company } = d;
  const [draft, setDraft] = useState(null); // Set of switched-off module ids while editing
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const off = useMemo(() => draft || new Set(d.off), [draft, d.off]);
  const changed = Boolean(draft) && (draft.size !== d.off.length || [...draft].some((id) => !d.off.includes(id)));
  const count = (label) => d.staff.filter((p) => roleLabel(p.roles) === label).length;

  const toggle = (id) => {
    setMsg(null);
    const next = new Set(off);
    if (next.has(id)) next.delete(id); else next.add(id);
    setDraft(next);
  };

  // Modules and left-out steps share one saved list ("recruitment,step:job_requisition").
  async function store(modulesOff, steps) {
    const value = [...MODULES.filter((m) => modulesOff.has(m.id)).map((m) => m.id), ...STEPS.filter((s) => steps.has(s.id)).map((s) => STEP_PREFIX + s.id)].join(",");
    if (d.hasRecord) await frappe.updateDoc(MODULE_SETTINGS, company.name, { disabled_modules: value });
    else await frappe.createDoc(MODULE_SETTINGS, { company: company.name, disabled_modules: value });
    clearStepsCache();
  }

  async function saveModules() {
    const on = MODULES.filter((m) => !off.has(m.id)).map((m) => m.label);
    const gone = MODULES.filter((m) => off.has(m.id)).map((m) => m.label);
    if (!(await confirmDialog({ title: "Save Modules", message: `${company.name} - ${on.length ? `Included: ${on.join(", ")}.` : "No modules - only the base (dashboards, employees, profiles) stays."}${gone.length ? ` Switched off for this company's people: ${gone.join(", ")}.` : ""} They see the change the next time they open or refresh the app.`, confirmLabel: "Save" }))) return;
    setBusy(true);
    setMsg(null);
    try {
      await store(off, new Set(d.stepsOff));
      setDraft(null);
      setMsg({ ok: true, text: "Modules saved. This company's people see the change on their next refresh." });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e, "Couldn't save the modules.") });
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-[17px] font-semibold text-[var(--color-text)]">{company.company_name || company.name}</h2>
        {d.isDefault && <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] text-[var(--color-text-muted)]">Default Company</span>}
        <span className="text-[12px] text-[var(--color-text-muted)]">{[company.abbr, company.country, company.default_currency].filter(Boolean).join(" · ")}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Tile icon={Users} label="Active Employees" value={d.employees} />
        <Tile icon={KeyRound} label="With a Login" value={d.logins} />
        <Tile icon={ShieldCheck} label="Admins" value={count("Admin")} />
        <Tile icon={UserCog} label="HR Team" value={count("HR Manager") + count("HR User")} />
        <Tile icon={ClipboardList} label="Project Managers" value={count("Project Manager")} />
      </div>

      {msg && <Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Modules" hint="What this company's people can use. You always see every module."
          action={d.modulesReady && <Button onClick={saveModules} disabled={busy || !changed}>{busy ? "Saving…" : "Save Modules"}</Button>}>
          {!d.modulesReady ? (
            <Notice>Modules aren't set up on this site yet. Use <b>Apply Again</b> on Admin › Roles &amp; Permissions. Until then every company has every module.</Notice>
          ) : (
            <div className="space-y-2">
              {MODULES.map((m) => {
                const Icon = MODULE_ICONS[m.id] || Boxes;
                const on = !off.has(m.id);
                return (
                  <button key={m.id} type="button" onClick={() => toggle(m.id)} aria-pressed={on} title={m.hint}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${on ? "border-[var(--color-red-deep)]" : "border-[var(--color-border)] opacity-70 hover:opacity-100"}`}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: on ? "var(--color-red-wash)" : "var(--color-surface-2)", color: on ? "var(--color-red-hover)" : "var(--color-text-muted)" }}><Icon size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-[var(--color-text)]">{m.label}</span>
                      <span className="block truncate text-[11.5px] text-[var(--color-text-muted)]">{m.hint}</span>
                    </span>
                    <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${on ? "bg-[var(--color-red)]" : "bg-[var(--color-border-strong)]"}`}><span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : "translate-x-0.5"}`} /></span>
                  </button>
                );
              })}
              <p className="pt-1 text-[11.5px] text-[var(--color-text-faint)]">Always included: dashboards, employees and profiles, organisation setup and the admin pages.</p>
            </div>
          )}
        </Panel>

        <Panel title="Who Runs This Company" hint="Admins, HR and Project Managers assigned here. They only see this company's records."
          action={<Button variant="secondary" onClick={onAssign}><UserPlus size={14} className="mr-1 inline" />Assign User</Button>}>
          {!d.staff.length ? (
            <Empty icon={ShieldCheck} text="No one assigned yet. Use Assign User, or create HR users and Project Managers under Users." />
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {d.staff.map((p) => (
                <li key={p.user} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-[var(--color-text)]">{p.name}</span>
                    <span className="block truncate text-[11.5px] text-[var(--color-text-muted)]">{p.user}{p.tied ? "" : " · not assigned yet - sees every company"}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${p.tied ? "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]" : "bg-[var(--color-red-wash)] text-[var(--color-red-hover)]"}`}>{roleLabel(p.roles)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <OfficeHoursPanel key={d.company.modified} d={d} reload={reload} />
      <LetterTemplatesPanel d={d} />
      {d.modulesReady && <StepsPanel d={d} store={store} reload={reload} />}
    </div>
  );
}

/** The approval steps of each module's cycle for this company: on (the HRMS flow) unless left out here. */
function StepsPanel({ d, store, reload }) {
  const [draft, setDraft] = useState(null); // Set of left-out step ids while editing
  const [busy, setBusy] = useState(false);
  const off = useMemo(() => draft || new Set(d.stepsOff), [draft, d.stepsOff]);
  const changed = Boolean(draft) && (draft.size !== d.stepsOff.length || [...draft].some((id) => !d.stepsOff.includes(id)));
  const groups = MODULES.map((m) => ({ m, steps: STEPS.filter((s) => s.module === m.id) })).filter((g) => g.steps.length);

  const toggle = (id) => {
    const next = new Set(off);
    if (next.has(id)) next.delete(id); else next.add(id);
    setDraft(next);
  };

  async function save() {
    const out = STEPS.filter((s) => off.has(s.id));
    const name = d.company.company_name || d.company.name;
    if (!(await confirmDialog({ title: "Save Approval Steps", message: `${name} - ${out.length ? `Left out: ${out.map((s) => s.label).join(", ")}.` : "Every approval step is followed."} Changes apply to new requests at once; this company's people see the updated screens on their next refresh.`, confirmLabel: "Save" }))) return;
    setBusy(true);
    try {
      await store(new Set(d.off), off);
      setDraft(null);
      notify({ tone: "success", message: "Approval steps saved." });
      reload();
    } catch (e) {
      notify({ tone: "error", message: errMsg(e, "Couldn't save the approval steps.") });
    }
    setBusy(false);
  }

  return (
    <Panel title="Approval Steps" hint="Every company follows the HRMS approval flow. Switch a step off only for a company that doesn't use it."
      action={<Button onClick={save} disabled={busy || !changed}>{busy ? "Saving…" : "Save Steps"}</Button>}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groups.map(({ m, steps }) => {
          const Icon = MODULE_ICONS[m.id] || Boxes;
          const moduleOff = d.off.includes(m.id);
          return (
            <div key={m.id}>
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]"><Icon size={13} />{m.label}{moduleOff && <span className="font-normal normal-case tracking-normal text-[var(--color-text-faint)]"> · module switched off</span>}</p>
              <div className="space-y-2">
                {steps.map((s) => {
                  const on = !off.has(s.id);
                  return (
                    <button key={s.id} type="button" onClick={() => toggle(s.id)} aria-pressed={on} disabled={moduleOff}
                      className={`flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? "border-[var(--color-red-deep)]" : "border-[var(--color-border)]"}`}>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-[13px] font-medium text-[var(--color-text)]">{s.label}<span className={`rounded-full px-1.5 py-px text-[10.5px] font-semibold ${on ? "bg-[var(--color-red-wash)] text-[var(--color-red-hover)]" : "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"}`}>{on ? "On" : "Off"}</span></span>
                        <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--color-text-muted)]">{on ? s.on : s.off}</span>
                      </span>
                      <span className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${on ? "bg-[var(--color-red)]" : "bg-[var(--color-border-strong)]"}`}><span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : "translate-x-0.5"}`} /></span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-[var(--color-text-faint)]"><GitBranch size={12} />The server checks these too, so a switched-on step can't be skipped from anywhere.</p>
    </Panel>
  );
}

/** The company's offer letter templates (letterhead, wording and email); HR and the company's admins manage them from Offers too. */
function LetterTemplatesPanel({ d }) {
  const [open, setOpen] = useState(false);
  const company = d.company.name;
  const list = useAsync(() => (open ? new Promise(() => {}) : listLetterTemplates(company)), [company, open]);
  return (
    <Panel title="Offer Letter Templates" hint="The letterhead, wording and email used for this company's offer letters. The company's HR Managers, HR Users and admins can change them too, from Recruitment › Offers."
      action={<Button variant="secondary" onClick={() => setOpen(true)}><FileText size={14} /> Manage Templates</Button>}>
      <Async state={list}>
        {(rows) => (rows.length === 0 ? <Empty icon={FileText} text={`No offer letter templates for ${d.company.company_name || company} yet. Use Manage Templates to add one.`} /> : (
          <ul className="divide-y divide-[var(--color-border)]">
            {rows.map((t) => (
              <li key={t.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12.5px]">
                <span className="font-medium text-[var(--color-text)]">{t.template_name}</span>
                <span className="flex items-center gap-2 text-[11.5px] text-[var(--color-text-muted)]">
                  {Number(t.is_default) ? <span className="rounded-full bg-[var(--color-red-wash)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--color-red-hover)]">Default</span> : null}
                  {t.company ? "This company only" : "All companies"}
                </span>
              </li>
            ))}
          </ul>
        ))}
      </Async>
      {open && <LetterTemplatesModal company={company} onClose={() => setOpen(false)} />}
    </Panel>
  );
}

/** When this company's working day starts and ends, its late allowance and the hours that make a full day. */
function OfficeHoursPanel({ d, reload }) {
  const saved = hoursOf(d.company);
  const [f, setF] = useState(() => ({ start: saved.start, end: saved.end, fullDay: String(saved.fullDay), grace: String(saved.grace) }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const problem = checkHours(f);
  const changed = !saved.custom || f.start !== saved.start || f.end !== saved.end || Number(f.fullDay) !== saved.fullDay || Number(f.grace) !== saved.grace;
  const name = d.company.company_name || d.company.name;
  const lateAt = problem ? "" : toClock(toMinutes(f.start) + Number(f.grace));
  const earlyAt = problem ? "" : toClock(Math.max(toMinutes(f.start), toMinutes(f.end) - Number(f.grace)));
  const outAt = problem ? "" : toClock(toMinutes(f.end) + 15);
  const span = problem ? "" : String(Math.round(((toMinutes(f.end) - toMinutes(f.start)) / 60) * 100) / 100);

  async function save() {
    if (problem) return notify({ tone: "error", message: problem });
    if (!(await confirmDialog({ title: "Save Office Hours", message: `${name}: ${f.start} – ${f.end}, late after ${lateAt}, full day ${f.fullDay} hours. Applies to everyone in this company without a shift of their own - punch reminders and late marks from now, attendance from tonight.`, confirmLabel: "Save" }))) return;
    setBusy(true);
    try {
      await saveOfficeHours(d.company.name, f);
      clearMyHours();
      notify({ tone: "success", message: `Office hours saved for ${name}.` });
      reload();
    } catch (e) {
      notify({ tone: "error", message: errMsg(e, "Couldn't save the office hours.") });
    }
    setBusy(false);
  }

  async function reset() {
    if (!(await confirmDialog({ title: "Use Standard Hours", message: `${name} goes back to the standard hours: ${OFFICE_DEFAULTS.start} – ${OFFICE_DEFAULTS.end}, late after ${OFFICE_DEFAULTS.grace} minutes, full day ${OFFICE_DEFAULTS.fullDay} hours.`, confirmLabel: "Use Standard Hours" }))) return;
    setBusy(true);
    try {
      await saveOfficeHours(d.company.name, null);
      clearMyHours();
      setF({ start: OFFICE_DEFAULTS.start, end: OFFICE_DEFAULTS.end, fullDay: String(OFFICE_DEFAULTS.fullDay), grace: String(OFFICE_DEFAULTS.grace) });
      notify({ tone: "success", message: `${name} uses the standard hours.` });
      reload();
    } catch (e) {
      notify({ tone: "error", message: errMsg(e, "Couldn't reset the office hours.") });
    }
    setBusy(false);
  }

  return (
    <Panel title="Office Hours" hint="When this company's working day starts and ends. Used for punch-in and punch-out reminders, late and early marks, and when a day counts as a full day. People with their own shift keep their shift times."
      action={d.officeReady && <div className="flex gap-2">{saved.custom && <Button variant="ghost" onClick={reset} disabled={busy}>Use Standard Hours</Button>}<Button onClick={save} disabled={busy || !changed || Boolean(problem)}>{busy ? "Saving…" : "Save Office Hours"}</Button></div>}>
      {!d.officeReady ? (
        <Notice tone="info">Office hours are added to the site the next time you sign in to {PRODUCT_NAME}. Until then every company uses {OFFICE_DEFAULTS.start} – {OFFICE_DEFAULTS.end}.</Notice>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--color-text-muted)]">
              <Clock size={13} />
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${saved.custom ? "bg-[var(--color-red-wash)] text-[var(--color-red-hover)]" : "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"}`}>{saved.custom ? "Set for This Company" : "Standard Hours"}</span>
              <span>{saved.start} – {saved.end} · full day {saved.fullDay} h · late after {saved.grace} min</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Office Starts At"><input type="time" className={inputCls} value={f.start} onChange={set("start")} required /></Field>
              <Field label="Office Ends At"><input type="time" className={inputCls} value={f.end} onChange={set("end")} required /></Field>
              <Field label="Hours for a Full Day"><input type="number" min="0.5" max="24" step="0.25" className={inputCls} value={f.fullDay} onChange={set("fullDay")} required /></Field>
              <Field label="Late After (Minutes)"><input type="number" min="0" max="180" step="1" className={inputCls} value={f.grace} onChange={set("grace")} required /></Field>
            </div>
          </div>
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[12px] leading-relaxed text-[var(--color-text-muted)]">
            {problem ? <Notice>{problem}</Notice> : (
              <>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)]">How It Works for {name}</p>
                <ul className="list-disc space-y-1 pl-4">
                  <li>Working day <b className="text-[var(--color-text)]">{f.start} – {f.end}</b> ({span} hours), Monday to Friday.</li>
                  <li>Not punched in by <b className="text-[var(--color-text)]">{lateAt}</b>: a punch-in reminder. A first punch in after that is marked <b className="text-[var(--color-text)]">Late</b>.</li>
                  <li>Still punched in at <b className="text-[var(--color-text)]">{outAt}</b>: a punch-out reminder. A last punch out before {earlyAt} is marked <b className="text-[var(--color-text)]">Early Exit</b>.</li>
                  <li><b className="text-[var(--color-text)]">{f.fullDay} hours</b> or more punched is marked Present each night; shorter days go to the manager to decide.</li>
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

const roleLabel = (roles) => ROLE_LABELS.find(([r]) => roles.includes(r))?.[1] || "Staff";

function Tile({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-red-wash)] text-[var(--color-red-hover)]"><Icon size={16} /></span>
      <span>
        <span className="block text-[18px] font-semibold leading-tight text-[var(--color-text)]">{value}</span>
        <span className="block text-[11.5px] text-[var(--color-text-muted)]">{label}</span>
      </span>
    </div>
  );
}

function AssignUser({ company, people, onClose, onDone }) {
  const [user, setUser] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const picked = people.find((p) => p.name === user);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await setUserCompany(user, company);
      onDone();
    } catch (err) {
      setError(errMsg(err, "Couldn't assign the user."));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Assign a User to ${company}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="User">
          <select required value={user} onChange={(e) => setUser(e.target.value)} className={inputCls}>
            <option value="">Choose an account…</option>
            {people.map((p) => <option key={p.name} value={p.name}>{p.full_name || p.name} ({p.name}){p.current ? ` - now ${p.current}` : ""}</option>)}
          </select>
        </Field>
        <p className="text-[12px] text-[var(--color-text-muted)]">
          {picked?.current ? `They move from ${picked.current} to ${company} and will only see the records of ${company}.` : `They will only see the employees and records of ${company}.`} Their roles stay as they are - set them under Access Control.
        </p>
        {error && <Notice>{error}</Notice>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || !user}>{busy ? "Assigning…" : "Assign"}</Button>
        </div>
      </form>
    </Modal>
  );
}
