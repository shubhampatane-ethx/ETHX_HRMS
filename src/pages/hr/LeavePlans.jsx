// HR › Leave › Leave Plans. A plan says how many days of each leave type a group of employees gets in a year (casual 8,
// sick 6, ...), so entitlements come from the plan and not from numbers typed per person. Each employee is given a plan
// on their record; "Create leave for the year" makes their Leave Allocations, leaving alone any leave type that is
// already allocated for those dates.
import { useState } from "react";
import { Pencil, Plus, Wand2, X } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Button, DateField } from "../../components/ui/primitives";
import { Async, Field, Grid, inputCls, Modal, Notice, Panel } from "../../components/employee/EmployeeShell";
import { errMsg, isoDate, listTry, useAsync } from "../../lib/employeePortal";
import { alertDialog, confirmDialog } from "../../components/ui/dialogs";
import { LEAVE_PLAN, LEAVE_PLAN_LINE } from "../../lib/leavePlanSetup";

const EDIT_BTN = "text-[12px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:underline";

/** Plans with their leave days, the active employees with the plan on their record, and the site's leave types. */
async function loadAll() {
  const [plans, lines, employees, leaveTypes] = await Promise.all([
    frappe.getList(LEAVE_PLAN, { fields: ["name", "plan_name", "description", "disabled"], orderBy: "plan_name asc", limit: 0 }).catch(() => []),
    frappe.getList(LEAVE_PLAN_LINE, { parent: LEAVE_PLAN, fields: ["parent", "leave_type", "days", "idx"], orderBy: "idx asc", limit: 0 }).catch(() => []),
    listTry("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name", "department", "company", "custom_leave_plan"], orderBy: "employee_name asc" }, ["name", "employee_name", "department", "company"]),
    frappe.getList("Leave Type", { fields: ["name"], orderBy: "name asc", limit: 0 }).catch(() => []),
  ]);
  const byPlan = {};
  for (const l of lines) (byPlan[l.parent] = byPlan[l.parent] || []).push({ leave_type: l.leave_type, days: Number(l.days) || 0 });
  return { plans: plans.map((p) => ({ ...p, lines: byPlan[p.name] || [] })), employees, leaveTypes: leaveTypes.map((t) => t.name) };
}

export default function LeavePlans() {
  const data = useAsync(loadAll, []);
  const [editing, setEditing] = useState(null); // null, {} for a new plan, or the plan being edited
  return (
    <div className="space-y-5">
      <Async state={data}>
        {(d) => (
          <>
            <Panel title="Leave Plans" hint="A plan sets the leave days each group gets in a year. Give each employee a plan below." action={<Button onClick={() => setEditing({})}><Plus size={14} /> New Plan</Button>}>
              <Grid rows={d.plans} rowKey={(p) => p.name} empty="No leave plans yet. Create one, for example White Collar or Blue Collar." columns={[
                { key: "plan_name", label: "Plan", render: (p) => <span>{p.plan_name}{p.disabled ? <span className="ml-2 text-[11px] text-[var(--color-text-faint)]">Disabled</span> : null}</span> },
                { key: "lines", label: "Leave Days a Year", render: (p) => (p.lines.length ? p.lines.map((l) => `${l.leave_type} ${l.days}`).join(" · ") : "—") },
                { key: "people", label: "People", render: (p) => d.employees.filter((e) => e.custom_leave_plan === p.name).length },
                { key: "_e", label: "", render: (p) => <button type="button" onClick={() => setEditing(p)} className={`${EDIT_BTN} inline-flex items-center gap-1`}><Pencil size={12} /> Edit</button> },
              ]} />
            </Panel>

            <AssignPanel employees={d.employees} plans={d.plans} onSaved={data.reload} />
            <ApplyPanel employees={d.employees} plans={d.plans} />

            {editing && <PlanModal plan={editing.name ? editing : null} leaveTypes={d.leaveTypes} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); data.reload(); }} />}
          </>
        )}
      </Async>
    </div>
  );
}

