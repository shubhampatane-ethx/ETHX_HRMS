// HR › Attendance › Shifts: the shift types (start and end of the working day) and which shift each employee works, from a
// date. An employee's late mark and their punch-out reminders follow their shift; without one, their company's office hours
// apply. Shift Type and Shift Assignment are ERPNext's own doctypes; this page only creates them.
import { useState } from "react";
import { Clock, Plus, Users } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Button, DateField } from "../../components/ui/primitives";
import { Async, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, useAsync } from "../../lib/employeePortal";
import { toMinutes, toClock } from "../../lib/officeHours";

const hhmm = (t) => (t ? toClock(toMinutes(t)) : "");

export default function Shifts() {
  const types = useAsync(() => frappe.getList("Shift Type", { fields: ["name", "start_time", "end_time"], orderBy: "name asc", limit: 0 }), []);
  const assignments = useAsync(() => frappe.getList("Shift Assignment", { filters: [["docstatus", "=", 1]], fields: ["name", "employee", "employee_name", "shift_type", "start_date", "end_date", "status"], orderBy: "start_date desc", limit: 0 }).catch(() => []), []);
  const people = useAsync(() => frappe.getList("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name"], orderBy: "employee_name asc", limit: 0 }), []);
  const [tab, setTab] = useState("types");
  const [open, setOpen] = useState(null); // "type" | "assign" | null
  const [msg, setMsg] = useState(null);

  const done = (text) => { setOpen(null); setMsg({ ok: true, text }); types.reload(); assignments.reload(); };

  return (
    <div className="space-y-5">
      <PageHeader icon={Clock} title="Shifts" subtitle="Working hours by shift, and the shift each employee works from a date"
        actions={<div className="flex gap-2">
          <Button variant="secondary" onClick={() => setOpen("type")}><Plus size={14} /> New Shift</Button>
          <Button onClick={() => setOpen("assign")}><Users size={14} /> Assign Shift</Button>
        </div>} />
      {msg && <Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice>}
      <div className="flex gap-2 text-[12.5px]">
        {[["types", "Shifts"], ["assigned", "Who Works Which Shift"]].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-lg border px-3 py-1.5 ${tab === id ? "border-[var(--color-red)] text-[var(--color-red-hover)]" : "border-[var(--color-border)] text-[var(--color-text-muted)]"}`}>{label}</button>
        ))}
      </div>

      {tab === "types" && (
        <Panel hint="An employee with no shift follows their company's office hours (set in Company settings).">
          <Async state={types}>
            {(rows) => <Grid rows={rows} empty="No shifts yet. Create one, for example 09:00 – 18:00." columns={[
              { key: "name", label: "Shift", render: (s) => <b className="font-medium">{s.name}</b> },
              { key: "start_time", label: "Starts", render: (s) => hhmm(s.start_time) || "—" },
              { key: "end_time", label: "Ends", render: (s) => hhmm(s.end_time) || "—" },
            ]} />}
          </Async>
        </Panel>
      )}

      {tab === "assigned" && (
        <Panel hint="Each person works one shift at a time. A new assignment ends the one before it when HR sets an end date.">
          <Async state={assignments}>
            {(rows) => <Grid rows={rows} empty="No shifts assigned yet." columns={[
              { key: "employee_name", label: "Employee", render: (a) => <b className="font-medium">{a.employee_name || a.employee}</b> },
              { key: "shift_type", label: "Shift" },
              { key: "start_date", label: "From", render: (a) => dmy(a.start_date) },
              { key: "end_date", label: "To", render: (a) => dmy(a.end_date) || "Ongoing" },
            ]} />}
          </Async>
        </Panel>
      )}

      {open === "type" && <NewShift onClose={() => setOpen(null)} onSaved={(name) => done(`Shift ${name} saved.`)} />}
      {open === "assign" && <AssignShift shifts={types.data || []} people={people.data || []} onClose={() => setOpen(null)} onSaved={(text) => done(text)} />}
    </div>
  );
}

function NewShift({ onClose, onSaved }) {
  const [f, setF] = useState({ name: "", start: "09:00", end: "18:00" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim()) return setErr("Name the shift.");
    if (toMinutes(f.end) <= toMinutes(f.start)) return setErr("The shift must end after it starts, on the same day.");
    setBusy(true);
    setErr("");
    try {
      await frappe.createDoc("Shift Type", { name: f.name.trim(), start_time: `${f.start}:00`, end_time: `${f.end}:00` });
      onSaved(f.name.trim());
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the shift."));
      setBusy(false);
    }
  }
  return (
    <Modal title="New Shift" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Shift Name"><input required className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. UK shift 14:00 – 23:00" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts At"><input type="time" required className={inputCls} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="Ends At"><input type="time" required className={inputCls} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        </div>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Shift"}</Button></div>
      </form>
    </Modal>
  );
}

function AssignShift({ shifts, people, onClose, onSaved }) {
  const [f, setF] = useState({ employee: "", shift: "", from: "", to: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!f.employee || !f.shift || !f.from) return setErr("Choose the person, the shift and the start date.");
    if (f.to && f.to < f.from) return setErr("The end date can't be before the start date.");
    setBusy(true);
    setErr("");
    try {
      const saved = await frappe.createDoc("Shift Assignment", { employee: f.employee, shift_type: f.shift, start_date: f.from, end_date: f.to || null });
      await frappe.submitDoc(saved);
      const who = people.find((p) => p.name === f.employee)?.employee_name || f.employee;
      onSaved(`${who} now works ${f.shift} from ${dmy(f.from)}${f.to ? ` to ${dmy(f.to)}` : ""}.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't assign the shift. Check that the person has no overlapping shift for those dates."));
      setBusy(false);
    }
  }
  return (
    <Modal title="Assign Shift" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Employee">
          <select required className={inputCls} value={f.employee} onChange={(e) => setF({ ...f, employee: e.target.value })}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.name} value={p.name}>{p.employee_name || p.name}</option>)}
          </select>
        </Field>
        <Field label="Shift">
          <select required className={inputCls} value={f.shift} onChange={(e) => setF({ ...f, shift: e.target.value })}>
            <option value="">Choose…</option>
            {shifts.map((s) => <option key={s.name} value={s.name}>{s.name} ({hhmm(s.start_time)} – {hhmm(s.end_time)})</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <DateField label="From" value={f.from} onChange={(v) => setF({ ...f, from: v })} />
          <DateField label="To (Optional)" value={f.to} onChange={(v) => setF({ ...f, to: v })} />
        </div>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Assigning…" : "Assign Shift"}</Button></div>
      </form>
    </Modal>
  );
}
