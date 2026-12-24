// Employee Portal › Resignation: resign with a reason, a proposed last working day (it defaults to the notice period), and
// the project. The reporting manager may agree with the date or ask for a longer notice; HR decides finally. Managers see
// their team's pending resignations here. The employee can withdraw while it is still waiting. HR decides under Lifecycle.
import { useState } from "react";
import { LogOut } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Async, Field, Grid, inputCls, Notice, PageHeader, Panel, StatusPill } from "../../components/employee/EmployeeShell";
import { Button, DateField, LinkField } from "../../components/ui/primitives";
import { confirmDialog, notify } from "../../components/ui/dialogs";
import { dmy, errMsg, isoDate, isWeekendDay, useAsync, weekendMsg } from "../../lib/employeePortal";

export default function Resignation() {
  const q = useAsync(() => frappe.callMethod("ethx_resignation", { action: "mine" }), []);

  async function withdraw(r) {
    if (!(await confirmDialog({ title: "Withdraw Resignation", message: "Withdraw your resignation? You stay with the company as before.", confirmLabel: "Withdraw" }))) return;
    try {
      await frappe.callMethod("ethx_resignation", { action: "withdraw", name: r.name });
      notify({ tone: "success", title: "Resignation Withdrawn." });
      q.reload();
    } catch (e) {
      notify({ title: "Couldn't Withdraw", message: errMsg(e, "The server refused it.") });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader icon={LogOut} title="Resignation" subtitle="Resign from the company and follow HR's decision" />
      <ExitDecision />
      <TeamResignations />
      <Async state={q}>
        {(d) => {
          const { employee, rows } = d;
          if (!employee) return <Notice>No employee record is linked to your login, so there is nothing to resign from. Ask HR to link it.</Notice>;
          const open = rows.find((r) => r.status === "Pending" || r.status === "Approved");
          return (
            <div className="space-y-5">
              {open ? (
                <Panel title={open.status === "Approved" ? "Your Resignation Was Approved" : "Waiting for Approval"}>
                  <div className="space-y-2 text-[13px] text-[var(--color-text)]">
                    <p><StatusPill status={open.status} /></p>
                    <p>Resigned on <b className="font-medium">{dmy(open.resignation_date)}</b> · Last working day <b className="font-medium">{dmy(open.last_working_day)}</b></p>
                    {open.project && <p className="text-[var(--color-text-muted)]">Project: {open.project}</p>}
                    <p className="whitespace-pre-wrap text-[var(--color-text-muted)]">Reason: {open.reason}</p>
                    {open.manager_decision && (
                      <p className="text-[var(--color-text-muted)]">
                        Reporting manager: {open.manager_decision}{open.manager_last_day ? ` · asks for a last working day of ${dmy(open.manager_last_day)}` : ""}{open.manager_note ? `. "${open.manager_note}"` : ""}
                      </p>
                    )}
                    {open.decision_note && <p className="text-[var(--color-text-muted)]">HR's note: {open.decision_note}</p>}
                    {open.status === "Pending"
                      ? <Button variant="secondary" onClick={() => withdraw(open)}>Withdraw Resignation</Button>
                      : <p className="text-[12px] text-[var(--color-text-muted)]">HR will take you through the exit checklist. To change your mind now, talk to HR.</p>}
                  </div>
                </Panel>
              ) : <ResignForm onSent={q.reload} defaultLast={d.default_last_day} manager={d.manager} noticeDays={d.notice_days} />}
              {rows.length > 0 && (
                <Panel title="History">
                  <Grid rows={rows} columns={[
                    { key: "resignation_date", label: "Resigned On", render: (r) => dmy(r.resignation_date) },
                    { key: "last_working_day", label: "Last Working Day", render: (r) => dmy(r.last_working_day) },
                    { key: "reason", label: "Reason", render: (r) => <span className="block max-w-[20rem] break-words text-[12px]">{r.reason}</span> },
                    { key: "status", label: "Status", render: (r) => <span><StatusPill status={r.status} />{r.decision_note && <span className="mt-1 block max-w-[14rem] break-words text-[11px] text-[var(--color-text-muted)]">{r.decision_note}</span>}</span> },
                  ]} />
                </Panel>
              )}
            </div>
          );
        }}
      </Async>
    </div>
  );
}

function ResignForm({ onSent, defaultLast, manager, noticeDays }) {
  const [f, setF] = useState({ last: defaultLast || "", reason: "", project: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    setErr("");
    if (!f.reason.trim()) return setErr("Give the reason for resigning.");
    if (!f.last) return setErr("Choose your proposed last working day.");
    if (f.last < isoDate()) return setErr("The last working day can't be in the past.");
    if (isWeekendDay(f.last)) return setErr(weekendMsg("The last working day"));
    setBusy(true);
    try {
      await frappe.callMethod("ethx_resignation", { action: "submit", reason: f.reason.trim(), last_working_day: f.last, ...(f.project ? { project: f.project } : {}) });
      notify({ tone: "success", title: "Resignation Sent to HR." });
      onSent();
    } catch (x) {
      setErr(errMsg(x, "Couldn't send your resignation."));
      setBusy(false);
    }
  }
  return (
    <Panel title="Submit Your Resignation" hint="Your reporting manager and HR respond to it. You can withdraw it while it is still waiting.">
      <form onSubmit={submit} className="max-w-xl space-y-3">
        <p className="text-[12.5px] text-[var(--color-text-muted)]">
          Reporting manager: <b className="font-medium text-[var(--color-text)]">{manager || "not set (HR will assign one)"}</b>
          {noticeDays ? ` · your last working day defaults to your notice period of ${noticeDays} days.` : ""}
        </p>
        <DateField label="Proposed Last Working Day" value={f.last} onChange={(v) => setF({ ...f, last: v })} required />
        <LinkField label="Project (Optional)" linkDoctype="Project" value={f.project} onChange={(v) => setF({ ...f, project: v })} frappe={frappe} />
        <Field label="Reason for Resigning"><textarea rows={4} required className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Why are you leaving?" /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Submit Resignation"}</Button></div>
      </form>
    </Panel>
  );
}

/** A reporting manager's view of their team's pending resignations: agree with the last working day, or ask for longer. */
function TeamResignations() {
  const q = useAsync(() => frappe.callMethod("ethx_resignation", { action: "team" }).catch(() => []), []);
  const rows = Array.isArray(q.data) ? q.data : [];
  if (!rows.length) return null;
  return (
    <Panel title="Your Team's Resignations" hint="Share your view on the last working day. HR makes the final decision.">
      <div className="space-y-3">
        {rows.map((r) => <TeamRow key={r.name} row={r} onDone={q.reload} />)}
      </div>
    </Panel>
  );
}

function TeamRow({ row, onDone }) {
  const [mode, setMode] = useState("");
  const [last, setLast] = useState(row.last_working_day);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function send(choice) {
    setErr("");
    if (choice === "longer") {
      if (!last) return setErr("Choose the longer last working day.");
      if (last <= row.last_working_day) return setErr("A longer notice must end after the proposed last working day.");
      if (isWeekendDay(last)) return setErr(weekendMsg("The last working day"));
      if (!note.trim()) return setErr("Say why a longer notice is needed.");
    } else if (!(await confirmDialog({ title: "Agree With the Date", message: `Agree that ${row.employee_name} leaves on ${dmy(row.last_working_day)}? HR still makes the final decision.`, confirmLabel: "Agree" }))) {
      return;
    }
    setBusy(true);
    try {
      await frappe.callMethod("ethx_resignation", { action: "manager", name: row.name, choice, note: note.trim(), ...(choice === "longer" ? { last_working_day: last } : {}) });
      notify({ tone: "success", title: choice === "agree" ? "Response Sent" : "Longer Notice Requested", message: "HR makes the final decision." });
      onDone();
    } catch (e) {
      setErr(errMsg(e, "Couldn't send your response."));
    }
    setBusy(false);
  }
  return (
    <div className="rounded-lg border border-[var(--color-border)] p-3 text-[13px]">
      <p className="font-medium text-[var(--color-text)]">{row.employee_name} · proposed last working day {dmy(row.last_working_day)}</p>
      {row.project && <p className="text-[12px] text-[var(--color-text-muted)]">Project: {row.project}</p>}
      <p className="mt-1 whitespace-pre-wrap text-[12px] text-[var(--color-text-muted)]">Reason: {row.reason}</p>
      {mode === "longer" ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <DateField label="Longer Last Working Day" value={last} onChange={setLast} required />
          <Field label="Why a Longer Notice?"><textarea rows={2} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("")}>Cancel</Button>
            <Button size="sm" disabled={busy} onClick={() => send("longer")}>{busy ? "Sending…" : "Send Longer Notice Request"}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => send("agree")}>Agree With the Date</Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setMode("longer")}>Ask for Longer Notice</Button>
        </div>
      )}
      {err && <p className="mt-2 text-[12px] text-[var(--color-red-hover)]">{err}</p>}
    </div>
  );
}

