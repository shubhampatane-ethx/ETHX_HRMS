// Project Manager pages: dashboard, projects, and assignments (who works on what, in which role, until when).
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, Ban, Briefcase, CalendarClock, CheckCheck, ClipboardList, Pencil, Plus, Search, Timer, Users } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { useAuth } from "../../context/AuthContext";
import { Button, DateField, LinkField } from "../../components/ui/primitives";
import { Async, chipCls, Empty, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel, Stat, StatusPill } from "../../components/employee/EmployeeShell";
import { daysUntil, dmy, errMsg, isoDate, listTry, useAsync, isWeekendDay, weekendMsg, nextWorkday } from "../../lib/employeePortal";
import { assigneeKey, capacityCheck, createAssignment, hoursForPct, isLoginKey, listAssignments, parseAssignment, peopleIndex, setAssignmentStatus, updateAssignment, workingDays } from "../../lib/assignments";
import { assertManagerRuleInstalled, loadProjectRoles, managerOf, managesProject, setProjectManager } from "../../lib/projectRoles";
import { hasPermission } from "../../permissions/roles";
import { matchesSearch, TeamMemberSearch } from "../../components/TeamMemberSearch";
import { endProject, previewEndProject } from "../../lib/contractors";
import { alertDialog, confirmDialog } from "../../components/ui/dialogs";
import { ProjectBoard } from "./ProjectBoard";
import { RowMenu } from "../../components/ui/RowMenu";
import { isMonday, MONDAY_START, mondayFrom, setStage, stageOf, STAGE_PATH } from "../../lib/projectLifecycle";
import { approvalOf, approveProject, BILLING_TYPES, canApproveProjects, deleteDraft, getProjectRules, isLive, missingForSubmit, returnToDraft, saveProject, submitForApproval } from "../../lib/projectFlow";
import { notify } from "../../components/ui/dialogs";

const PROJECT_FIELDS = ["name", "project_name", "status", "expected_start_date", "expected_end_date", "percent_complete", "company", "custom_project_manager", "owner", "custom_stage", "actual_time", "actual_start_date", "priority"];
// Setup & approval fields (projectFlowSetup.js); asked for first, and left out on a site where setup hasn't run yet.
const FLOW_FIELDS = ["customer", "custom_project_code", "custom_approval", "custom_billing_type", "custom_rate", "custom_rate_currency", "custom_budget_hours", "custom_approval_note", "custom_approved_by", "custom_approved_on"];
const loadProjects = () => listTry("Project", { fields: [...PROJECT_FIELDS, ...FLOW_FIELDS], orderBy: "modified desc" }, PROJECT_FIELDS)
  .catch(() => listTry("Project", { fields: PROJECT_FIELDS, orderBy: "modified desc" }, ["name", "project_name", "status", "expected_end_date", "company"]));
const loadEmployees = () => listTry("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name", "user_id", "department", "designation", "company", "date_of_joining", "custom_is_contractor"], orderBy: "employee_name asc" }, ["name", "employee_name", "user_id", "company", "date_of_joining"]);
const projectLabel = (p) => (p.project_name && p.project_name !== p.name ? p.project_name : p.name);
const ACTIVE = ["Open", "Working", "Pending Review", "Overdue"];
const isActive = (a) => ACTIVE.includes(a.status);

function useTeam() {
  const { user } = useAuth();
  const seesAll = hasPermission(user, "dashboard.admin") || hasPermission(user, "dashboard.hr");
  // ERPNext also returns projects this person only works on (for their timesheet); the workspace is for the ones they manage.
  const allProjects = useAsync(loadProjects, []);
  const projects = useMemo(() => ({ ...allProjects, data: allProjects.data?.filter((p) => seesAll || !("owner" in p) || managerOf(p) === user.email) }), [allProjects, seesAll, user.email]);
  const employees = useAsync(loadEmployees, []);
  const assignments = useAsync(listAssignments, []);
  const byUser = useMemo(() => peopleIndex(employees.data), [employees.data]);
  const projectMap = useMemo(() => Object.fromEntries((projects.data || []).map((p) => [p.name, p])), [projects.data]);
  const rows = useMemo(() => (assignments.data || []).map(parseAssignment).filter((a) => projectMap[a.project]).map((a) => ({ ...a, employee: byUser[a.assignees[0]], projectName: projectMap[a.project] ? projectLabel(projectMap[a.project]) : a.project })), [assignments.data, byUser, projectMap]);
  return { projects, employees, assignments, rows };
}

/* ------------------------------- dashboard ------------------------------- */

