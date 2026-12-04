// Project Manager › Approvals: timesheet hours on the PM's own projects only (gap G04). Each PM approves their
// project's lines; the timesheet becomes Approved once every project on it is approved.
import { useMemo, useState } from "react";
import { CheckCheck } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Async, chipCls, Empty, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel, StatusPill } from "../../components/employee/EmployeeShell";
import { Button } from "../../components/ui/primitives";
import { dmy, errMsg, listTry, useAsync } from "../../lib/employeePortal";
import { decideAdjustment, decideCap, listAdjustments, listCapRequests } from "../../lib/projectTime";
import { confirmDialog, notify } from "../../components/ui/dialogs";
import { reviewOf, reviewTimesheet } from "../../lib/timesheets";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../permissions/roles";
import { Detail } from "../hr/Timesheets";

async function loadQueue() {
  try {
    return { rows: await frappe.callMethod("ethx_pm_timesheet_queue"), ready: true };
  } catch (e) {
    const missing = e?.response?.status === 404 || /not found|not whitelisted|has no attribute|Failed to get method|No module named/i.test(String(e?.response?.data?.exception || ""));
    if (missing) return { rows: [], ready: false };
    throw e;
  }
}

export default function PMApprovals() {
  const { user } = useAuth();
  // HR and the Administrator approve any timesheet; project managers approve hours on their projects.
  const hr = hasPermission(user, "dashboard.hr") || hasPermission(user, "dashboard.admin");
  const q = useAsync(loadQueue, []);
  const [busy, setBusy] = useState("");

  async function approve(s) {
    const what = hr ? "every pending hour on it" : `the hours on ${s.projects.map((p) => p || "no project").join(", ")}`;
    if (!(await confirmDialog({ title: "Approve Timesheet", message: `Approve ${s.employee_name || s.employee}'s timesheet for ${dmy(s.start_date)} – ${dmy(s.end_date)}: ${what} (${s.hours.toFixed(2)} h)?`, confirmLabel: "Approve" }))) return;
    setBusy(s.name);
    try {
      await reviewTimesheet({ name: s.name, action: "approve", version: Number(s.custom_review_version) || 0, projects: hr ? undefined : s.projects });
      notify({ tone: "success", title: "Timesheet Approved." });
      q.reload();
    } catch (e) {
      notify({ title: "Couldn't Approve", message: e.friendly || errMsg(e, "The server refused it.") });
    } finally {
      setBusy("");
    }
  }
  const [filter, setFilter] = useState("pending");
  const [open, setOpen] = useState(null);

  const sheets = useMemo(() => {
    const map = new Map();
    (q.data?.rows || []).forEach((r) => {
      const s = r.sheet;
      const g = map.get(s.name) || { ...s, name: s.name, review: reviewOf(s, null), projects: new Set(), hours: 0, mine: 0, mineApproved: 0 };
      g.projects.add(r.project || ""); // "" = hours without a project (yours as their line manager)
      g.hours += Number(r.hours) || 0;
      g.mine += 1;
      if (r.custom_line_status === "Approved") g.mineApproved += 1;
      map.set(s.name, g);
    });
    return [...map.values()].map((g) => ({ ...g, projects: [...g.projects], myState: g.docstatus === 0 ? "Draft" : g.mineApproved === g.mine ? "Approved" : "Pending" }))
      .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  }, [q.data]);
  const shown = sheets.filter((s) => (filter === "pending" ? s.myState === "Pending" && !["returned", "finalized"].includes(s.review.key) : filter === "approved" ? s.myState === "Approved" : true));
  const pendingCount = sheets.filter((s) => s.myState === "Pending" && !["returned", "finalized"].includes(s.review.key)).length;

  return (
    <>
      <PageHeader icon={CheckCheck} title="Timesheet Approvals" subtitle={hr ? "Every submitted timesheet. As HR you can approve any of them, or open one to approve per project or return it for correction." : "Hours logged on your projects. Approve your part; HR sees the whole timesheet."} />
      {q.data && !q.data.ready && <Notice>Per-project timesheet approval isn't enabled yet. It's set up automatically the next time the Administrator signs in (server-side rules must be enabled on the site).</Notice>}
      <Panel>
        <div className="mb-4 flex gap-2">{[["pending", `${hr ? "Awaiting Approval" : "Awaiting You"}${pendingCount ? ` (${pendingCount})` : ""}`], ["approved", hr ? "Approved" : "Approved by You"], ["all", "All"]].map(([v, l]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}</button>)}</div>
        <Async state={q}>
          {() => shown.length === 0 ? <Empty text={filter === "pending" ? "Nothing waiting for your approval." : "Nothing here."} /> : <Grid rows={shown} columns={[
            { key: "employee_name", label: "Employee", render: (s) => <button type="button" onClick={() => setOpen(s)} className="text-left hover:underline">{s.employee_name || s.employee}<span className="block text-[11px] text-[var(--color-text-faint)]">{s.name}</span></button> },
            { key: "period", label: "Period", render: (s) => `${dmy(s.start_date)} – ${dmy(s.end_date)}` },
            { key: "projects", label: hr ? "Projects" : "Your Projects", render: (s) => <span className="text-[11.5px]">{s.projects.map((p) => p || "No project (your report)").join(", ")}</span> },
            { key: "hours", label: "Hours on Them", render: (s) => s.hours.toFixed(2) },
            { key: "mine", label: hr ? "Approval" : "Your Approval", render: (s) => <StatusPill status={s.myState} /> },
            { key: "sheet", label: "Whole Timesheet", render: (s) => <StatusPill status={s.review.label} /> },
            { key: "_a", label: "", render: (s) => (
              <div className="flex justify-end gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => setOpen(s)}>Review</Button>
                {s.myState === "Pending" && !["returned", "finalized"].includes(s.review.key) && <Button size="sm" disabled={busy === s.name} onClick={() => approve(s)}>{busy === s.name ? "Approving…" : "Approve"}</Button>}
              </div>
            ) },
          ]} />}
        </Async>
      </Panel>
      {open && <Detail sheet={{ ...open, review: open.review }} onlyProjects={open.projects} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); q.reload(); }} />}
      <TimeRequests />
    </>
  );
}

