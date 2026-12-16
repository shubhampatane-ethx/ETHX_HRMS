// Admin › Settings › Default Task List: the tasks every new project starts with. Managers can change a project's
// tasks afterwards on its Tasks page; this list only sets the starting point.
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ListChecks, Plus, Trash2 } from "lucide-react";
import { Button, Card } from "../../components/ui/primitives";
import { inputCls, Notice } from "../../components/employee/EmployeeShell";
import { errMsg, useAsync } from "../../lib/employeePortal";
import { cleanTaskList, getDefaultTaskList, saveDefaultTaskList, STANDARD_TASK_LIST } from "../../lib/projectTaskTemplate";
import { TASK_TYPES } from "../../lib/projectRoleSetup";
import { confirmDialog, notify } from "../../components/ui/dialogs";

const blank = () => ({ subject: "", type: "Development", hours: 0 });

export default function DefaultTaskList() {
  const saved = useAsync(getDefaultTaskList, []);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (saved.data && !rows) setRows(saved.data.map((t) => ({ ...t }))); }, [saved.data, rows]);

  const set = (i, k, v) => setRows(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
  };
  const total = (rows || []).reduce((n, t) => n + (Number(t.hours) || 0), 0);

  async function save(e) {
    e.preventDefault();
    const clean = cleanTaskList(rows);
    if (!clean.length) return setErr("Add at least one task to the list.");
    if (rows.some((r) => !String(r.subject || "").trim())) return setErr("Every row needs a task name, or remove the empty row.");
    setBusy(true);
    setErr("");
    try {
      await saveDefaultTaskList(clean);
      notify({ tone: "success", title: "Default task list saved", message: "New projects will start with these tasks." });
      saved.reload();
      setRows(null);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the task list. Try again."));
    }
    setBusy(false);
  }

  async function reset() {
    if (!(await confirmDialog({ title: "Reset Task List", message: "Replace the list with the standard nine tasks? Your changes here are lost until you save again.", confirmLabel: "Reset", danger: true }))) return;
    setRows(cleanTaskList(STANDARD_TASK_LIST));
  }

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"><ListChecks size={17} /></span>
        <div>
          <h3 className="text-[14px] font-semibold text-[var(--color-text)]">Default Task List</h3>
          <p className="text-[12px] text-[var(--color-text-muted)]">Every new project starts with these tasks, in this order. Managers can change them per project afterwards.</p>
        </div>
      </div>
      {!rows ? <p className="text-[13px] text-[var(--color-text-muted)]">Loading…</p> : (
        <form onSubmit={save} className="space-y-3">
          <div className="hidden grid-cols-[1fr_200px_110px_auto] gap-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)] md:grid">
            <span>Task</span><span>Task Type</span><span>Planned Hours</span><span />
          </div>
          {rows.map((t, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--color-border)] p-2 md:grid-cols-[1fr_200px_110px_auto] md:items-center">
              <input className={inputCls} value={t.subject} placeholder="Task name" onChange={(e) => set(i, "subject", e.target.value)} aria-label={`Task ${i + 1} name`} />
              <select className={inputCls} value={t.type} onChange={(e) => set(i, "type", e.target.value)} aria-label={`Task ${i + 1} type`}>
                {TASK_TYPES.map((x) => <option key={x}>{x}</option>)}
              </select>
              <input type="number" min="0" step="0.5" className={inputCls} value={t.hours} onChange={(e) => set(i, "hours", e.target.value)} aria-label={`Task ${i + 1} planned hours`} />
              <div className="flex items-center justify-end gap-1.5">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} title="Move up" aria-label="Move up" className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] disabled:opacity-40"><ArrowUp size={14} /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} title="Move down" aria-label="Move down" className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] disabled:opacity-40"><ArrowDown size={14} /></button>
                <button type="button" onClick={() => setRows(rows.filter((_, n) => n !== i))} title="Remove this task" aria-label="Remove this task" className="flex h-8 items-center gap-1 rounded-md border border-[var(--color-border)] px-2 text-[12px] text-[var(--color-text-muted)] hover:!text-[var(--color-red-hover)]"><Trash2 size={13} /> Remove</button>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRows([...rows, blank()])}><Plus size={13} /> Add Task</Button>
            <span className="text-[12px] text-[var(--color-text-muted)]">{rows.length} task{rows.length === 1 ? "" : "s"} · {total} planned hours in total</span>
          </div>
          {err && <Notice>{err}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={reset} disabled={busy}>Reset to Standard List</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Task List"}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