export function PMDashboard() {
  const { projects, employees, assignments, rows } = useTeam();
  const today = isoDate();
  const active = rows.filter(isActive);
  const week = new Date(Date.now() + 7 * 86400000);
  const weekIso = isoDate(week);
  const ending = active.filter((a) => a.eta <= weekIso).sort((a, b) => a.eta.localeCompare(b.eta));
  const openProjects = (projects.data || []).filter((p) => isLive(p) && !["Completed", "Cancelled"].includes(p.status));
  const busy = new Set(active.filter((a) => a.start <= today && a.end >= today).flatMap((a) => a.assignees));
  const free = (employees.data || []).filter((e) => !busy.has(e.user_id) && !busy.has(e.name)).length;

  return (
    <>
      <PageHeader icon={Briefcase} title="Project Manager" subtitle="Assign people to projects with a role and ETA - their timesheets fill in automatically" actions={<Link to="/pm/assignments?assign=1"><Button><Plus size={14} /> Assign Team Member</Button></Link>} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat to="/pm/projects" icon={Briefcase} label="Open Projects" value={projects.data ? openProjects.length : projects.error ? "—" : undefined} sub="Not completed or cancelled" accent="#4f8cff" />
        <Stat to="/pm/assignments" icon={ClipboardList} label="Active Assignments" value={assignments.data ? active.length : assignments.error ? "—" : undefined} sub="People on projects" accent="var(--color-green)" />
        <Stat to="/pm/assignments" icon={Users} label="Free Today" value={employees.data && assignments.data ? free : undefined} sub="Employees not assigned today" accent="var(--color-amber)" />
        <Stat to="/pm/assignments" icon={CalendarClock} label="ETA Within 7 Days" value={assignments.data ? ending.length : undefined} sub="Assignments ending soon" accent="var(--color-red-hover)" />
      </div>
      <Panel title="Upcoming ETAs" hint="Active assignments by end date" action={<Link to="/pm/assignments" className="text-[12px] text-[var(--color-red-hover)] hover:underline">View All</Link>}>
        <Async state={assignments}>
          {() => active.length === 0 ? <Empty text="No active assignments yet." /> : (
            <Grid rows={active.slice(0, 8)} columns={[
              { key: "employee", label: "Team Member", render: (r) => r.employee?.employee_name || r.assignees[0] || "—" },
              { key: "projectName", label: "Project" },
              { key: "role", label: "Role" },
              { key: "eta", label: "ETA", render: (r) => <span className={r.eta < today ? "text-[var(--color-red-hover)]" : ""}>{dmy(r.eta)}</span> },
              { key: "hoursPerDay", label: "Hours/Day" },
            ]} />
          )}
        </Async>
      </Panel>
    </>
  );
}

/* -------------------------------- projects -------------------------------- */

export function PMProjects() {
  const { user } = useAuth();
  const isAdmin = hasPermission(user, "dashboard.admin") || hasPermission(user, "dashboard.hr");
  const { projects, employees, assignments, rows } = useTeam();
  const [open, setOpen] = useState(false);
  const ended = (p) => ["Completed", "Cancelled"].includes(p.status);
  const [editing, setEditing] = useState(null);
  const approver = canApproveProjects(user);

  // Draft -> Pending Approval -> Active (projectFlow.js). Each action reloads the list and says what happened.
  async function act(fn, done) {
    try { await fn(); notify({ tone: "success", title: done }); projects.reload(); } catch (e) { notify({ title: "Couldn't update the project", message: errMsg(e, "The server refused it.") }); }
  }
  async function flow(p, action) {
    const name = projectLabel(p);
    if (action === "submit") {
      const missing = missingForSubmit(p);
      if (missing.length) return notify({ tone: "warning", title: "Complete the project first", message: `Missing: ${missing.join(", ")}. Use Edit to fill them in.` });
      if (!(await confirmDialog({ title: "Submit for Approval", message: `Send ${name} for approval? It can't be edited while it waits.`, confirmLabel: "Submit" }))) return;
      return act(() => submitForApproval(p.name), `${name} sent for approval.`);
    }
    if (action === "approve") {
      if (!(await confirmDialog({ title: "Approve & Activate", message: `Activate ${name}? Tasks and team allocations can then be added.`, confirmLabel: "Approve & Activate" }))) return;
      return act(() => approveProject(p.name), `${name} approved and active.`);
    }
    if (action === "return") return setReturning(p);
    if (action === "delete") {
      if (!(await confirmDialog({ title: "Delete Draft", message: `Delete the draft project ${name}? This can't be undone.`, confirmLabel: "Delete", danger: true }))) return;
      return act(() => deleteDraft(p.name), `Draft ${name} deleted.`);
    }
    if (action === "edit") return setEditing(p);
  }
  const [returning, setReturning] = useState(null);

  async function end(p) {
    try {
      const { remove, kept } = await previewEndProject(p.name);
      const lines = [`End ${projectLabel(p)}? It is marked Completed.`];
      if (remove.length) {
        lines.push(`\nThese contractors' logins and details are deleted permanently. This can't be undone. Their timesheets stay, with just their name:`);
        remove.forEach((c) => lines.push(`• ${c.name}${c.unsubmitted ? ` (${c.unsubmitted} timesheet(s) not submitted yet: they can no longer submit them)` : ""}`));
      }
      if (kept.length) lines.push(`\nStaying because they work on another live project: ${kept.map((c) => c.name).join(", ")}.`);
      if (!(await confirmDialog({ title: "End Project", message: lines.join("\n"), danger: true, confirmLabel: remove.length ? "End and delete contractors" : "End project" }))) return;
      await endProject(p.name);
      await setStage(p.name, stageOf(p), "Closed").catch(() => {});
      projects.reload();
      assignments.reload();
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't end this project.") });
    }
  }
  const nameOf = (key) => (employees.data || []).find((e) => e.user_id === key || e.name === key)?.employee_name || key;
  const [stageFilter, setStageFilter] = useState("live");
  // Drafts and projects waiting for approval have their own chips; the stage chips are for Active projects.
  const fits = (p, id) => (id === "all" ? true : id === "Draft" || id === "Pending Approval" ? approvalOf(p) === id : !isLive(p) ? false : id === "live" ? !ended(p) : stageOf(p) === id);
  const inFilter = (p) => fits(p, stageFilter);
  const STAGE_CHIPS = [["live", "Live"], ["Draft", "Drafts"], ["Pending Approval", "Pending Approval"], ...STAGE_PATH.slice(0, 4).map((s) => [s, s]), ["On Hold", "On Hold"], ["Closed", "Closed"], ["Cancelled", "Cancelled"], ["all", "All"]];
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const matches = (p) => !needle || [p.project_name, p.name, p.company, nameOf(managerOf(p))].some((v) => String(v || "").toLowerCase().includes(needle));
  const ready = projects.data && employees.data && assignments.data;

  return (
    <>
      <PageHeader icon={Briefcase} title="Projects" subtitle="Every project with its team, leads, dates, hours, tasks and delays. Open one for its full timeline" actions={<Button onClick={() => setOpen(true)}><Plus size={14} /> New Project</Button>} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">{STAGE_CHIPS.map(([id, l]) => <button key={id} type="button" onClick={() => setStageFilter(id)} className={chipCls(stageFilter === id)}>{l}{projects.data && <span className="ml-1.5 text-[var(--color-text-faint)]">{projects.data.filter((p) => fits(p, id)).length}</span>}</button>)}</div>
        <div className="w-full sm:w-72"><input className={inputCls} placeholder="Search project, company, manager…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Async state={projects}>
        {(list) => (ready ? <ProjectBoard all={list} list={list.filter((p) => inFilter(p) && matches(p))} assignments={rows} employees={employees.data} nameOf={nameOf} isAdmin={isAdmin} onEnd={end} approver={approver} me={user.email} onFlow={flow} /> : <Panel><p className="text-[13px] text-[var(--color-text-muted)]">Loading team and hours…</p></Panel>)}
      </Async>
      {(open || editing) && <ProjectModal project={editing} employees={employees.data || []} onClose={() => { setOpen(false); setEditing(null); }} onSaved={(msg) => { setOpen(false); setEditing(null); notify({ tone: "success", title: msg }); projects.reload(); }} />}
      {returning && <ReturnModal project={returning} onClose={() => setReturning(null)} onSaved={() => { setReturning(null); notify({ tone: "success", title: `${projectLabel(returning)} returned to draft.` }); projects.reload(); }} />}
    </>
  );
}

