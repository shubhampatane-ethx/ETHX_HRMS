// Employee Portal › Resignation: resign with a reason and a proposed last working day, follow HR's decision, and
// withdraw while it is still waiting. HR decides under Lifecycle › Resignations.
import { useState } from "react";
import { LogOut } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Async, Field, Grid, inputCls, Notice, PageHeader, Panel, StatusPill } from "../../components/employee/EmployeeShell";
import { Button, DateField } from "../../components/ui/primitives";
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
      <Async state={q}>
        {({ employee, rows }) => {
          if (!employee) return <Notice>No employee record is linked to your login, so there is nothing to resign from. Ask HR to link it.</Notice>;
          const open = rows.find((r) => r.status === "Pending" || r.status === "Approved");
          return (
            <div className="space-y-5">
              {open ? (
                <Panel title={open.status === "Approved" ? "Your Resignation Was Approved" : "Waiting for Approval"}>
                  <div className="space-y-2 text-[13px] text-[var(--color-text)]">
                    <p><StatusPill status={open.status} /></p>
                    <p>Resigned on <b className="font-medium">{dmy(open.resignation_date)}</b> · Last working day <b className="font-medium">{dmy(open.last_working_day)}</b></p>
                    <p className="whitespace-pre-wrap text-[var(--color-text-muted)]">Reason: {open.reason}</p>
                    {open.decision_note && <p className="text-[var(--color-text-muted)]">HR's note: {open.decision_note}</p>}
                    {open.status === "Pending"
                      ? <Button variant="secondary" onClick={() => withdraw(open)}>Withdraw Resignation</Button>
                      : <p className="text-[12px] text-[var(--color-text-muted)]">HR will take you through the exit checklist. To change your mind now, talk to HR.</p>}
                  </div>
                </Panel>
              ) : <ResignForm onSent={q.reload} />}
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

function ResignForm({ onSent }) {
  const [f, setF] = useState({ last: "", reason: "" });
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
      await frappe.callMethod("ethx_resignation", { action: "submit", reason: f.reason.trim(), last_working_day: f.last });
      notify({ tone: "success", title: "Resignation Sent to HR." });
      onSent();
    } catch (x) {
      setErr(errMsg(x, "Couldn't send your resignation."));
      setBusy(false);
    }
  }
  return (
    <Panel title="Submit Your Resignation" hint="HR or an admin approves it. You can withdraw it while it is still waiting.">
      <form onSubmit={submit} className="max-w-xl space-y-3">
        <DateField label="Proposed Last Working Day" value={f.last} onChange={(v) => setF({ ...f, last: v })} required />
        <Field label="Reason for Resigning"><textarea rows={4} required className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Why are you leaving?" /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Submit Resignation"}</Button></div>
      </form>
    </Panel>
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
