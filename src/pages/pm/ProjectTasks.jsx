// Project Details › Tasks: the project's work tasks (planned hours, dates, priority, milestone / parent, billable) and
// who works on each. A task is assigned through the person's allocation to the project. There are no hour caps on a person;
// the planned hours of all tasks within the project's total hours are still checked.
import { useEffect, useMemo, useState } from "react";
import { CheckCheck, ChevronDown, ChevronRight, Flag, Gauge, ListChecks, Plus, UserMinus, UserPlus } from "lucide-react";
import { Button, DateField } from "../../components/ui/primitives";
import { Async, Empty, Field, inputCls, Modal, Notice, Panel } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, useAsync } from "../../lib/employeePortal";
import { assignTask, cappedHours, listProjectTasks, listTaskAssignments, PRIORITIES, saveTask, updateTaskAssignment } from "../../lib/projectTasks";
import { syncProjectFromTasks, TYPE_SHARE } from "../../lib/projectLifecycle";
import { TASK_TYPES } from "../../lib/projectRoleSetup";
import { ensureProjectPhases, PROJECT_PHASES } from "../../lib/projectPhases";
import { RowMenu } from "../../components/ui/RowMenu";
import { confirmDialog, notify } from "../../components/ui/dialogs";

const hrs = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;
// "Phase 2 - Development & Execution" → "2" and "Development & Execution"; other sections show a dot.
const phaseNo = (label) => (label.match(/^Phase (\d+)/)?.[1]) ?? "•";
const phaseName = (label) => label.replace(/^Phase \d+\s*-\s*/, "");
const TA_TONE = { Active: "var(--color-green)", Completed: "#2563eb", Released: "var(--color-text-muted)" };