/** Create or edit a project: Save as Draft keeps it editable; Submit for Approval sends a complete one for review. */
function ProjectModal({ project, employees, onClose, onSaved }) {
  const { user } = useAuth();
  const p = project || {};
  // Projects start on a Monday: today if it is one, else the coming Monday.
  const [f, setF] = useState({
    project_name: p.project_name || "", custom_project_code: p.custom_project_code || "", customer: p.customer || "", company: p.company || "",
    custom_project_manager: p.custom_project_manager || user.email, expected_start_date: p.expected_start_date || mondayFrom(isoDate()), expected_end_date: p.expected_end_date || "",
    custom_budget_hours: p.custom_budget_hours || "", custom_billing_type: p.custom_billing_type || "", custom_rate: p.custom_rate || "", custom_rate_currency: p.custom_rate_currency || "INR",
  });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const tm = f.custom_billing_type === "Time & Material";
  const managers = employees.filter((e) => e.user_id);
  const returned = p.custom_approval === "Draft" && p.custom_approval_note;

  async function save(submit) {
    if (f.expected_start_date && !isMonday(f.expected_start_date)) return setErr(`${MONDAY_START} The nearest is ${dmy(mondayFrom(f.expected_start_date))}.`);
    if (f.expected_end_date && f.expected_start_date && f.expected_end_date < f.expected_start_date) return setErr("The planned end date can't be before the start date.");
    if (!f.project_name.trim() || !f.company) return setErr("Give the project a name and company (enough for a draft).");
    if (submit) {
      const missing = missingForSubmit(f);
      if (missing.length) return setErr(`To submit for approval, fill in: ${missing.join(", ")}. Or save it as a draft for now.`);
    }
    setBusy(submit ? "submit" : "draft");
    setErr("");
    try {
      const doc = {
        project_name: f.project_name.trim(), custom_project_code: f.custom_project_code.trim().toUpperCase() || null, customer: f.customer || null, company: f.company,
        custom_project_manager: f.custom_project_manager || user.email, expected_start_date: f.expected_start_date || null, expected_end_date: f.expected_end_date || null,
        custom_budget_hours: Number(f.custom_budget_hours) || 0, custom_billing_type: f.custom_billing_type || null,
        custom_rate: tm ? Number(f.custom_rate) || 0 : 0, custom_rate_currency: tm ? f.custom_rate_currency || null : null,
      };
      const name = await saveProject(p.name, doc, { submit });
      // A manager other than the creator gets access to this project (and only this one).
      if (doc.custom_project_manager !== (p.custom_project_manager || "") && doc.custom_project_manager !== user.email) await setProjectManager(name, doc.custom_project_manager).catch(() => {});
      onSaved(submit ? `${doc.project_name} submitted for approval.` : `${doc.project_name} saved as a draft.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the project."));
      setBusy("");
    }
  }

  return (
    <Modal title={p.name ? `Edit ${projectLabel(p)}` : "New Project"} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save(true); }} className="space-y-3">
        {returned && <Notice tone="warning">Returned to draft: {p.custom_approval_note}</Notice>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px]">
          <Field label="Project Name"><input required className={inputCls} value={f.project_name} onChange={set("project_name")} /></Field>
          <Field label="Project Code"><input className={inputCls} value={f.custom_project_code} onChange={set("custom_project_code")} placeholder="e.g. ACC-FIN-01" /></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LinkField label={`Client${f.custom_billing_type === "Non-Billable" ? " (Optional)" : ""}`} linkDoctype="Customer" titleField="customer_name" value={f.customer} onChange={(v) => setF({ ...f, customer: v })} frappe={frappe} />
          <LinkField label="Company" linkDoctype="Company" value={f.company} onChange={(v) => setF({ ...f, company: v })} required frappe={frappe} />
          <Field label="Project Manager">
            <select className={inputCls} value={f.custom_project_manager} onChange={set("custom_project_manager")}>
              {!managers.some((m) => m.user_id === f.custom_project_manager) && <option value={f.custom_project_manager}>{f.custom_project_manager === user.email ? "Me" : f.custom_project_manager}</option>}
              {managers.map((m) => <option key={m.user_id} value={m.user_id}>{m.employee_name}{m.user_id === user.email ? " (Me)" : ""}</option>)}
            </select>
          </Field>
          <Field label="Billing Type">
            <select className={inputCls} value={f.custom_billing_type} onChange={set("custom_billing_type")}><option value="">Choose…</option>{BILLING_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
        </div>
        {tm && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hourly Rate"><input type="number" min="0" step="0.01" className={inputCls} value={f.custom_rate} onChange={set("custom_rate")} /></Field>
            <LinkField label="Currency" linkDoctype="Currency" value={f.custom_rate_currency} onChange={(v) => setF({ ...f, custom_rate_currency: v })} frappe={frappe} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div><DateField label="Planned Start (Monday)" value={f.expected_start_date} onChange={(v) => setF({ ...f, expected_start_date: v })} />{f.expected_start_date && !isMonday(f.expected_start_date) && <p className="mt-1 text-[11px] font-medium text-[var(--color-red-hover)]">Not a Monday</p>}</div>
          <DateField label="Planned End" value={f.expected_end_date} onChange={(v) => setF({ ...f, expected_end_date: v })} />
          <Field label="Budget Hours"><input type="number" min="0" step="0.5" className={inputCls} value={f.custom_budget_hours} onChange={set("custom_budget_hours")} /></Field>
        </div>
        <p className="text-[11px] text-[var(--color-text-faint)]">{f.custom_billing_type === "Non-Billable" ? "Non-billable: tracked by tasks and deliverables, without timesheets or billing. Budget hours are for planning." : f.custom_billing_type === "Fixed Price" ? "Fixed Price: weekly timesheets; billing follows the agreed milestones." : tm ? "Time & Material: weekly timesheets; billing is approved hours × the hourly rate." : "Save as Draft keeps the project editable. Submit for Approval needs every detail; an Admin, HR Manager or Project Manager then activates it."}</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="secondary" disabled={Boolean(busy)} onClick={() => save(false)}>{busy === "draft" ? "Saving…" : "Save as Draft"}</Button>
          <Button type="submit" disabled={Boolean(busy)}>{busy === "submit" ? "Submitting…" : "Submit for Approval"}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Return a project waiting for approval to draft, with the reason the PM sees. */
function ReturnModal({ project, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { await returnToDraft(project.name, reason.trim()); onSaved(); } catch (x) { setErr(errMsg(x, "Couldn't return the project.")); setBusy(false); }
  }
  return (
    <Modal title={`Return to Draft · ${projectLabel(project)}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Reason"><textarea required rows={3} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Budget hours look low for the scope - please recheck" /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Returning…" : "Return to Draft"}</Button></div>
      </form>
    </Modal>
  );
}

/* ------------------------------- assignments ------------------------------- */

const FILTERS = [["active", "Active"], ["completed", "Completed"], ["cancelled", "Cancelled"], ["all", "All"]];

export function PMAssignments() {
  const { projects, employees, assignments, rows } = useTeam();
  const roleList = useAsync(loadProjectRoles, []);
  const roles = roleList.data?.roles || [];
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState("active");
  const [projectFilter, setProjectFilter] = useState("");
  const [search, setSearch] = useState("");
  const navigate = useNavigate();
  // ?assign=1 (or a project) opens the Assign form; ?person=<email> picks the team member (from Resources' bench).
  const [modal, setModal] = useState(() => (params.get("assign") ? { project: params.get("assign") === "1" ? "" : params.get("assign"), email: params.get("person") || "" } : null));
  const today = isoDate();

  const shown = rows.filter((a) => (filter === "all" || (filter === "active" ? isActive(a) : filter === "completed" ? a.status === "Completed" : a.status === "Cancelled")) && (!projectFilter || a.project === projectFilter) && (!search.trim() || matchesSearch(search, { name: a.employee?.employee_name || a.assignees[0] || "", roles: [a.role, a.employee?.designation] })));

  async function setStatus(a, status, text) {
    if (!(await confirmDialog(text))) return;
    try {
      // Finishing a manager's assignment ends their management of that project too.
      const project = (projects.data || []).find((p) => p.name === a.project);
      const endsManagement = managesProject(roles, a.role) && project?.custom_project_manager === a.assignees[0];
      if (endsManagement) await assertManagerRuleInstalled();
      await setAssignmentStatus(a.name, status, a);
      if (endsManagement) await setProjectManager(a.project, "");
      assignments.reload();
      projects.reload();
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't update the assignment.") });
    }
  }
  const closeModal = () => { setModal(null); if (params.get("assign")) setParams({}); };

  // Figures for the tiles and each row.
  const activeRows = rows.filter(isActive);
  const weekIso = isoDate(new Date(new Date().setDate(new Date().getDate() + 7)));
  const overdue = activeRows.filter((a) => a.eta && a.eta < today);
  const endingSoon = activeRows.filter((a) => a.eta >= today && a.eta <= weekIso);
  const people = new Set(activeRows.flatMap((a) => a.assignees)).size;
  const bookedPerDay = activeRows.filter((a) => a.start <= today && a.eta >= today).reduce((n, a) => n + (Number(a.hoursPerDay) || 0), 0);
  const count = (v) => rows.filter((a) => (v === "all" ? true : v === "active" ? isActive(a) : v === "completed" ? a.status === "Completed" : a.status === "Cancelled")).length;

  return (
    <>
      <PageHeader icon={ClipboardList} title="Allocations" subtitle="Who is allocated to which project, in what role, for how long, and what share of their day" actions={<Button onClick={() => setModal({ project: projectFilter })}><Plus size={14} /> Allocate Team Member</Button>} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={ClipboardList} label="Active Assignments" value={assignments.data ? activeRows.length : undefined} sub={`${people} people on projects`} />
        <Stat icon={AlertTriangle} label="Past ETA" value={assignments.data ? overdue.length : undefined} sub="Still active after their end date" accent="var(--color-red-hover)" />
        <Stat icon={CalendarClock} label="Ending Within 7 Days" value={assignments.data ? endingSoon.length : undefined} sub="Extend or let them finish" accent="var(--color-amber)" />
        <Stat icon={Timer} label="Hours Booked Today" value={assignments.data ? `${bookedPerDay} h` : undefined} sub="Across everyone assigned today" accent="#2563eb" />
      </div>
      <Panel title="Team Allocations" hint="Each allocation is a % of the person's day (100% = a full day); together they can't pass 100% on any date. It pre-fills their timesheet for every working day from start to ETA, minus leave and holidays. Release an allocation to free their capacity on that project.">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">{FILTERS.map(([v, l]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}{assignments.data && <span className="ml-1.5 text-[var(--color-text-faint)]">{count(v)}</span>}</button>)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-48"><select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className={inputCls}><option value="">All Projects</option>{(projects.data || []).map((p) => <option key={p.name} value={p.name}>{projectLabel(p)}</option>)}</select></div>
            <div className="relative w-60"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or role…" className={`${inputCls} pl-8`} /></div>
          </div>
        </div>
        <Async state={assignments}>
          {() => <Grid rows={shown} empty="No assignments match." columns={[
            { key: "employee", label: "Team Member", render: (a) => {
              const name = a.employee?.employee_name || a.assignees[0] || "—";
              return (
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-red-wash)] text-[11px] font-semibold text-[var(--color-red-hover)]">{String(name).split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                  <div className="min-w-0"><div className="truncate font-medium">{name}</div>{a.employee?.designation && <div className="truncate text-[11px] text-[var(--color-text-faint)]">{a.employee.designation}</div>}</div>
                </div>
              );
            } },
            { key: "projectName", label: "Project", render: (a) => <Link to={`/pm/projects/${encodeURIComponent(a.project)}`} className="font-medium hover:text-[var(--color-red-hover)] hover:underline">{a.projectName}</Link> },
            { key: "role", label: "Role", render: (a) => <span>{a.role}{/lead|manager|head|architect/i.test(a.role || "") && <span className="ml-1.5 rounded bg-[var(--color-red-wash)] px-1.5 py-px text-[10px] font-semibold text-[var(--color-red-hover)]">Lead</span>}</span> },
            { key: "start", label: "Period", className: "min-w-[210px]", render: (a) => <Period a={a} today={today} /> },
            { key: "allocationPct", label: "Allocation", render: (a) => <span><span className="font-medium">{a.allocationPct}%</span><span className="block text-[11px] text-[var(--color-text-faint)]">{a.hoursPerDay} h/day · {Math.round((Number(a.hoursPerDay) || 0) * workingDays(a.start, a.end || a.eta))} h in total</span>{a.override && <span className="block text-[11px] text-[var(--color-amber)]" title={a.override}>Over-allocation approved</span>}</span> },
            { key: "status", label: "Status", render: (a) => <StatusPill status={isActive(a) && a.eta < today ? "Overdue" : a.status} /> },
            { key: "_a", label: "", className: "w-[150px]", render: (a) => isActive(a) ? (
              <div className="flex items-center justify-end gap-1.5">
                {a.eta < today
                  ? <Button className="!px-2.5 !py-1 text-[11.5px]" onClick={() => setModal({ edit: a })}><CalendarClock size={12} /> Extend</Button>
                  : <Button variant="secondary" className="!px-2.5 !py-1 text-[11.5px]" onClick={() => setModal({ edit: a })}><Pencil size={12} /> Edit</Button>}
                <RowMenu items={[
                  a.eta < today && { label: "Edit Assignment", icon: Pencil, onClick: () => setModal({ edit: a }) },
                  { label: "Release Allocation", icon: CheckCheck, onClick: () => setStatus(a, "Completed", `Release ${a.employee?.employee_name || "this person"} from ${a.projectName}? Their capacity on this project is freed, their tasks on it are released and timesheets stop filling after today. Their other projects aren't affected.`) },
                  { label: "View Project", icon: Briefcase, onClick: () => navigate(`/pm/projects/${encodeURIComponent(a.project)}`) },
                  { label: "Cancel Assignment", icon: Ban, danger: true, onClick: () => setStatus(a, "Cancelled", "Cancel this assignment? It will no longer pre-fill timesheets.") },
                ]} />
              </div>
            ) : <div className="text-right text-[11px] text-[var(--color-text-faint)]">{a.status === "Completed" ? `Finished ${dmy(a.end || a.eta)}` : "Cancelled"}</div> },
          ]} />}
        </Async>
      </Panel>
      {modal && <AssignModal init={modal} projects={projects.data || []} employees={employees.data || []} roles={roles} active={rows.filter(isActive)} history={rows} onClose={closeModal} onAdded={() => assignments.reload()} onSaved={(text) => { closeModal(); assignments.reload(); projects.reload(); if (text) alertDialog({ tone: "success", title: "Project Manager Set", message: text }); }} />}
    </>
  );
}

