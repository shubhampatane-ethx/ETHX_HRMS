// The two time requests an employee raises (Project & Time Management, stage 3): a cap extension on one of their
// tasks, and an adjustment to hours that were already approved. Both are decided by the project's manager.
import { useState } from "react";
import { Button } from "./ui/primitives";
import { Field, inputCls, Modal, Notice } from "./employee/EmployeeShell";
import { dmy, errMsg } from "../lib/employeePortal";
import { requestAdjustment, requestCap } from "../lib/projectTime";

const hrs = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })} h`;

/** Ask for more hours on a task. `need` (optional) pre-fills the hours short. */
export function CapRequestModal({ assignment, subject, cap, used, need, onClose, onSaved }) {
  const [f, setF] = useState({ extra: need ? String(Math.ceil(need * 4) / 4) : "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!(Number(f.extra) > 0)) return setErr("Enter how many extra hours you need.");
    setBusy(true);
    setErr("");
    try { await requestCap(assignment, Number(f.extra), f.reason.trim()); onSaved(`Asked for ${hrs(f.extra)} more on ${subject}. Your project manager will decide.`); } catch (x) { setErr(errMsg(x, "Couldn't send the request.")); setBusy(false); }
  }
  return (
    <Modal title={`Request Cap Extension · ${subject}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">Your cap is {hrs(cap)}; {hrs(used)} submitted so far.</p>
        <Field label="Extra Hours Needed"><input type="number" min="0.25" step="0.25" required className={inputCls} value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} /></Field>
        <Field label="Reason"><textarea rows={3} required className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Client added two more report formats to the scope" /></Field>
        <p className="text-[11px] text-[var(--color-text-faint)]">Until it's approved, keep this week's hours on the task within your cap (or save the timesheet as a draft).</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send Request"}</Button></div>
      </form>
    </Modal>
  );
}

/** Ask to change approved hours on one day of a timesheet line. `entries`: [{ date, detail, hours }]. */
export function AdjustmentModal({ timesheet, label, entries, onClose, onSaved }) {
  const [f, setF] = useState({ detail: entries[0]?.detail || "", hours: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const entry = entries.find((x) => x.detail === f.detail);
  async function submit(e) {
    e.preventDefault();
    const h = Number(f.hours);
    if (f.hours === "" || !(h >= 0 && h <= 24)) return setErr("Enter the corrected hours (0 to 24).");
    if (entry && Math.abs(h - Number(entry.hours)) < 0.001) return setErr("That's the same as the approved hours.");
    setBusy(true);
    setErr("");
    try { await requestAdjustment(timesheet, f.detail, h, f.reason.trim()); onSaved(`Adjustment for ${dmy(entry?.date)} sent for approval.`); } catch (x) { setErr(errMsg(x, "Couldn't send the request.")); setBusy(false); }
  }
  return (
    <Modal title={`Request Adjustment · ${label}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">These hours are approved and locked. A change needs your project manager's approval; the daily limit and your cap are checked again.</p>
        <Field label="Day"><select className={inputCls} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })}>{entries.map((x) => <option key={x.detail} value={x.detail}>{dmy(x.date)} - {hrs(x.hours)} approved</option>)}</select></Field>
        <Field label="Corrected Hours"><input type="number" min="0" max="24" step="0.25" required className={inputCls} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
        <Field label="Reason"><textarea rows={3} required className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Logged 8 h instead of 6 h by mistake" /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send Request"}</Button></div>
      </form>
    </Modal>
  );
}
