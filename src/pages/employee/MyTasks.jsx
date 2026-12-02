// My Tasks: the project tasks assigned to the signed-in employee, with their hour cap. They update their progress or
// mark their part complete (through a server method - employees can't edit tasks directly).
import { useState } from "react";
import { CheckCircle2, ListChecks } from "lucide-react";
import { Button } from "../../components/ui/primitives";
import { Async, chipCls, Empty, Field, inputCls, Modal, Notice, PageHeader } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, useAsync } from "../../lib/employeePortal";
import { getMyTasks, updateMyProgress } from "../../lib/projectTasks";
import { getMyTime } from "../../lib/projectTime";
import { CapRequestModal } from "../../components/TimeRequests";
import { confirmDialog, notify } from "../../components/ui/dialogs";

const FILTERS = [["Active", "In Progress"], ["Completed", "Completed"], ["all", "All"]];
const hrs = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;

export default function MyTasks() {
  const tasks = useAsync(getMyTasks, []);
  const time = useAsync(getMyTime, []);
  const [filter, setFilter] = useState("Active");
  const [editing, setEditing] = useState(null);
  const [asking, setAsking] = useState(null);
  const list = tasks.data || [];
  const shown = list.filter((a) => filter === "all" || a.status === filter);

  async function complete(a) {
    if (!(await confirmDialog({ title: "Mark Complete", message: `Mark your part of ${a.taskDoc.subject} complete? You can't update it after this.`, confirmLabel: "Mark Complete" }))) return;
    try { await updateMyProgress(a.name, 100, true); notify({ tone: "success", title: "Marked complete." }); tasks.reload(); } catch (e) { notify({ title: "Couldn't Update", message: errMsg(e, "The server refused it.") }); }
  }

  return (
    <div className="space-y-5">
      <PageHeader icon={ListChecks} title="My Tasks" subtitle="Project tasks assigned to you, with the hours you may spend on each. Update your progress as you go." />
      <div className="flex flex-wrap gap-1.5">{FILTERS.map(([v, l]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}{tasks.data && <span className="ml-1.5 text-[var(--color-text-faint)]">{list.filter((a) => v === "all" || a.status === v).length}</span>}</button>)}</div>
      <Async state={tasks}>
        {() => shown.length === 0 ? <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]"><Empty icon={ListChecks} text={filter === "Active" ? "No tasks in progress." : "Nothing here."} /></div> : (
          <div className="space-y-3">
            {shown.map((a) => {
              const t = a.taskDoc;
              const p = Math.round(Number(a.progress) || 0);
              const use = time.data?.usage?.[a.name] || { used: 0, approved: 0 };
              const left = Number(a.max_hours) - use.used;
              const reqs = (time.data?.caps || []).filter((c) => c.task_assignment === a.name);
              const pending = reqs.find((c) => c.status === "Pending");
              const lastRejected = reqs.find((c) => c.status === "Rejected");
              return (
                <section key={a.name} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[var(--color-text)]">{t.subject}</p>
                      <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{[a.projectDoc.project_name || a.project, t.priority && `${t.priority} priority`, `${dmy(t.exp_start_date) || "—"} → ${dmy(t.exp_end_date) || "—"}`, `up to ${hrs(a.max_hours)}`].filter(Boolean).join(" · ")}</p>
                      {a.note && <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">{a.note}</p>}
                      {time.data && <p className={`mt-1 text-[12px] ${left <= 0 ? "font-medium text-[var(--color-red-hover)]" : left < Number(a.max_hours) * 0.15 ? "text-[var(--color-amber)]" : "text-[var(--color-text-muted)]"}`}>{hrs(use.used)} of {hrs(a.max_hours)} used ({hrs(use.approved)} approved) · {left > 0 ? `${hrs(left)} left` : "cap reached"}</p>}
                      {pending && <p className="mt-1 text-[12px] text-[var(--color-amber)]">Asked for {hrs(pending.extra_hours)} more - waiting for your project manager.</p>}
                      {!pending && lastRejected && <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">Last request for {hrs(lastRejected.extra_hours)} was rejected{lastRejected.decision_note ? `: ${lastRejected.decision_note}` : "."}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {a.status === "Active" ? <>
                        {!pending && time.data && <Button variant="ghost" onClick={() => setAsking({ a, used: use.used })}>Request More Hours</Button>}
                        <Button variant="secondary" onClick={() => setEditing(a)}>Update Progress</Button>
                        <Button onClick={() => complete(a)}><CheckCircle2 size={14} /> Mark Complete</Button>
                      </> : <span className="text-[12px] text-[var(--color-text-muted)]">{a.status}{a.completed_on ? ` on ${dmy(a.completed_on)}` : ""}</span>}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-surface-2)]"><div className="h-full rounded-full bg-[var(--color-green)]" style={{ width: `${p}%` }} /></div>
                    <span className="text-[12px] font-semibold tabular-nums text-[var(--color-text)]">{p}%</span>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </Async>
      {asking && <CapRequestModal assignment={asking.a.name} subject={asking.a.taskDoc.subject} cap={asking.a.max_hours} used={asking.used} onClose={() => setAsking(null)} onSaved={(m) => { setAsking(null); notify({ tone: "success", title: m }); time.reload(); }} />}
      {editing && <ProgressModal a={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); notify({ tone: "success", title: "Progress updated." }); tasks.reload(); }} />}
    </div>
  );
}

function ProgressModal({ a, onClose, onSaved }) {
  const [p, setP] = useState(Math.round(Number(a.progress) || 0));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { await updateMyProgress(a.name, p); onSaved(); } catch (x) { setErr(errMsg(x, "Couldn't update your progress.")); setBusy(false); }
  }
  return (
    <Modal title={`Update Progress · ${a.taskDoc.subject}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={`Progress: ${p}%`}><input type="range" min="0" max="100" step="5" className="w-full" value={p} onChange={(e) => setP(Number(e.target.value))} /></Field>
        <Field label="Or Type It (%)"><input type="number" min="0" max="100" className={inputCls} value={p} onChange={(e) => setP(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} /></Field>
        <p className="text-[11px] text-[var(--color-text-faint)]">Use Mark Complete when your part is finished.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></div>
      </form>
    </Modal>
  );
}