/** Start → ETA with how far along it is, and days left or overdue. */
function Period({ a, today }) {
  const total = Math.max(1, daysUntil(a.eta) - daysUntil(a.start));
  const used = Math.min(total, Math.max(0, -daysUntil(a.start)));
  const left = daysUntil(a.eta);
  const live = isActive(a);
  const late = live && left < 0;
  return (
    <div>
      <div className="whitespace-nowrap">{dmy(a.start)} – {dmy(a.end || a.eta)}</div>
      {live && (
        <>
          <div className="mt-1 h-1 w-full max-w-[180px] overflow-hidden rounded-full bg-[var(--color-surface-2)]"><div className="h-full rounded-full" style={{ width: `${late ? 100 : Math.round((used / total) * 100)}%`, background: late ? "var(--color-red-hover)" : "var(--color-green)" }} /></div>
          <div className={`mt-0.5 text-[11px] ${late ? "font-medium text-[var(--color-red-hover)]" : "text-[var(--color-text-faint)]"}`}>{late ? `${-left} day(s) past ETA` : a.start > today ? `Starts in ${daysUntil(a.start)} day(s)` : left === 0 ? "Ends today" : `${left} day(s) left`}</div>
        </>
      )}
    </div>
  );
}

export function QuickAssign({ email, onClose, onSaved }) {
  const { projects, employees, assignments, rows } = useTeam();
  const roleList = useAsync(loadProjectRoles, []);
  const failed = projects.error || employees.error || roleList.error;
  if (failed || !projects.data || !employees.data || !roleList.data || !assignments.data) {
    return (
      <Modal title="Assign to a Project" onClose={onClose}>
        {failed ? <Notice>{errMsg(failed, "Couldn't load projects and people.")}</Notice> : <p className="text-[13px] text-[var(--color-text-muted)]">Loading projects and people…</p>}
      </Modal>
    );
  }
  return <AssignModal init={{ project: "", email }} projects={projects.data} employees={employees.data} roles={roleList.data.roles || []} active={rows.filter(isActive)} history={rows} onClose={onClose} onSaved={onSaved} />;
}