const hrs = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })} h`;

/** Cap extension and adjustment requests on the projects this person manages (HR: all projects). */
function TimeRequests() {
  const data = useAsync(async () => {
    const projects = await listTry("Project", { fields: ["name", "project_name"] }, ["name"]).catch(() => []);
    const names = projects.map((p) => p.name);
    const [caps, adjustments] = await Promise.all([listCapRequests(names), listAdjustments(names)]);
    const ids = [...new Set([...caps, ...adjustments].map((r) => r.task).filter(Boolean))];
    const tasks = ids.length ? await frappe.getList("Task", { filters: [["name", "in", ids]], fields: ["name", "subject"], limit: 0 }).catch(() => []) : [];
    return { label: Object.fromEntries(projects.map((p) => [p.name, p.project_name || p.name])), task: Object.fromEntries(tasks.map((t) => [t.name, t.subject])), caps, adjustments };
  }, []);
  const [show, setShow] = useState("Pending");
  const [rejecting, setRejecting] = useState(null);
  const d = data.data;
  const caps = (d?.caps || []).filter((r) => show === "all" || r.status === show);
  const adjustments = (d?.adjustments || []).filter((r) => show === "all" || r.status === show);
  const pendingCount = (d?.caps || []).filter((r) => r.status === "Pending").length + (d?.adjustments || []).filter((r) => r.status === "Pending").length;

  async function approve(kind, r) {
    const text = kind === "cap" ? `Give ${r.employee_name} ${hrs(r.extra_hours)} more on this task (cap ${hrs(r.current_cap)} → ${hrs(Number(r.current_cap) + Number(r.extra_hours))})? If the caps then pass the task's planned hours, its plan grows too, within the project budget.` : `Change ${r.employee_name}'s approved hours on ${dmy(r.work_date)} from ${hrs(r.original_hours)} to ${hrs(r.new_hours)}? The daily limit and cap are checked again and the change is recorded on the timesheet.`;
    if (!(await confirmDialog({ title: kind === "cap" ? "Approve Cap Extension" : "Approve Adjustment", message: text, confirmLabel: "Approve" }))) return;
    try { await (kind === "cap" ? decideCap : decideAdjustment)(r.name, "Approved"); notify({ tone: "success", title: "Approved." }); data.reload(); } catch (e) { notify({ title: "Couldn't Approve", message: errMsg(e, "The server refused it.") }); }
  }

  const actions = (kind, r) => r.status === "Pending"
    ? <div className="flex justify-end gap-1.5"><Button variant="ghost" className="!px-2.5 !py-1 !text-[12px]" onClick={() => setRejecting({ kind, r })}>Reject</Button><Button className="!px-2.5 !py-1 !text-[12px]" onClick={() => approve(kind, r)}>Approve</Button></div>
    : <span className="text-[11.5px] text-[var(--color-text-muted)]">{r.status}{r.decision_note ? `: ${r.decision_note}` : ""}</span>;

  return (
    <Panel title="Time Requests" hint="Cap extensions and changes to approved hours on your projects">
      <div className="mb-4 flex gap-2">{[["Pending", `Waiting${pendingCount ? ` (${pendingCount})` : ""}`], ["Approved", "Approved"], ["Rejected", "Rejected"], ["all", "All"]].map(([v, l]) => <button key={v} type="button" onClick={() => setShow(v)} className={chipCls(show === v)}>{l}</button>)}</div>
      <Async state={data}>
        {() => (
          <div className="space-y-5">
            <div>
              <h4 className="mb-2 text-[12.5px] font-semibold text-[var(--color-text)]">Cap Extension Requests</h4>
              {caps.length === 0 ? <Empty text="None here." /> : <Grid rows={caps} columns={[
                { key: "employee_name", label: "Employee", render: (r) => <span>{r.employee_name}<span className="block text-[11px] text-[var(--color-text-faint)]">{dmy(String(r.creation).slice(0, 10))}</span></span> },
                { key: "project", label: "Project · Task", render: (r) => <span>{d.label[r.project] || r.project}<span className="block text-[11px] text-[var(--color-text-faint)]">{d.task[r.task] || r.task}</span></span> },
                { key: "extra_hours", label: "Asked", render: (r) => <span><b className="font-medium">+{hrs(r.extra_hours)}</b><span className="block text-[11px] text-[var(--color-text-faint)]">cap {hrs(r.current_cap)} · {hrs(r.used_hours)} used</span></span> },
                { key: "reason", label: "Reason", render: (r) => <span className="text-[12px]">{r.reason}</span> },
                { key: "_a", label: "", render: (r) => actions("cap", r) },
              ]} />}
            </div>
            <div>
              <h4 className="mb-2 text-[12.5px] font-semibold text-[var(--color-text)]">Adjustments to Approved Hours</h4>
              {adjustments.length === 0 ? <Empty text="None here." /> : <Grid rows={adjustments} columns={[
                { key: "employee_name", label: "Employee", render: (r) => <span>{r.employee_name}<span className="block text-[11px] text-[var(--color-text-faint)]">{r.timesheet}</span></span> },
                { key: "project", label: "Project", render: (r) => d.label[r.project] || r.project || "—" },
                { key: "work_date", label: "Day", render: (r) => dmy(r.work_date) },
                { key: "hours", label: "Hours", render: (r) => <span>{hrs(r.original_hours)} → <b className="font-medium">{hrs(r.new_hours)}</b></span> },
                { key: "reason", label: "Reason", render: (r) => <span className="text-[12px]">{r.reason}</span> },
                { key: "_a", label: "", render: (r) => actions("adjustment", r) },
              ]} />}
            </div>
          </div>
        )}
      </Async>
      {rejecting && <RejectModal kind={rejecting.kind} r={rejecting.r} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); notify({ tone: "success", title: "Rejected." }); data.reload(); }} />}
    </Panel>
  );
}

function RejectModal({ kind, r, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { await (kind === "cap" ? decideCap : decideAdjustment)(r.name, "Rejected", note.trim()); onDone(); } catch (x) { setErr(errMsg(x, "Couldn't reject the request.")); setBusy(false); }
  }
  return (
    <Modal title={`Reject · ${r.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{kind === "cap" ? `Their cap stays at ${hrs(r.current_cap)}; they'll see your reason and can adjust their hours.` : `The approved ${hrs(r.original_hours)} on ${dmy(r.work_date)} stay as they are.`}</p>
        <Field label="Reason"><textarea rows={3} required className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Rejecting…" : "Reject"}</Button></div>
      </form>
    </Modal>
  );
}