/** New or edited plan. The plan's name is its ID, so it can't change once saved. */
function PlanModal({ plan, leaveTypes, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    plan_name: plan?.plan_name || "",
    description: plan?.description || "",
    disabled: Boolean(plan?.disabled),
    lines: plan?.lines?.length ? plan.lines.map((l) => ({ leave_type: l.leave_type, days: String(l.days) })) : [{ leave_type: "", days: "" }],
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setLine = (i, k, v) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  const removeLine = (i) => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }));

  async function submit(e) {
    e.preventDefault();
    const lines = f.lines.filter((l) => l.leave_type).map((l) => ({ leave_type: l.leave_type, days: Number(l.days) || 0 }));
    if (!plan && !f.plan_name.trim()) return setErr("Give the plan a name.");
    if (!lines.length) return setErr("Add at least one leave type.");
    if (lines.some((l) => l.days < 0 || l.days > 365)) return setErr("Days must be between 0 and 365.");
    const types = lines.map((l) => l.leave_type);
    if (new Set(types).size !== types.length) return setErr("Each leave type can appear only once in a plan.");
    setBusy(true);
    setErr("");
    try {
      if (plan) await frappe.updateDoc(LEAVE_PLAN, plan.name, { description: f.description, disabled: f.disabled ? 1 : 0, lines });
      else await frappe.createDoc(LEAVE_PLAN, { plan_name: f.plan_name.trim(), description: f.description, disabled: f.disabled ? 1 : 0, lines });
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the plan."));
      setBusy(false);
    }
  }

  return (
    <Modal title={plan ? `Edit ${plan.plan_name}` : "New Leave Plan"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Plan Name">
          <input required={!plan} disabled={Boolean(plan)} className={inputCls} value={f.plan_name} onChange={(e) => set("plan_name", e.target.value)} placeholder="For example: White Collar (five-day week)" />
        </Field>
        <Field label="Description">
          <input className={inputCls} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <div className="space-y-2">
          <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Leave days a year</p>
          {f.lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_6rem_auto] items-center gap-2">
              <select className={inputCls} value={l.leave_type} onChange={(e) => setLine(i, "leave_type", e.target.value)}>
                <option value="">Choose leave type</option>
                {leaveTypes.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input type="number" min="0" max="365" step="0.5" className={inputCls} placeholder="Days" value={l.days} onChange={(e) => setLine(i, "days", e.target.value)} />
              <button type="button" title="Remove" onClick={() => removeLine(i)} className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-red-hover)]"><X size={14} /></button>
            </div>
          ))}
          <button type="button" onClick={() => setF((x) => ({ ...x, lines: [...x.lines, { leave_type: "", days: "" }] }))} className={`${EDIT_BTN} inline-flex items-center gap-1`}><Plus size={12} /> Add leave type</button>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]">
          <input type="checkbox" checked={f.disabled} onChange={(e) => set("disabled", e.target.checked)} /> Disabled (nobody new gets this plan)
        </label>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Plan"}</Button></div>
      </form>
    </Modal>
  );
}

