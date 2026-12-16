// Admin › Settings › Project & Time Rules: the shared rules projects, allocations and timesheets follow (daily hour
// limit, budget warning and critical thresholds, reminder day, future-entry and work-note rules, allocation override).
import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { Button, Card } from "../../components/ui/primitives";
import { Field, inputCls, Notice } from "../../components/employee/EmployeeShell";
import { errMsg, useAsync } from "../../lib/employeePortal";
import { getProjectRules, saveProjectRules, WEEKDAYS } from "../../lib/projectFlow";
import { notify } from "../../components/ui/dialogs";

export default function ProjectRules() {
  const rules = useAsync(getProjectRules, []);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (rules.data && !f) setF(rules.data); }, [rules.data, f]);
  const set = (k, v) => setF({ ...f, [k]: v });

  async function save(e) {
    e.preventDefault();
    const limit = Number(f.daily_hour_limit);
    const warn = Number(f.budget_warning_pct);
    const crit = Number(f.budget_critical_pct);
    if (!(limit > 0 && limit <= 24)) return setErr("The daily hour limit must be between 0 and 24 hours.");
    if (!(warn > 0 && crit > 0)) return setErr("Give both budget thresholds as percentages.");
    if (warn >= crit) return setErr("The warning threshold must be below the critical one.");
    setBusy(true);
    setErr("");
    try {
      await saveProjectRules({ daily_hour_limit: limit, budget_warning_pct: warn, budget_critical_pct: crit, reminder_day: f.reminder_day, allow_future_entries: f.allow_future_entries ? 1 : 0, require_description: f.require_description ? 1 : 0, allow_over_allocation: f.allow_over_allocation ? 1 : 0 });
      notify({ tone: "success", title: "Project & time rules saved." });
      rules.reload();
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the rules. They are set up the next time the Administrator signs in - try again after that."));
    }
    setBusy(false);
  }

  const check = (k, label, hint) => (
    <label className="flex items-start gap-2.5 rounded-lg border border-[var(--color-border)] p-3">
      <input type="checkbox" className="mt-0.5" checked={Boolean(Number(f[k]))} onChange={(e) => set(k, e.target.checked ? 1 : 0)} />
      <span><span className="block text-[13px] font-medium text-[var(--color-text)]">{label}</span><span className="block text-[11.5px] text-[var(--color-text-muted)]">{hint}</span></span>
    </label>
  );

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"><Timer size={17} /></span>
        <div>
          <h3 className="text-[14px] font-semibold text-[var(--color-text)]">Project &amp; Time Rules</h3>
          <p className="text-[12px] text-[var(--color-text-muted)]">Shared rules for projects, allocations and timesheets. Only the Administrator changes them.</p>
        </div>
      </div>
      {!f ? <p className="text-[13px] text-[var(--color-text-muted)]">Loading…</p> : (
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Daily Hour Limit" hint="Most billable hours one person can log in a day. Non-billable time fills the rest, up to 24 h in total"><input type="number" min="1" max="24" step="0.5" className={inputCls} value={f.daily_hour_limit} onChange={(e) => set("daily_hour_limit", e.target.value)} /></Field>
            <Field label="Budget Warning (%)" hint="Of a project's total hours allocated"><input type="number" min="1" max="200" className={inputCls} value={f.budget_warning_pct} onChange={(e) => set("budget_warning_pct", e.target.value)} /></Field>
            <Field label="Budget Critical (%)" hint="Of a project's total hours allocated"><input type="number" min="1" max="300" className={inputCls} value={f.budget_critical_pct} onChange={(e) => set("budget_critical_pct", e.target.value)} /></Field>
            <Field label="Timesheet Reminder Day"><select className={inputCls} value={f.reminder_day} onChange={(e) => set("reminder_day", e.target.value)}>{WEEKDAYS.map((d) => <option key={d}>{d}</option>)}</select></Field>
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {check("require_description", "Work Note Required", "Every time entry needs a short note of the work done.")}
            {check("allow_future_entries", "Allow Future Dates", "Time can be entered for days that haven't happened yet.")}
            {check("allow_over_allocation", "Allow Over-Allocation", "Allocations over 100% of someone's day are allowed when a reason is recorded.")}
          </div>
          {err && <Notice>{err}</Notice>}
          <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Configuration"}</Button></div>
        </form>
      )}
    </Card>
  );
}