/** HR is waiting for the employee's decision on an exit: withdraw the resignation, or continue with the exit. */
function ExitDecision() {
  const q = useAsync(() => frappe.callMethod("ethx_exit_case", { action: "mine" }).catch(() => null), []);
  const pending = q.data;
  async function decide(choice) {
    const text = choice === "withdraw" ? "Withdraw your resignation? You stay with the company." : "Continue with your exit? HR will start clearance.";
    if (!(await confirmDialog({ title: choice === "withdraw" ? "Withdraw Resignation" : "Continue With Exit", message: text, confirmLabel: choice === "withdraw" ? "Withdraw" : "Continue" }))) return;
    try {
      await frappe.callMethod("ethx_exit_case", { action: "decide", name: pending.name, choice });
      notify({ tone: "success", title: choice === "withdraw" ? "Resignation Withdrawn" : "Exit Confirmed", message: "HR has been told your decision." });
      q.reload();
    } catch (e) {
      notify({ title: "Couldn't Save Your Decision", message: errMsg(e, "The server refused it.") });
    }
  }
  if (!pending) return null;
  return (
    <Panel title="Your Decision Is Needed" hint="HR has asked you to decide. Choose one and confirm.">
      <div className="space-y-3">
        <p className="text-[13px] text-[var(--color-text)]">Do you want to withdraw your resignation and stay with the company, or continue with your exit?</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => decide("withdraw")}>Withdraw my resignation</Button>
          <Button onClick={() => decide("continue")}>Continue with my exit</Button>
        </div>
      </div>
    </Panel>
  );
}