/** Give each active employee a plan. Only the changed rows are saved. */
function AssignPanel({ employees, plans, onSaved }) {
  const [q, setQ] = useState("");
  const [changes, setChanges] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const original = (name) => employees.find((e) => e.name === name)?.custom_leave_plan || "";
  const current = (e) => (e.name in changes ? changes[e.name] : e.custom_leave_plan || "");
  const dirty = Object.keys(changes).filter((n) => changes[n] !== original(n));
  const rows = employees.filter((e) => !q || `${e.employee_name} ${e.name} ${e.department || ""}`.toLowerCase().includes(q.toLowerCase()));

  async function save() {
    setBusy(true);
    setErr("");
    try {
      for (const n of dirty) await frappe.updateDoc("Employee", n, { custom_leave_plan: changes[n] || null });
      setChanges({});
      setBusy(false);
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't save all the plan changes. Save again to retry the rest."));
      setBusy(false);
    }
  }

  return (
    <Panel title="Plan for Each Employee" hint="Each person's leave comes from the plan picked here." action={<Button disabled={!dirty.length || busy} onClick={save}>{busy ? "Saving…" : `Save ${dirty.length || ""} change${dirty.length === 1 ? "" : "s"}`}</Button>}>
      <input className={`${inputCls} mb-4 !w-64 !py-1`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      {err && <div className="mb-3"><Notice>{err}</Notice></div>}
      <Grid rows={rows} rowKey={(e) => e.name} empty="No active employees." columns={[
        { key: "employee_name", label: "Employee", render: (e) => <span>{e.employee_name}<span className="block text-[11px] text-[var(--color-text-faint)]">{[e.name, e.department].filter(Boolean).join(" · ")}</span></span> },
        { key: "plan", label: "Leave Plan", render: (e) => (
          <select className={`${inputCls} !py-1`} value={current(e)} onChange={(ev) => setChanges({ ...changes, [e.name]: ev.target.value })}>
            <option value="">No plan</option>
            {plans.map((p) => <option key={p.name} value={p.name}>{p.plan_name}{p.disabled ? " (disabled)" : ""}</option>)}
          </select>
        ) },
      ]} />
    </Panel>
  );
}

/**
 * Create the year's Leave Allocations for everyone with a plan. A leave type that already has an allocation
 * overlapping the chosen dates is left alone, so running it twice does nothing extra.
 */
function ApplyPanel({ employees, plans }) {
  const y = new Date().getFullYear();
  const [from, setFrom] = useState(`${y}-01-01`);
  const [to, setTo] = useState(`${y}-12-31`);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function apply() {
    if (!from || !to || to < from) return alertDialog({ tone: "error", message: "Choose a leave year that ends after it starts." });
    setBusy(true);
    setResult(null);
    try {
      const byName = Object.fromEntries(plans.map((p) => [p.name, p]));
      const people = employees.filter((e) => e.custom_leave_plan && byName[e.custom_leave_plan] && !byName[e.custom_leave_plan].disabled);
      if (!people.length) {
        setBusy(false);
        return alertDialog({ tone: "info", message: "No employee has a plan yet. Pick a plan for each person above first." });
      }
      const existing = await frappe.getList("Leave Allocation", { filters: [["employee", "in", people.map((e) => e.name)], ["docstatus", "<", 2], ["from_date", "<=", to], ["to_date", ">=", from]], fields: ["employee", "leave_type"], limit: 0 });
      const have = new Set(existing.map((a) => `${a.employee}|${a.leave_type}`));
      const todo = [];
      let skipped = 0;
      for (const e of people) {
        for (const l of byName[e.custom_leave_plan].lines) {
          if (!(l.days > 0)) continue;
          if (have.has(`${e.name}|${l.leave_type}`)) skipped += 1;
          else todo.push({ emp: e, leave_type: l.leave_type, days: l.days });
        }
      }
      setBusy(false);
      if (!todo.length) return alertDialog({ tone: "info", message: `Nothing to create: everyone's leave for ${from} to ${to} is already allocated.` });
      if (!(await confirmDialog({ title: "Create Leave for the Year?", message: `Create ${todo.length} leave allocation${todo.length === 1 ? "" : "s"} for ${from} to ${to}. ${skipped} already allocated ${skipped === 1 ? "is" : "are"} left as they are.`, confirmLabel: "Create" }))) return;

      setBusy(true);
      let created = 0;
      const failed = [];
      for (const t of todo) {
        try {
          const doc = await frappe.createDoc("Leave Allocation", { employee: t.emp.name, leave_type: t.leave_type, from_date: from, to_date: to, new_leaves_allocated: t.days, company: t.emp.company || undefined });
          await frappe.submitDoc(await frappe.getDoc("Leave Allocation", doc.name));
          created += 1;
        } catch (x) {
          failed.push(`${t.emp.employee_name || t.emp.name} (${t.leave_type}): ${errMsg(x, "not created")}`);
        }
      }
      setResult({ created, skipped, failed });
    } catch (x) {
      alertDialog({ tone: "error", message: errMsg(x, "Couldn't create the leave allocations.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Create Leave for the Year" hint="Creates each person's allocations from their plan for the dates below. Existing allocations are never changed.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <DateField label="Leave Year Starts" value={from} onChange={setFrom} required />
        <DateField label="Leave Year Ends" value={to} onChange={setTo} required />
        <Button onClick={apply} disabled={busy}><Wand2 size={14} /> {busy ? "Working…" : "Create Leave"}</Button>
      </div>
      {result && (
        <div className="mt-4 space-y-2">
          <Notice tone="info">
            Created {result.created} allocation{result.created === 1 ? "" : "s"}. {result.skipped} already existed.
          </Notice>
          {result.failed.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-[12px] text-[var(--color-red-hover)]">{result.failed.map((f) => <li key={f}>{f}</li>)}</ul>
          )}
        </div>
      )}
    </Panel>
  );
}