function AssignModal({ init, projects, employees, roles, active, history, onClose, onSaved, onAdded }) {
  const edit = init.edit;
  // 100% = the Administrator's daily hour limit (8 h unless changed in Admin › Settings).
  const rules = useAsync(getProjectRules, []);
  const limit = Number(rules.data?.daily_hour_limit) || 8;
  const allowOver = Number(rules.data?.allow_over_allocation) === 1;
  const [added, setAdded] = useState([]);
  const lastDay = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);
  // A new assignment runs to the project's end date by default (month end when the project has none), and starts
  // today or on the project's start date, whichever is later.
  const periodFor = (projectName, cur = {}) => {
    const p = projects.find((x) => x.name === projectName);
    const start = nextWorkday([isoDate(), p?.expected_start_date || "", cur.joining || ""].sort().pop());
    const end = p?.expected_end_date && p.expected_end_date >= start ? p.expected_end_date : isoDate(lastDay) >= start ? isoDate(lastDay) : start;
    return { start, eta: end };
  };
  const [f, setF] = useState(() => edit
    ? { project: edit.project, email: edit.assignees[0] || "", role: edit.role, start: edit.start, eta: edit.eta, pct: String(edit.allocationPct), notes: edit.notes, override: edit.override || "" }
    : { project: init.project || "", email: init.email || "", role: "", ...periodFor(init.project || ""), pct: "100", notes: "", override: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const project = projects.find((p) => p.name === f.project);
  const label = project ? projectLabel(project) : f.project;
  const days = workingDays(f.start, f.eta);
  const pct = Number(f.pct) || 0;
  const hours = hoursForPct(pct, limit);

  // how booked is this person in the same period?
  // Nobody is put on a project before they join (the server checks this too).
  const find = (key) => employees.find((x) => assigneeKey(x) === key || x.user_id === key || x.name === key);
  const joinOf = (key) => find(key)?.date_of_joining || "";
  const joining = joinOf(f.email);
  // A contractor works only inside an active contract (hire-to-retire; the server checks this too).
  const member = find(f.email);
  const isContractor = Number(member?.custom_is_contractor) === 1;
  const contracts = useAsync(() => (isContractor
    ? frappe.getList("ETHX Contract", { filters: [["employee", "=", member.name], ["status", "=", "Active"]], fields: ["name", "start_date", "end_date"], orderBy: "start_date asc", limit: 0 }).catch(() => null)
    : Promise.resolve(null)), [member?.name, isContractor]);
  const covering = contracts.data ? contracts.data.find((c) => c.start_date <= f.start && c.end_date >= f.eta) : null;
  const needsContract = isContractor && Array.isArray(contracts.data) && !covering;
  const pickMember = (email) => {
    const doj = joinOf(email);
    setF((cur) => (doj && cur.start < doj ? { ...cur, email, start: doj, eta: cur.eta < doj ? doj : cur.eta } : { ...cur, email }));
  };
  const pickProject = (name) => setF((cur) => ({ ...cur, project: name, ...periodFor(name, { joining: joinOf(cur.email) }) }));
  const projectEnd = project?.expected_end_date || "";

  // Capacity on every overlapping date, across the person's other projects (the server checks the same).
  const cap = f.email && f.start && f.eta ? capacityCheck(active, f.email, f.start, f.eta, pct, edit?.name) : { worst: pct, at: f.start, others: [] };
  const over = cap.worst > 100.01;
  const sameProject = cap.others.find((a) => a.project === f.project);

  async function submit(e, again = false) {
    e?.preventDefault?.();
    if (!f.project) return setErr("Choose a project.");
    if (!f.email) return setErr("Choose a team member.");
    if (!f.role) return setErr("Choose their role on the project.");
    if (f.eta < f.start) return setErr("The ETA can't be before the start date.");
    if (isWeekendDay(f.start)) return setErr(weekendMsg("An assignment's start date"));
    if (needsContract) return setErr(`${member.employee_name} has no active contract covering ${dmy(f.start)} to ${dmy(f.eta)}. Extend or renew it under HR › Lifecycle › Contracts first.`);
    if (joining && f.start < joining) return setErr(`${member?.employee_name || f.email} joins on ${dmy(joining)}. The assignment can't start before their date of joining.`);
    if (!(pct > 0 && pct <= 100)) return setErr("The allocation must be more than 0% and at most 100% of a day.");
    if (sameProject) return setErr(`${member?.employee_name || f.email} is already allocated to this project from ${dmy(sameProject.start)} to ${dmy(sameProject.eta)}. Edit that allocation instead.`);
    if (over && !allowOver) return setErr(`This would allocate ${member?.employee_name || f.email} ${Math.round(cap.worst)}% of their day on ${dmy(cap.at)} - more than 100% across their projects. Lower the % or change the dates.`);
    if (over && !f.override.trim()) return setErr(`Over-allocation (${Math.round(cap.worst)}% on ${dmy(cap.at)}) needs a reason.`);
    const makeManager = managesProject(roles, f.role);
    if (makeManager && !isLoginKey(f.email)) return setErr(`${member?.employee_name || f.email} has no login yet. A project manager approves the project's timesheets, so they need one: give them a login under Employees, or choose another role.`);
    const wasManager = edit && managesProject(roles, edit.role);
    const person = (key) => find(key)?.employee_name || key;
    const current = project?.custom_project_manager;
    const replacing = makeManager && current && current !== f.email && current !== "Administrator";
    if (replacing && !(await confirmDialog({ title: "Replace Project Manager", message: `${person(current)} manages ${label} now. A project has one manager at a time: make ${person(f.email)} the manager instead?`, confirmLabel: "Replace" }))) return;
    setBusy(true);
    setErr("");
    try {
      if (makeManager || wasManager) await assertManagerRuleInstalled();
      const data = { project: f.project, projectLabel: label, email: f.email, role: f.role.trim(), start: f.start, eta: f.eta, hoursPerDay: hours, allocationPct: pct, notes: f.notes.trim(), override: over ? f.override.trim() : "" };
      if (edit) await updateAssignment(edit.name, data);
      else await createAssignment(data);
      if (replacing) {
        // The previous manager's assignment ends with their role; done first, while the signed-in person may still change the team.
        for (const a of active.filter((x) => x.project === f.project && x.name !== edit?.name && x.assignees.includes(current) && managesProject(roles, x.role))) await setAssignmentStatus(a.name, "Completed", a);
      }
      if (makeManager) await setProjectManager(f.project, f.email);
      else if (wasManager && current === f.email) await setProjectManager(f.project, "");
      const managerNote = makeManager && current !== f.email ? `${person(f.email)} now manages ${label}. They need to sign out and back in to get the Project Manager workspace.` : "";
      if (again && !edit) {
        // Allocate & Add Another: keep the project and dates, clear the person.
        setAdded((list) => [...list, `${person(f.email)} - ${f.role} (${pct}%)`]);
        setF((cur) => ({ ...cur, email: "", role: "", notes: "", override: "" }));
        setBusy(false);
        onAdded?.();
        if (managerNote) alertDialog({ tone: "success", title: "Project Manager Set", message: managerNote });
        return;
      }
      onSaved(managerNote);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the assignment."));
      setBusy(false);
    }
  }

  return (
    <Modal title={edit ? "Edit Allocation" : "Allocate Team Member to a Project"} onClose={onClose} wide>
      <form onSubmit={(e) => submit(e)} className="space-y-3">
        {added.length > 0 && <Notice tone="info">Allocated: {added.join(", ")}. Add the next person, or close.</Notice>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Project">
            {edit ? <p className="py-2 text-[13px] text-[var(--color-text)]">{label}</p> : <select required className={inputCls} value={f.project} onChange={(e) => pickProject(e.target.value)}><option value="">Select…</option>{projects.filter((p) => isLive(p) && !["Completed", "Cancelled"].includes(p.status)).map((p) => <option key={p.name} value={p.name}>{projectLabel(p)}</option>)}</select>}
          </Field>
          {/* Not a Field: that wraps its contents in a <label>, and clicking a result would refocus the search box. */}
          <div>
            <p className="mb-1.5 text-[12px] text-[var(--color-text-muted)]">Team Member</p>
            {edit
              ? <p className="py-2 text-[13px] text-[var(--color-text)]">{member?.employee_name || f.email}</p>
              : <TeamMemberSearch people={employees} assignments={history} value={f.email} onChange={pickMember} />}
            {!edit && <p className="mt-1 text-[11px] text-[var(--color-text-faint)]">Search by name or role. People without a portal login can be assigned too.</p>}
            {isContractor && Array.isArray(contracts.data) && (
              <p className={`mt-1 text-[11px] ${needsContract ? "font-medium text-[var(--color-red-hover)]" : "text-[var(--color-text-muted)]"}`}>
                {contracts.data.length === 0 ? "Contractor with no active contract: no new work until one is added." : covering ? `Contract ${covering.name}: ${dmy(covering.start_date)} – ${dmy(covering.end_date)}` : `Contract${contracts.data.length > 1 ? "s" : ""} ${contracts.data.map((c) => `${dmy(c.start_date)} – ${dmy(c.end_date)}`).join(", ")}: these dates fall outside it.`}
              </p>
            )}
          </div>
        </div>
        <Field label="Role on This Project" hint={managesProject(roles, f.role) ? "This person will manage this project: assign its team and approve its timesheets, on this project only." : undefined}>
          <select required className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="">Select…</option>
            {edit && !roles.some((r) => r.role_name === f.role) && <option>{f.role}</option>}
            {roles.filter((r) => !Number(r.disabled) || r.role_name === f.role).map((r) => <option key={r.name} value={r.role_name}>{r.role_name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <DateField label="Start Date" value={f.start} onChange={(v) => setF({ ...f, start: v, eta: f.eta < v ? v : f.eta })} required />
            {joining && <p className={`mt-1 text-[11px] ${f.start < joining ? "font-medium text-[var(--color-red-hover)]" : "text-[var(--color-text-faint)]"}`}>Joins on {dmy(joining)}</p>}
          </div>
          <div>
            <DateField label="ETA (End Date)" value={f.eta} onChange={(v) => setF({ ...f, eta: v })} required />
            {projectEnd && <p className={`mt-1 text-[11px] ${f.eta > projectEnd ? "font-medium text-[var(--color-amber)]" : "text-[var(--color-text-faint)]"}`}>{f.eta > projectEnd ? `After the project ends (${dmy(projectEnd)})` : `Project ends ${dmy(projectEnd)}`}</p>}
          </div>
          <Field label="Allocation (% of Day)" hint={`= ${hours} h/day (100% = ${limit} h)`}><input type="number" min="1" max="100" step="1" required className={inputCls} value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} /></Field>
        </div>
        <Field label="Notes (Optional)"><textarea rows={2} className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <p className="text-[12px] text-[var(--color-text-muted)]">About <b className="text-[var(--color-text)]">{days}</b> working day(s) · <b className="text-[var(--color-text)]">{(days * hours).toFixed(1)} h</b> in total. Their monthly timesheet fills these days automatically.</p>
        {cap.others.length > 0 && !sameProject && <Notice tone={over ? "warning" : "info"}>{member?.employee_name || "This person"} is also on {cap.others.map((a) => `${a.projectName || a.project} (${a.allocationPct}%)`).join(", ")} in that period. With this allocation their busiest day is {Math.round(cap.worst)}%{over ? ` on ${dmy(cap.at)} - over 100%.` : "."}</Notice>}
        {sameProject && <Notice>{member?.employee_name || "This person"} is already allocated to this project in that period ({dmy(sameProject.start)} – {dmy(sameProject.eta)}). Edit that allocation instead.</Notice>}
        {over && allowOver && <Field label="Reason for Over-Allocation"><textarea rows={2} required className={inputCls} value={f.override} onChange={(e) => setF({ ...f, override: e.target.value })} placeholder="e.g. Two-week overlap during handover, agreed with both project managers" /></Field>}
        {err && <Notice>{err}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{added.length ? "Close" : "Cancel"}</Button>
          {!edit && <Button type="button" variant="secondary" disabled={busy} onClick={() => submit(null, true)}>Allocate & Add Another</Button>}
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : edit ? "Save Changes" : "Allocate"}</Button>
        </div>
      </form>
    </Modal>
  );
}