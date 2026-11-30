import { useCallback, useEffect, useState } from "react";
import { Briefcase, Building2, KeyRound, Plus, Power, Search, Settings2, X } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { CompanyField } from "../../components/layout/ClientSwitcher";
import { getClientScope } from "../../lib/clientScope";
import { clientUsers } from "../../lib/clientPeople";
import { dmyHm, errMsg } from "../../lib/employeePortal";
import { Button, Card, Input, LinkField } from "../../components/ui/primitives";
import { setUserCompany } from "./Users";
import { confirmDialog } from "../../components/ui/dialogs";
import { Notice } from "../../components/employee/EmployeeShell";

/**
 * Admin sets who is a Project Manager. Project Managers hold ERPNext's standard "Projects Manager"
 * role and are tied to one company (like HR users), so they only see that company's projects,
 * employees and tasks.
 */
const ROLE = "Projects Manager";

const isPmTitle = (d) => /project\s*manager/i.test(d || "");
const LIVE = (p) => !["Completed", "Cancelled"].includes(p.status);

/**
 * Everyone who manages projects, whether or not they have signed in yet:
 *  - accounts with the Project Manager workspace (ERPNext "Projects Manager" role),
 *  - people set as manager of a live project (project-based role, no workspace role needed),
 *  - active employees whose designation is Project Manager - including those without a login, so HR can give them one.
 */
async function loadManagers() {
  const [roleRows, projects, employees] = await Promise.all([
    frappe.getList("Has Role", { parent: "User", filters: [["role", "=", ROLE], ["parenttype", "=", "User"]], fields: ["parent"], limit: 0 }).catch(() => []),
    frappe.getList("Project", { fields: ["name", "project_name", "status", "custom_project_manager"], limit: 0 })
      .catch(() => frappe.getList("Project", { fields: ["name", "project_name", "status"], limit: 0 }).catch(() => [])),
    frappe.getList("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name", "user_id", "designation", "department", "company", "company_email", "personal_email"], limit: 0 })
      .catch(() => frappe.getList("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name", "user_id", "designation", "company"], limit: 0 }).catch(() => [])),
  ]);
  const withRole = new Set(roleRows.map((r) => r.parent).filter((u) => u !== "Administrator"));
  const managed = {};
  for (const p of projects.filter(LIVE)) {
    const pm = p.custom_project_manager;
    if (pm && pm !== "Administrator") (managed[pm] ||= []).push(p.project_name || p.name);
  }
  const byUser = Object.fromEntries(employees.filter((e) => e.user_id).map((e) => [e.user_id, e]));
  const emails = [...new Set([...withRole, ...Object.keys(managed), ...employees.filter((e) => e.user_id && isPmTitle(e.designation)).map((e) => e.user_id)])];
  const [users, perms, scope] = await Promise.all([
    emails.length ? frappe.getList("User", { filters: [["name", "in", emails]], fields: ["name", "full_name", "enabled", "last_login"], limit: 0 }).catch(() => []) : [],
    emails.length ? frappe.getList("User Permission", { filters: [["user", "in", emails], ["allow", "=", "Company"]], fields: ["user", "for_value"], limit: 0 }).catch(() => []) : [],
    clientUsers(), // viewing one client: only its people
  ]);
  const rows = emails
    .filter((email) => !scope || scope.has(email) || byUser[email])
    .map((email) => {
      const u = users.find((x) => x.name === email) || { name: email };
      const emp = byUser[email];
      const permCompany = perms.find((p) => p.user === email)?.for_value || "";
      return { key: email, login: true, name: email, email, full_name: u.full_name || emp?.employee_name || email, enabled: u.enabled, last_login: u.last_login, employee: emp, company: permCompany || emp?.company || "", noScope: withRole.has(email) && !permCompany, hasRole: withRole.has(email), projects: managed[email] || [] };
    });
  for (const e of employees.filter((x) => !x.user_id && isPmTitle(x.designation))) {
    rows.push({ key: e.name, login: false, full_name: e.employee_name, employee: e, company: e.company || "", hasRole: false, projects: [] });
  }
  return rows.sort((x, y) => String(x.full_name).localeCompare(String(y.full_name)));
}

const Shell = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
    <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[14px] font-semibold text-[var(--color-text)]">{title}</h2>
        <button type="button" onClick={onClose} className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><X size={16} /></button>
      </div>
      {children}
    </div>
  </div>
);
const ErrorNote = ({ children }) => <Notice>{children}</Notice>;

const tag = (cls) => `inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`;
const TAG_ROLE = tag("border-[var(--color-border-strong)] bg-[var(--color-surface-2)] text-[var(--color-text)]");
const TAG_MUTED = tag("border-[var(--color-border)] text-[var(--color-text-muted)]");
const actBtn = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)]";
const iconBtn = "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]";

