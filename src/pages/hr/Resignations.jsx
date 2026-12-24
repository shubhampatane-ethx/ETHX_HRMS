// HR › Lifecycle › Resignations: resignations raised by employees. HR or an admin approves (confirming the last
// working day, which starts the exit) or rejects with a reason.
import { useState } from "react";
import { frappe } from "../../lib/api/frappeClient";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice, Panel, StatusPill } from "../../components/employee/EmployeeShell";
import { Button, DateField } from "../../components/ui/primitives";
import { notify } from "../../components/ui/dialogs";
import { dmy, errMsg, isWeekendDay, weekendMsg } from "../../lib/employeePortal";

export const listResignations = () => frappe.callMethod("ethx_resignation", { action: "list" });

/** `list` is useAsync(listResignations); `startExit` creates the Employee Separation checklist for an approved one. */
export function Resignations({ list, startExit, onChanged }) {
  const [show, setShow] = useState("Pending");
  const [deciding, setDeciding] = useState(null); // { row, approve }
  const all = list.data || [];
  const rows = all.filter((r) => show === "all" || r.status === show);
  const count = (s) => all.filter((r) => r.status === s).length;

  return (
    <Panel hint="Resignations raised by employees. Approving one records the last working day and starts the exit checklist.">
      <div className="mb-4 flex flex-wrap gap-2">{[["Pending", "Waiting"], ["Approved", "Approved"], ["Rejected", "Rejected"], ["Withdrawn", "Withdrawn"], ["all", "All"]].map(([v, l]) => <button key={v} type="button" onClick={() => setShow(v)} className={chipCls(show === v)}>{l} ({v === "all" ? all.length : count(v)})</button>)}</div>
      <Async state={list}>
        {() => <Grid rows={rows} empty={show === "Pending" ? "No resignations waiting for approval." : "Nothing here."} columns={[
          { key: "employee_name", label: "Employee", render: (r) => <span>{r.employee_name}<span className="block text-[11px] text-[var(--color-text-faint)]">{[r.designation, r.department].filter(Boolean).join(" · ")}</span>{(r.manager || r.project) && <span className="block text-[11px] text-[var(--color-text-faint)]">{[r.manager && `Reports to ${r.manager}`, r.project && `Project ${r.project}`].filter(Boolean).join(" · ")}</span>}</span> },
          { key: "resignation_date", label: "Resigned On", render: (r) => dmy(r.resignation_date) },
          { key: "last_working_day", label: "Last Working Day", render: (r) => dmy(r.last_working_day) },
          { key: "reason", label: "Reason", render: (r) => <span className="block max-w-[20rem] whitespace-pre-wrap break-words text-[12px]">{r.reason}</span> },
          { key: "status", label: "Status", render: (r) => <span><StatusPill status={r.status} />{r.manager_decision && <span className="mt-1 block max-w-[14rem] break-words text-[11px] text-[var(--color-text-muted)]">Manager: {r.manager_decision}{r.manager_last_day ? ` (until ${dmy(r.manager_last_day)})` : ""}</span>}{r.decision_note && <span className="mt-1 block max-w-[14rem] break-words text-[11px] text-[var(--color-text-muted)]">{r.decision_note}</span>}</span> },
          { key: "_a", label: "", render: (r) => r.status !== "Pending" ? null : r.own ? <span className="text-[11px] text-[var(--color-text-faint)]">Your own</span> : (
            <div className="flex justify-end gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => setDeciding({ row: r, approve: false })}>Reject</Button>
              <Button size="sm" onClick={() => setDeciding({ row: r, approve: true })}>Approve</Button>
            </div>
          ) },
        ]} />}
      </Async>
      {deciding && <Decide {...deciding} startExit={startExit} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); list.reload(); onChanged?.(); }} />}
    </Panel>
  );
}

function Decide({ row, approve, startExit, onClose, onDone }) {
  // The reporting manager's longer notice, if they asked for one, is the starting date; HR can still change it.
  const [last, setLast] = useState(row.manager_last_day || row.last_working_day);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    setErr("");
    if (approve && !last) return setErr("Choose the last working day.");
    if (approve && isWeekendDay(last)) return setErr(weekendMsg("The last working day"));
    if (!approve && !note.trim()) return setErr("Give the reason for rejecting.");
    setBusy(true);
    try {
      await frappe.callMethod("ethx_resignation", { action: "decide", name: row.name, status: approve ? "Approved" : "Rejected", note: note.trim(), ...(approve ? { last_working_day: last } : {}) });
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the decision."));
      setBusy(false);
      return;
    }
    if (!approve) notify({ tone: "success", title: "Resignation Rejected." });
    else {
      // The approval is saved by now, so a checklist that fails is reported rather than undoing it.
      try {
        await startExit({ employee: row.employee, resigned: row.resignation_date, last, reason: row.reason });
        notify({ tone: "success", title: "Resignation Approved.", message: "The exit checklist is under Exits." });
      } catch (x) {
        notify({ title: "Approved, but the Exit Checklist Wasn't Created", message: `${errMsg(x, "The server refused it.")} Add it with Start Exit under Exits.` });
      }
    }
    onDone();
  }
  return (
    <Modal title={`${approve ? "Approve" : "Reject"} Resignation · ${row.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="whitespace-pre-wrap rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-[12.5px] text-[var(--color-text)]">{row.reason}</p>
        {(row.project || row.manager) && <p className="text-[12px] text-[var(--color-text-muted)]">{[row.manager && `Reporting manager: ${row.manager}`, row.project && `Project: ${row.project}`].filter(Boolean).join(" · ")}</p>}
        {row.manager_decision && (
          <p className="text-[12px] text-[var(--color-text-muted)]">
            Manager {row.manager_decision.toLowerCase()}{row.manager_last_day ? `: last working day ${dmy(row.manager_last_day)}` : ""}{row.manager_note ? `. "${row.manager_note}"` : ""}
          </p>
        )}
        {approve && <DateField label="Last Working Day" value={last} onChange={setLast} required />}
        <Field label={approve ? "Note to the Employee (Optional)" : "Reason for Rejecting"}><textarea rows={3} required={!approve} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : approve ? "Approve Resignation" : "Reject Resignation"}</Button></div>
      </form>
    </Modal>
  );
}