export function ProjectTasks({ project, team, nameOf, canManage, live, ended = false }) {
  const tasks = useAsync(() => listProjectTasks(project.name), [project.name]);
  const assigned = useAsync(() => listTaskAssignments(project.name), [project.name]);
  const [modal, setModal] = useState(null);
  // Phases start closed; a click on the phase bar opens its tasks.
  const [openPhases, setOpenPhases] = useState({});
  const togglePhase = (label) => setOpenPhases((s) => ({ ...s, [label]: !s[label] }));
  const reload = () => { tasks.reload(); assigned.reload(); };
  // The project's progress and stage follow its tasks: recalculated when the page opens and after any task changes.
  const syncNow = async () => {
    if (!canManage || ended) return;
    try { await syncProjectFromTasks(project, await listProjectTasks(project.name)); } catch { /* shown on the next change */ }
  };
  useEffect(() => { syncNow(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [project.name]);
  // When everyone on a task has finished, the task is complete.
  async function settleTask(taskName) {
    const [ass, all] = await Promise.all([listTaskAssignments(project.name), listProjectTasks(project.name)]);
    const task = all.find((x) => x.name === taskName);
    const active = ass.some((a) => a.task === taskName && a.status === "Active");
    const finished = ass.some((a) => a.task === taskName && a.status === "Completed");
    if (task && task.status !== "Completed" && !active && finished) await saveTask(taskName, { status: "Completed", progress: 100 });
    await syncNow();
  }
  async function completeTask(t) {
    if (!(await confirmDialog({ title: "Complete Task", message: `Mark ${t.subject} complete? It moves the project's progress.`, confirmLabel: "Complete" }))) return;
    try { await saveTask(t.name, { status: "Completed", progress: 100 }); await syncNow(); notify({ tone: "success", title: "Task completed." }); reload(); } catch (e) { notify({ title: "Couldn't Complete", message: errMsg(e, "The server refused it.") }); }
  }
  const list = tasks.data || [];
  const rows = assigned.data || [];
  const budget = Number(project.custom_budget_hours) || 0;
  const planned = list.filter((t) => !Number(t.is_group) && t.status !== "Cancelled").reduce((n, t) => n + (Number(t.expected_time) || 0), 0);
  const nonBillable = project.custom_billing_type === "Non-Billable";
  // The project's phases are the sections, in order. Within a section open tasks come first, finished ones below.
  // Cancelled tasks are not shown. Tasks with no phase (manual ones, older GitHub milestones) go under "Other tasks".
  // GitHub issues that are closed are not shown either (their history stays in ERPNext).
  const closedIssue = (t) => Boolean(t.custom_git_key) && t.status === "Completed";
  const hiddenClosed = list.filter((t) => !Number(t.is_group) && closedIssue(t)).length;
  const visible = list.filter((t) => t.status !== "Cancelled" && !closedIssue(t));
  const byOpen = (items) => [...items.filter((t) => t.status !== "Completed"), ...items.filter((t) => t.status === "Completed")];
  const groupOf = (label) => list.find((t) => Number(t.is_group) === 1 && t.subject === label);
  const phaseGroups = PROJECT_PHASES.map((subject) => {
    const group = list.find((t) => Number(t.is_group) === 1 && t.subject === subject);
    return [subject, group ? byOpen(visible.filter((t) => !Number(t.is_group) && t.parent_task === group.name)) : []];
  });
  const phaseIds = new Set(list.filter((t) => Number(t.is_group) === 1 && PROJECT_PHASES.includes(t.subject)).map((t) => t.name));
  const other = visible.filter((t) => !Number(t.is_group) && !phaseIds.has(t.parent_task));
  const taskGroups = [...phaseGroups, ...(other.length ? [["Other tasks", byOpen(other)]] : [])];
  // A project that has no phase groups yet gets the six phases, so its tasks have a place to go.
  useEffect(() => {
    if (!canManage || !live || ended || !tasks.data) return;
    if (PROJECT_PHASES.every((s) => list.some((t) => Number(t.is_group) === 1 && t.subject === s))) return;
    ensureProjectPhases(project.name, tasks.data).then(() => tasks.reload()).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks.data, canManage, live, ended, project.name]);

  async function act(a, status, text, done) {
    if (!(await confirmDialog({ title: status === "Released" ? "Release From Task" : "Complete", message: text, confirmLabel: status === "Released" ? "Release" : "Complete" }))) return;
    try { await updateTaskAssignment(a.name, { status, ...(status === "Completed" ? { progress: 100 } : {}) }); if (status === "Completed") await settleTask(a.task); notify({ tone: "success", title: done }); reload(); } catch (e) { notify({ title: "Couldn't Update", message: errMsg(e, "The server refused it.") }); }
  }

  return (
    <Panel title="Tasks" hint={budget ? `${hrs(planned)} of ${hrs(budget)} budget planned across tasks` : "Planned hours, dates and who works on each task"}
      action={canManage && live ? <Button onClick={() => setModal({ kind: "task" })}><Plus size={14} /> New Task</Button> : null}>
      {budget > 0 && <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-2)]"><div className="h-full rounded-full" style={{ width: `${Math.min(100, (planned / budget) * 100)}%`, background: planned > budget ? "var(--color-red-hover)" : "#2563eb" }} /></div>}
      {budget > 0 && <p className="mb-4 text-[11.5px] text-[var(--color-text-muted)]">Split: {Object.entries(TYPE_SHARE).map(([k, v]) => `${k} ${v}% (${hrs(budget * v / 100)})`).join(" · ")}</p>}
      <Async state={tasks}>
        {() => list.length === 0 ? (
          <div>
            <Empty icon={ListChecks} text={ended ? "This project had no tasks." : live ? "No tasks yet. Tasks synced from GitHub will appear here." : "Tasks can be added once the project is Active."} />
          </div>
        ) : (
          <div className="space-y-5">
            {hiddenClosed > 0 && <p className="text-[11.5px] text-[var(--color-text-muted)]">{hiddenClosed} closed GitHub issue{hiddenClosed === 1 ? "" : "s"} not shown.</p>}
            {taskGroups.map(([label, items]) => {
              const isOpen = Boolean(openPhases[label]);
              const openTasks = items.filter((t) => t.status !== "Completed");
              const isPhase = PROJECT_PHASES.includes(label);
              return (
              <div key={label}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => togglePhase(label)}
                  onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); togglePhase(label); } }}
                  className="group flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 shadow-sm transition hover:border-[var(--color-red)] hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-red)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-red-wash)] text-[12px] font-bold text-[var(--color-red)]">{phaseNo(label)}</span>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-[var(--color-text)]">{phaseName(label)}</p>
                      <p className="text-[11.5px] text-[var(--color-text-muted)]">{items.length} {items.length === 1 ? "task" : "tasks"}{items.length > 0 ? ` · ${openTasks.length} open` : ""}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isPhase && canManage && live && (
                      <>
                        <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setModal({ kind: "subtask", parent: groupOf(label) }); }}><Plus size={13} /> Sub Task</Button>
                        <Button variant="secondary" size="sm" disabled={!groupOf(label)} onClick={(e) => { e.stopPropagation(); setModal({ kind: "phase", label, group: groupOf(label), tasks: openTasks }); }}><UserPlus size={13} /> Assign Phase</Button>
                      </>
                    )}
                    <span className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--color-text-muted)] transition group-hover:bg-[var(--color-surface-2)]">
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </div>
                </div>
                {isOpen && items.length === 0 && <p className="mt-2 rounded-lg bg-[var(--color-surface-2)] px-4 py-3 text-[12.5px] text-[var(--color-text-faint)]">No tasks in this phase yet.</p>}
                {isOpen && items.length > 0 && <div className="mt-2 divide-y divide-[var(--color-border)] rounded-xl border border-[var(--color-border)]">
            {items.map((t) => {
              const people = rows.filter((a) => a.task === t.name);
              const capped = cappedHours(rows, t.name);
              const plan = Number(t.expected_time) || 0;
              const parent = list.find((x) => x.name === t.parent_task);
              return (
                <div key={t.name} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-medium text-[var(--color-text)] ${t.status === "Cancelled" ? "line-through opacity-60" : ""}`}>{t.subject}</span>
                        <span className="rounded border border-[var(--color-border)] px-1.5 py-px text-[10.5px] text-[var(--color-text-muted)]">{t.custom_task_type || "Development"}</span>
                        {Number(t.is_milestone) === 1 && <span className="inline-flex items-center gap-1 rounded bg-[color-mix(in_srgb,var(--color-amber)_15%,transparent)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--color-amber)]"><Flag size={10} /> Milestone</span>}
                        {Number(t.is_group) === 1 && <span className="rounded border border-[var(--color-border)] px-1.5 py-px text-[10.5px] text-[var(--color-text-muted)]">Group</span>}
                        {!nonBillable && "custom_billable" in t && !Number(t.custom_billable) && <span className="rounded border border-[var(--color-border)] px-1.5 py-px text-[10.5px] text-[var(--color-text-muted)]">Non-billable hours</span>}
                        <span className="text-[11px] text-[var(--color-text-faint)]">{t.priority} · {t.status}</span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{[parent && `Under ${parent.subject}`, `${dmy(t.exp_start_date) || "—"} → ${dmy(t.exp_end_date) || "—"}`, `${hrs(plan)} planned`, !Number(t.is_group) && `${hrs(capped)} given to people`, `${Math.round(Number(t.progress) || 0)}% done`].filter(Boolean).join(" · ")}</p>
                    </div>
                    {canManage && live && t.status !== "Cancelled" && (
                      <div className="flex items-center gap-1.5">
                        {!Number(t.is_group) && t.status !== "Completed" && <Button variant="secondary" size="sm" onClick={() => completeTask(t)}><CheckCheck size={13} /> Complete</Button>}
                        <Button variant="ghost" size="sm" onClick={() => setModal({ kind: "task", task: t })}>Edit</Button>
                      </div>
                    )}
                  </div>
                  {people.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {people.map((a) => (
                        <div key={a.name} className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-[12px]">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: TA_TONE[a.status] }} />
                          <span className="font-medium text-[var(--color-text)]">{a.employee_name || nameOf(a.assignee)}</span>
                          <span className="text-[var(--color-text-muted)]">{a.max_hours ? `${hrs(a.max_hours)} planned · ` : ""}{Math.round(Number(a.progress) || 0)}%{a.status !== "Active" ? ` · ${a.status}` : ""}</span>
                          {canManage && live && a.status === "Active" && (
                            <RowMenu items={[
                              { label: "Mark Complete", icon: CheckCheck, onClick: () => act(a, "Completed", `Mark ${a.employee_name}'s part of ${t.subject} complete?`, "Marked complete.") },
                              { label: "Release From Task", icon: UserMinus, danger: true, onClick: () => act(a, "Released", `Release ${a.employee_name} from ${t.subject}? Their unused hours go back to the task.`, "Released from the task.") },
                            ]} />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
                </div>}
              </div>
              );
            })}
          </div>
        )}
      </Async>
      {modal?.kind === "task" && <TaskModal project={project} task={modal.task} planned={planned} onClose={() => setModal(null)} onSaved={(m) => { setModal(null); notify({ tone: "success", title: m }); reload(); }} />}
      {modal?.kind === "subtask" && <TaskModal project={project} parent={modal.parent} planned={planned} onClose={() => setModal(null)} onSaved={(m) => { setModal(null); notify({ tone: "success", title: m }); reload(); }} />}
      {modal?.kind === "phase" && <AssignPhaseModal project={project} label={modal.label} group={modal.group} tasks={modal.tasks} team={team} rows={rows} nameOf={nameOf} onClose={() => setModal(null)} onSaved={(m) => { setModal(null); notify({ tone: "success", title: m }); reload(); }} />}
    </Panel>
  );
}