/** Give an existing login the Project Manager workspace (adds the "Projects Manager" role, keeps the rest). */
async function grantWorkspace(email) {
  const doc = await frappe.getDoc("User", email);
  const roles = new Set((doc.roles || []).map((r) => r.role));
  roles.add(ROLE);
  await frappe.updateDoc("User", email, { roles: [...roles].map((role) => ({ role })) });
}

export default function ProjectManagers() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [create, setCreate] = useState(false);
  const [manage, setManage] = useState(null);
  const [loginFor, setLoginFor] = useState(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState("all");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setRows(null);
    setError("");
    try { setRows(await loadManagers()); } catch (e) { setRows([]); setError(errMsg(e, "Couldn't load Project Managers.")); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function giveWorkspace(r) {
    if (!(await confirmDialog({ title: "Give PM Workspace", message: `Give ${r.full_name} the Project Manager workspace? They can then create projects, assign their team and approve timesheets. They need to sign out and back in to see it.`, confirmLabel: "Give Access" }))) return;
    setError("");
    setNote("");
    try {
      await grantWorkspace(r.email);
      setNote(`${r.full_name} now has the Project Manager workspace.`);
      load();
    } catch (e) {
      setError(errMsg(e, "Couldn't give the workspace."));
    }
  }

  const all = rows || [];
  const counts = { all: all.length, workspace: all.filter((r) => r.hasRole).length, projects: all.filter((r) => r.projects.length).length, nologin: all.filter((r) => !r.login).length };
  const needle = q.trim().toLowerCase();
  const list = all
    .filter((r) => show === "all" || (show === "workspace" ? r.hasRole : show === "projects" ? r.projects.length : !r.login))
    .filter((r) => !needle || [r.full_name, r.email, r.employee?.name, r.employee?.designation, r.company, ...r.projects].some((v) => String(v || "").toLowerCase().includes(needle)));
  const CHIPS = [["all", "All"], ["workspace", "PM Workspace"], ["projects", "Managing Projects"], ["nologin", "No Login"]];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-[var(--color-text-muted)]">Everyone who manages projects: people with the Project Manager workspace, people set as manager of a project, and employees whose designation is Project Manager, whether or not they have a login yet.</p>
        <Button onClick={() => setCreate(true)}><Plus size={14} /> Add Project Manager</Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">{CHIPS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setShow(id)} className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${show === id ? "border-[var(--color-red)] bg-[var(--color-red-wash)] text-[var(--color-text)]" : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"}`}>
            {label}{rows && <span className="ml-1.5 text-[var(--color-text-faint)]">{counts[id]}</span>}
          </button>
        ))}</div>
        <div className="relative w-full sm:w-72">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, project…" className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] py-2 pl-9 pr-3 text-[13px] text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-red)]" />
        </div>
      </div>

      {note && <Notice tone="info">{note}</Notice>}

      <Card className="overflow-hidden">
        {rows === null ? <div className="flex h-32 items-center justify-center text-[13px] text-[var(--color-text-muted)]">Loading…</div> : list.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2 text-[13px] text-[var(--color-text-muted)]"><Briefcase size={18} className="text-[var(--color-text-faint)]" />{all.length ? "No one matches." : "No Project Managers yet."}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead><tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-2)] text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
                <th className="min-w-[180px] px-4 py-2.5 font-semibold">Name</th><th className="min-w-[170px] px-4 py-2.5 font-semibold">Login</th><th className="min-w-[170px] px-4 py-2.5 font-semibold">Company</th><th className="min-w-[150px] px-4 py-2.5 font-semibold">Projects Managed</th><th className="min-w-[140px] px-4 py-2.5 font-semibold">Access</th><th className="whitespace-nowrap px-4 py-2.5 font-semibold">Last Login</th><th className="px-4 py-2.5" />
              </tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.key} className="border-b border-[var(--color-border)] align-top last:border-0 hover:bg-[var(--color-surface-2)]">
                    <td className="px-4 py-3">
                      <span className="font-medium text-[var(--color-text)]">{r.full_name}</span>
                      <span className="block text-[11.5px] text-[var(--color-text-faint)]">{[r.employee?.name, r.employee?.designation].filter(Boolean).join(" · ") || "No employee record"}</span>
                    </td>
                    <td className="px-4 py-3">{r.login
                      ? <><span className="text-[var(--color-text)]">{r.email}</span><span className={`block text-[11.5px] ${r.enabled ? "text-[var(--color-green)]" : "text-[var(--color-text-muted)]"}`}>{r.enabled ? "Active" : "Disabled"}</span></>
                      : <span className="font-medium text-[var(--color-amber)]">No login</span>}</td>
                    <td className="px-4 py-3">{r.company ? <span className="inline-flex items-center gap-1.5 text-[var(--color-text)]"><Building2 size={13} className="text-[var(--color-text-muted)]" />{r.company}</span> : <span className="text-[var(--color-amber)]">Not assigned</span>}{r.noScope && <span className="block text-[11px] text-[var(--color-amber)]" title="No company restriction on the login: sees every company's data">Login not tied to a company</span>}</td>
                    <td className="px-4 py-3">{r.projects.length ? <span className="text-[12.5px] text-[var(--color-text)]">{r.projects.slice(0, 3).join(", ")}{r.projects.length > 3 && <span className="text-[var(--color-text-faint)]"> +{r.projects.length - 3} more</span>}</span> : <span className="text-[var(--color-text-faint)]">None</span>}</td>
                    <td className="px-4 py-3"><div className="flex flex-wrap gap-1">
                      {r.hasRole && <span className={TAG_ROLE}>PM Workspace</span>}
                      {r.projects.length > 0 && <span className={TAG_ROLE}>Project Manager of {r.projects.length}</span>}
                      {!r.hasRole && !r.projects.length && <span className={TAG_MUTED}>By designation</span>}
                    </div></td>
                    <td className="whitespace-nowrap px-4 py-3 text-[var(--color-text-muted)]">{r.login ? dmyHm(r.last_login) || "Never" : "—"}</td>
                    <td className="px-4 py-3"><div className="flex items-center justify-end gap-1.5">
                      {!r.login && r.employee && <button type="button" onClick={() => setLoginFor(r)} className={actBtn}><KeyRound size={13} /> Create Login</button>}
                      {r.login && !r.hasRole && <button type="button" onClick={() => giveWorkspace(r)} className={actBtn}><Briefcase size={13} /> Give PM Workspace</button>}
                      {r.login && <button type="button" title="Manage" onClick={() => setManage(r)} className={iconBtn}><Settings2 size={14} /></button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {error && <ErrorNote>{error}</ErrorNote>}

      {create && <CreateModal onClose={() => setCreate(false)} onDone={load} />}
      {manage && <ManageModal user={manage} onClose={() => setManage(null)} onDone={load} />}
      {loginFor && <LoginModal row={loginFor} onClose={() => setLoginFor(null)} onDone={load} />}
    </div>
  );
}

/** A login for a Project Manager who doesn't have one: their employee login, plus the PM workspace if wanted. */
function LoginModal({ row, onClose, onDone }) {
  const e = row.employee;
  const [f, setF] = useState({ email: e.company_email || e.personal_email || "", password: "", workspace: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(ev) {
    ev.preventDefault();
    const email = f.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Enter a valid email address.");
    if (f.password.length < 8) return setError("The temporary password needs at least 8 characters.");
    setBusy(true);
    setError("");
    let created = false;
    try {
      await frappe.callMethod("ethx_employee_login", { employee: e.name, email, password: f.password, mode: "create" });
      created = true;
      if (f.workspace) await grantWorkspace(email);
      setDone(email);
      onDone();
    } catch (x) {
      if (created) onDone();
      const missing = x?.response?.status === 404 || /not found|not whitelisted|Failed to get method/i.test(String(x?.response?.data?.exception || ""));
      setError(created ? `The login was created, but the PM workspace couldn't be given: ${errMsg(x, "refused")}` : missing ? "Logins can't be created here until the Administrator signs in once (it installs the login rule). Use All Employees › key icon meanwhile." : errMsg(x, "Couldn't create the login."));
    }
    setBusy(false);
  }

  if (done) {
    return (
      <Shell title="Login Created" onClose={onClose}>
        <p className="text-[13px] text-[var(--color-text-muted)]">Share these details with {row.full_name}. They choose their own password the first time they sign in.</p>
        <div className="mt-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[13px] text-[var(--color-text)]"><p><span className="text-[var(--color-text-muted)]">Email:</span> {done}</p><p><span className="text-[var(--color-text-muted)]">Temporary password:</span> {f.password}</p></div>
        <div className="mt-4 flex justify-end"><Button onClick={onClose}>Done</Button></div>
      </Shell>
    );
  }
  return (
    <Shell title={`Create Login · ${row.full_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{[e.name, e.designation, e.company].filter(Boolean).join(" · ")}</p>
        <Input label="Login Email" type="email" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} required />
        <Input label="Temporary Password" value={f.password} onChange={(x) => setF({ ...f, password: x.target.value })} required minLength={8} autoComplete="off" />
        <label className="flex items-start gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" className="mt-0.5" checked={f.workspace} onChange={(x) => setF({ ...f, workspace: x.target.checked })} /> Also give the Project Manager workspace (create projects, assign the team, approve timesheets)</label>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create Login"}</Button></div>
      </form>
    </Shell>
  );
}

function CreateModal({ onClose, onDone }) {
  const [f, setF] = useState({ first: "", last: "", email: "", password: "", company: getClientScope() || "", portal: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (!f.company) return setError("Choose the company this Project Manager will work for.");
    setBusy(true);
    setError("");
    let created = false;
    try {
      await frappe.createDoc("User", { email: f.email.trim(), first_name: f.first, ...(f.last ? { last_name: f.last } : {}), enabled: 1, user_type: "System User", send_welcome_email: 0, new_password: f.password });
      created = true;
      await frappe.updateDoc("User", f.email.trim(), { roles: [{ role: ROLE }, ...(f.portal ? [{ role: "Employee" }] : [])] });
      await setUserCompany(f.email.trim(), f.company);
      setDone(true);
      onDone();
    } catch (err) {
      if (created) onDone();
      setError(`${created ? "The user was created, but a later step failed. Use Manage to finish it. " : ""}${errMsg(err, "The change was refused.")}`);
    }
    setBusy(false);
  }

  if (done) {
    return (
      <Shell title="Project Manager Created" onClose={onClose}>
        <p className="text-[13px] text-[var(--color-text-muted)]">Share these details. They will be asked to choose their own password the first time they sign in.</p>
        <div className="mt-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[13px] text-[var(--color-text)]"><p><span className="text-[var(--color-text-muted)]">Email:</span> {f.email}</p><p><span className="text-[var(--color-text-muted)]">Temporary password:</span> {f.password}</p></div>
        <div className="mt-4 flex justify-end"><Button onClick={onClose}>Done</Button></div>
      </Shell>
    );
  }
  return (
    <Shell title="Add Project Manager" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3"><Input label="First Name" value={f.first} onChange={set("first")} required /><Input label="Last Name" value={f.last} onChange={set("last")} /></div>
        <Input label="Email" type="email" value={f.email} onChange={set("email")} required />
        <Input label="Temporary Password" value={f.password} onChange={set("password")} required minLength={8} autoComplete="off" />
        <CompanyField value={f.company} onChange={(v) => setF((x) => ({ ...x, company: v }))} required />
        <label className="flex items-start gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" className="mt-0.5" checked={f.portal} onChange={(e) => setF((x) => ({ ...x, portal: e.target.checked }))} /> Also give them the Employee portal (their own attendance, leave and timesheet). HR still has to link their Employee record to this email.</label>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create"}</Button></div>
      </form>
    </Shell>
  );
}

function ManageModal({ user, onClose, onDone }) {
  const [company, setCompany] = useState(user.company);
  const [pwd, setPwd] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  async function run(label, fn, ok, question) {
    if (!(await confirmDialog(question))) return;
    setBusy(label);
    setError("");
    setNote("");
    try { await fn(); setNote(ok); onDone(); } catch (e) { setError(errMsg(e, "The change was refused.")); }
    setBusy("");
  }

  return (
    <Shell title={user.full_name || user.name} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[12px] text-[var(--color-text-muted)]">{user.name} · {user.enabled ? "Active" : "Disabled"}</p>
        <div className="space-y-2">
          <LinkField label="Company" linkDoctype="Company" value={company} onChange={setCompany} frappe={frappe} />
          <Button variant="secondary" disabled={Boolean(busy) || !company || company === user.company} onClick={() => run("company", () => setUserCompany(user.name, company), "Company updated.", `Move ${user.full_name || user.name} to ${company}?`)}><Building2 size={14} /> {busy === "company" ? "Saving…" : "Change Company"}</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="text" value={pwd} onChange={(e) => setPwd(e.target.value)} placeholder="New temporary password" autoComplete="off" className="w-56 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none focus:border-[var(--color-red)]" />
          <Button variant="secondary" disabled={Boolean(busy) || pwd.length < 8} onClick={() => run("pwd", async () => { await frappe.updateDoc("User", user.name, { new_password: pwd, last_password_reset_date: null }); setPwd(""); }, "Password reset - they must change it at next sign-in.", `Reset ${user.full_name || user.name}'s password? They must change it at next sign-in.`)}><KeyRound size={14} /> Reset Password</Button>
        </div>
        <Button variant="ghost" disabled={Boolean(busy)} onClick={() => run("enable", () => frappe.updateDoc("User", user.name, { enabled: user.enabled ? 0 : 1 }), user.enabled ? "Account disabled." : "Account enabled.", user.enabled ? { message: `Disable ${user.full_name || user.name}'s account? They won't be able to sign in.`, danger: true, confirmLabel: "Disable" } : `Enable ${user.full_name || user.name}'s account?`)}><Power size={14} /> {user.enabled ? "Disable Account" : "Enable Account"}</Button>
        {note && <p className="text-[12px] text-[var(--color-green)]">{note}</p>}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </Shell>
  );
}