/** Create or edit a task: name, parent / milestone, dates inside the project, planned hours inside the budget, priority. */
function TaskModal({ project, task, planned, parent, onClose, onSaved }) {
  const t = task || {};
  const nonBillable = project.custom_billing_type === "Non-Billable";
  const [f, setF] = useState({
    subject: t.subject || "", type: t.custom_task_type || "Development", is_group: Number(t.is_group) === 1, is_milestone: Number(t.is_milestone) === 1,
    start: t.exp_start_date || project.expected_start_date || "", end: t.exp_end_date || project.expected_end_date || "", hours: t.expected_time ?? "", priority: t.priority || "Medium",
    billable: nonBillable ? false : t.custom_billable === undefined ? true : Number(t.custom_billable) === 1, description: t.name ? String(t.description || "").replace(/<[^>]+>/g, "") : "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const budget = Number(project.custom_budget_hours) || 0;
  const others = planned - (t.name && !Number(t.is_group) ? Number(t.expected_time) || 0 : 0);

  async function submit(e) {
    e.preventDefault();
    const hours = Number(f.hours) || 0;
    if (f.start && project.expected_start_date && f.start < project.expected_start_date) return setErr(`The task can't start before the project (${dmy(project.expected_start_date)}).`);
    if (f.end && project.expected_end_date && f.end > project.expected_end_date) return setErr(`The task can't end after the project (${dmy(project.expected_end_date)}).`);
    if (f.start && f.end && f.end < f.start) return setErr("The end date can't be before the start date.");
    if (!f.is_group && !(hours > 0)) return setErr("Enter the planned hours.");
    if (!f.is_group && budget && others + hours > budget) return setErr(`That would plan ${hrs(others + hours)} across tasks, over the project's ${hrs(budget)} budget (${hrs(others)} already planned).`);
    setBusy(true);
    setErr("");
    try {
      await saveTask(t.name, {
        subject: f.subject.trim(), custom_task_type: f.type, project: project.name, is_group: f.is_group ? 1 : 0, is_milestone: f.is_milestone ? 1 : 0,
        exp_start_date: f.start || null, exp_end_date: f.end || null, expected_time: f.is_group ? 0 : hours, priority: f.priority, custom_billable: f.billable ? 1 : 0, description: f.description.trim() || null,
        ...(!t.name && parent ? { parent_task: parent.name } : {}),
      });
      onSaved(t.name ? "Task updated." : `Task ${f.subject.trim()} created.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the task."));
      setBusy(false);
    }
  }

  return (
    <Modal title={t.name ? `Edit ${t.subject}` : "New Task"} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_190px_150px]">
          <Field label="Task Name"><input required className={inputCls} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="e.g. GL configuration" /></Field>
          <Field label="Task Type"><select className={inputCls} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TASK_TYPES.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Priority"><select className={inputCls} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <DateField label="Start" value={f.start} onChange={(v) => setF({ ...f, start: v })} />
          <DateField label="End" value={f.end} onChange={(v) => setF({ ...f, end: v })} />
          <Field label="Planned Hours" hint={budget ? `${hrs(Math.max(0, budget - others))} of the total hours left` : undefined}><input type="number" min="0" step="0.5" disabled={f.is_group} className={inputCls} value={f.is_group ? "" : f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} placeholder={f.is_group ? "Sum of sub-tasks" : ""} /></Field>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[12.5px] text-[var(--color-text)]">
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_milestone} onChange={(e) => setF({ ...f, is_milestone: e.target.checked })} /> Milestone</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_group} onChange={(e) => setF({ ...f, is_group: e.target.checked })} /> Group task (has sub-tasks)</label>
          <label className={`flex items-center gap-2 ${nonBillable ? "opacity-50" : ""}`}><input type="checkbox" disabled={nonBillable} checked={f.billable} onChange={(e) => setF({ ...f, billable: e.target.checked })} /> Billable hours{nonBillable ? " (project is non-billable)" : ""}</label>
        </div>
        <Field label="Description (Optional)"><textarea rows={2} className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : t.name ? "Save" : "Create Task"}</Button></div>
      </form>
    </Modal>
  );
}

/** Assign one person to a phase. The person goes on every open sub-task; if the phase has none, a sub-task is created first, since a phase itself can't be assigned. */
function AssignPhaseModal({ project, label, group, tasks, team, rows, nameOf, onClose, onSaved }) {
  const empty = tasks.length === 0;
  // Dates to check allocations against: the open sub-tasks, or the whole project for a new sub-task.
  const spans = empty ? [{ exp_start_date: project.expected_start_date, exp_end_date: project.expected_end_date }] : tasks;
  const overlaps = (a) => spans.some((task) => (!task.exp_start_date || (a.end || a.eta) >= task.exp_start_date) && (!task.exp_end_date || a.start <= task.exp_end_date));
  const choices = useMemo(() => team.filter((a) => ["Open", "Working", "Pending Review", "Overdue"].includes(a.status) && overlaps(a)), [team, tasks]);
  const [f, setF] = useState({ allocation: "", subject: "", hours: "", cap: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const targets = f.allocation && !empty ? tasks.filter((t) => !rows.some((r) => r.task === t.name && r.allocation === f.allocation && r.status === "Active")) : [];
  const skipped = tasks.length - targets.length;

  async function submit(e) {
    e.preventDefault();
    if (!f.allocation) return setErr("Choose who works on the phase.");
    const pick = choices.find((a) => a.name === f.allocation);
    const cap = Number(f.cap) || 0;
    const assignment = { allocation: f.allocation, assignee: pick?.assignees[0] || "", max_hours: cap || null, note: f.note.trim() || null };
    setBusy(true);
    setErr("");
    try {
      if (empty) {
        const hours = Number(f.hours) || 0;
        if (!f.subject.trim()) throw new Error("Name the sub-task.");
        if (!(hours > 0)) throw new Error("Enter the planned hours for the sub-task.");
        const made = await saveTask(null, { subject: f.subject.trim(), project: project.name, parent_task: group.name, custom_task_type: "Development", is_group: 0, expected_time: hours, exp_start_date: project.expected_start_date || null, exp_end_date: project.expected_end_date || null, priority: "Medium", custom_billable: project.custom_billing_type === "Non-Billable" ? 0 : 1 });
        await assignTask({ ...assignment, project: project.name, task: made.name });
        return onSaved(`Sub-task ${f.subject.trim()} created and assigned in ${label}.`);
      }
      if (targets.length === 0) return setErr("This person is already on every open task in this phase.");
      const results = await Promise.allSettled(targets.map((t) => assignTask({ ...assignment, project: project.name, task: t.name })));
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length === 0) return onSaved(`Assigned to ${targets.length} task${targets.length === 1 ? "" : "s"} in ${label}.`);
      setErr(`${targets.length - failed.length} assigned, ${failed.length} failed. ${errMsg(failed[0].reason, "The server refused some of them.")}`);
      setBusy(false);
    } catch (x) {
      setErr(errMsg(x, "Couldn't assign the phase."));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Assign Phase · ${label}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {empty
          ? <p className="text-[12px] text-[var(--color-text-muted)]">This phase has no sub-tasks yet. Name one; it is created in this phase and the person is assigned to it.</p>
          : <p className="text-[12px] text-[var(--color-text-muted)]">{tasks.length} open sub-task{tasks.length === 1 ? "" : "s"} in this phase. The person is added to each one.</p>}
        {choices.length === 0 ? <Notice tone="info">No one is allocated to this project for the dates. Allocate the person to the project first (Allocations), then assign the phase.</Notice> : (
          <Field label="Team Member (Their Allocation)">
            <select className={inputCls} value={f.allocation} onChange={(e) => setF({ ...f, allocation: e.target.value })}>
              <option value="">Choose…</option>
              {choices.map((a) => <option key={a.name} value={a.name}>{a.employee?.employee_name || nameOf(a.assignees[0])} - {a.role} ({a.allocationPct}%, {dmy(a.start)} – {dmy(a.eta)})</option>)}
            </select>
          </Field>
        )}
        {empty && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_150px]">
            <Field label="Sub-task Name"><input className={inputCls} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="e.g. Write the solution design" /></Field>
            <Field label="Planned Hours"><input type="number" min="0" step="0.5" className={inputCls} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
          </div>
        )}
        {!empty && f.allocation && <p className="text-[12px] text-[var(--color-text-muted)]">Will assign to {targets.length} task{targets.length === 1 ? "" : "s"}{skipped > 0 ? `; ${skipped} already has them` : ""}.</p>}
        {!empty && <Field label="Hours Planned per Task (Optional)"><input type="number" min="0" step="0.5" className={inputCls} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>}
        <Field label="Note (Optional)"><input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !choices.length}>{busy ? "Assigning…" : empty ? "Create & Assign" : "Assign Phase"}</Button></div>
      </form>
    </Modal>
  );
}

/** Change a person's maximum hours on a task (within the task's planned hours). */
function CapModal({ a, task, rows, onClose, onSaved }) {
  const plan = Number(task.expected_time) || 0;
  const others = cappedHours(rows, task.name, a.name);
  const [cap, setCap] = useState(String(a.max_hours));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    const v = Number(cap) || 0;
    if (!(v > 0)) return setErr("Enter the maximum hours.");
    if (others + v > plan + 0.001) return setErr(`The caps would total ${hrs(others + v)}, over the task's ${hrs(plan)} planned hours. Raise the task's planned hours first.`);
    setBusy(true);
    try { await updateTaskAssignment(a.name, { max_hours: v }); onSaved(`Cap updated to ${hrs(v)}.`); } catch (x) { setErr(errMsg(x, "Couldn't update the cap.")); setBusy(false); }
  }
  return (
    <Modal title={`Update Cap · ${a.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{task.subject}: {hrs(plan)} planned, {hrs(others)} given to others.</p>
        <Field label="Maximum Hours"><input type="number" min="0.5" step="0.5" className={inputCls} value={cap} onChange={(e) => setCap(e.target.value)} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Update Cap"}</Button></div>
      </form>
    </Modal>
  );
}
