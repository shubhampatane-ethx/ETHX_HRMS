// Project Details: Budget & Billing, Review & Close (Continue Work, Extend Project, Confirm Closure) and, once a
// project is closed, assigning its released team to their next project.
import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleAlert, UserPlus } from "lucide-react";
import { Button, DateField } from "../../components/ui/primitives";
import { Async, Field, inputCls, Modal, Notice, Panel } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, money, useAsync } from "../../lib/employeePortal";
import { budgetLevel, closeProject, getProjectHours, reviewClosure } from "../../lib/projectClose";
import { getProjectRules } from "../../lib/projectFlow";
import { setProjectDates } from "../../lib/projectLifecycle";
import { endProject, previewEndProject } from "../../lib/contractors";
import { confirmDialog } from "../../components/ui/dialogs";

const hrs = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;
const LEVEL_TONE = { ok: "#2563eb", warning: "var(--color-amber)", critical: "var(--color-red-hover)" };

/** Approved actuals and pending hours against the budget, and what can be billed. */
export function BudgetPanel({ project }) {
  const hours = useAsync(() => getProjectHours(project.name), [project.name]);
  const rules = useAsync(getProjectRules, []);
  const type = project.custom_billing_type || "";
  return (
    <Panel title="Budget & Billing">
      <Async state={hours}>
        {(h) => !h ? <p className="text-[12.5px] text-[var(--color-text-muted)]">Hour figures appear once the Administrator's next sign-in has set them up.</p> : (() => {
          const used = h.approved + h.pending;
          const level = budgetLevel(used, h.budget, rules.data);
          return (
            <div className="space-y-3 text-[12.5px]">
              {h.budget > 0 && (
                <div>
                  <div className="flex justify-between"><span className="text-[var(--color-text-muted)]">Hours used of budget</span><b className="tabular-nums" style={{ color: LEVEL_TONE[level] }}>{hrs(used)} / {hrs(h.budget)}</b></div>
                  <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-2)]">
                    <div style={{ width: `${Math.min(100, (h.approved / h.budget) * 100)}%`, background: LEVEL_TONE[level] }} />
                    <div style={{ width: `${Math.min(100, (h.pending / h.budget) * 100)}%`, background: `color-mix(in srgb, ${LEVEL_TONE[level]} 40%, transparent)` }} />
                  </div>
                  {level !== "ok" && <p className="mt-1 text-[11.5px]" style={{ color: LEVEL_TONE[level] }}>{level === "critical" ? "At or over the critical budget level." : "Past the budget warning level."}</p>}
                </div>
              )}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                {[["Approved (actuals)", hrs(h.approved)], ["Waiting for approval", hrs(h.pending)], ["Not yet submitted", hrs(h.drafts)], ["Planned across tasks", hrs(h.planned)]].map(([k, v]) => <div key={k}><dt className="text-[11px] text-[var(--color-text-faint)]">{k}</dt><dd className="font-medium tabular-nums text-[var(--color-text)]">{v}</dd></div>)}
              </dl>
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
                {type === "Time & Material" ? <p><span className="text-[var(--color-text-muted)]">Billable: </span><b>{hrs(h.billable)} × {money(h.rate, h.currency || "INR")}</b> = <b className="text-[var(--color-text)]">{money(h.amount, h.currency || "INR")}</b><span className="block text-[11px] text-[var(--color-text-faint)]">Approved hours on billable tasks only.</span></p>
                  : type === "Fixed Price" ? <p className="text-[var(--color-text-muted)]">Fixed Price: billed by agreed milestones (milestone tasks above). {hrs(h.billable)} of approved billable effort.</p>
                    : type === "Non-Billable" ? <p className="text-[var(--color-text-muted)]">Non-billable: no timesheets or client billing; tracked by tasks and deliverables.</p>
                      : <p className="text-[var(--color-text-muted)]">No billing type set.</p>}
              </div>
            </div>
          );
        })()}
      </Async>
    </Panel>
  );
}

/** Review & Close: closure checks, sign-off, Continue Work, Extend Project and Confirm Closure. */
export function ReviewCloseModal({ project, isAdmin, team, onClose, onClosed, onExtended }) {
  const review = useAsync(() => reviewClosure(project.name), [project.name]);
  const [f, setF] = useState({ handover: false, billing: false, signoff: "", archive: false, removeContractors: false });
  const [extending, setExtending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const r = review.data;
  const billable = r?.billable;
  const ready = r && !r.blockers.length && f.handover && (!billable || f.billing) && f.signoff.trim();

  async function confirm() {
    if (!ready) return;
    let contractors = null;
    if (f.removeContractors) {
      contractors = await previewEndProject(project.name).catch(() => null);
      if (contractors?.remove?.length && !(await confirmDialog({ title: "Remove Contractors", message: `These contractors only worked on this project; their logins and details are deleted permanently:\n${contractors.remove.map((c) => `• ${c.name}`).join("\n")}`, danger: true, confirmLabel: "Close and Remove" }))) return;
    }
    if (!(await confirmDialog({ title: "Confirm Closure", message: `Close ${project.project_name || project.name}? Its ${r.allocations} allocation(s) are released and ${r.task_assignments} task assignment(s) completed. History stays available.`, confirmLabel: "Confirm Closure" }))) return;
    setBusy(true);
    setErr("");
    try {
      await closeProject(project.name, f.signoff.trim(), f.archive);
      if (contractors?.remove?.length) await endProject(project.name).catch(() => {});
      onClosed(`${project.project_name || project.name} is closed. Its team is free for their next project.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't close the project."));
      setBusy(false);
    }
  }

  if (extending) return <ExtendModal project={project} team={team} onClose={() => setExtending(false)} onSaved={onExtended} />;

  const check = (k, label, hint) => (
    <label className="flex items-start gap-2.5 rounded-lg border border-[var(--color-border)] p-2.5">
      <input type="checkbox" className="mt-0.5" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />
      <span><span className="block text-[12.5px] font-medium text-[var(--color-text)]">{label}</span>{hint && <span className="block text-[11.5px] text-[var(--color-text-muted)]">{hint}</span>}</span>
    </label>
  );

  return (
    <Modal title={`Review & Close · ${project.project_name || project.name}`} onClose={onClose} wide>
      <Async state={review}>
        {() => (
          <div className="space-y-4">
            <section>
              <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Closure Checks</h4>
              {r.blockers.length === 0
                ? <p className="flex items-center gap-2 text-[13px] text-[var(--color-green)]"><CheckCircle2 size={15} /> Nothing blocks closure{billable ? ": every task is done and all hours are submitted and approved." : ": every task is done."}</p>
                : <ul className="space-y-1.5">{r.blockers.map((b) => <li key={b} className="flex items-start gap-2 text-[12.5px] text-[var(--color-text)]"><CircleAlert size={14} className="mt-0.5 shrink-0 text-[var(--color-red-hover)]" /> {b}</li>)}</ul>}
              {r.blockers.length > 0 && <p className="mt-2 text-[11.5px] text-[var(--color-text-muted)]">Resolve these first (or Continue Work / Extend Project if work remains).</p>}
            </section>
            {billable && (
              <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[12.5px]">
                <h4 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Final Billing</h4>
                <p>Approved {hrs(r.hours.approved)} ({hrs(r.hours.billable)} billable){project.custom_billing_type === "Time & Material" ? <> · {hrs(r.hours.billable)} × {money(r.hours.rate, r.hours.currency || "INR")} = <b>{money(r.hours.amount, r.hours.currency || "INR")}</b></> : " · Fixed Price: bill the agreed milestones"}.</p>
              </section>
            )}
            <section className="space-y-2">
              <h4 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Sign-Off</h4>
              {check("handover", "Deliverables and handover checked", "Everything promised is delivered and handed over.")}
              {billable && check("billing", "Final billing reconciled", "Timesheets, corrections and the invoice amount agree.")}
              <Field label="Sign-Off Note"><textarea rows={2} className={inputCls} value={f.signoff} onChange={(e) => setF({ ...f, signoff: e.target.value })} placeholder="e.g. Client sign-off from Rahul (Acme) on 30 Nov; handover docs in the shared drive" /></Field>
              {check("archive", "Archive the project", "It no longer appears as active. History stays available.")}
              {isAdmin && check("removeContractors", "Also remove contractors who only worked here", "Their logins and details are deleted permanently.")}
            </section>
            {err && <Notice>{err}</Notice>}
            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-3">
              <Button type="button" variant="ghost" onClick={onClose}>Continue Work</Button>
              <Button type="button" variant="secondary" onClick={() => setExtending(true)}>Extend Project</Button>
              <Button type="button" disabled={!ready || busy} onClick={confirm} title={ready ? undefined : "Resolve the checks and complete the sign-off first"}>{busy ? "Closing…" : "Confirm Closure"}</Button>
            </div>
          </div>
        )}
      </Async>
    </Modal>
  );
}

/** A later end date with the reason, after confirming contract coverage for contractors on the team. */
function ExtendModal({ project, team, onClose, onSaved }) {
  const [f, setF] = useState({ end: "", reason: "", coverage: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const contractors = team.filter((a) => Number(a.employee?.custom_is_contractor) === 1 && ["Open", "Working", "Pending Review", "Overdue"].includes(a.status));
  async function submit(e) {
    e.preventDefault();
    if (!f.end || (project.expected_end_date && f.end <= project.expected_end_date)) return setErr(`Choose an end date after the current one (${dmy(project.expected_end_date) || "none"}).`);
    if (contractors.length && !f.coverage) return setErr("Confirm the contractors' contracts cover the new dates (or have HR extend them first).");
    setBusy(true);
    try { await setProjectDates(project.name, { start: project.expected_start_date, end: f.end }, `Extended to ${dmy(f.end)}: ${f.reason.trim()}`); onSaved(`Project extended to ${dmy(f.end)}. Extend people's allocations separately if they stay on.`); } catch (x) { setErr(errMsg(x, "Couldn't extend the project.")); setBusy(false); }
  }
  return (
    <Modal title={`Extend Project · ${project.project_name || project.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">Currently ends {dmy(project.expected_end_date) || "—"}. Allocations and contracts keep their own dates - review them after extending.</p>
        <DateField label="New End Date" value={f.end} onChange={(v) => setF({ ...f, end: v })} required />
        <Field label="Reason" hint="Shown on the project timeline"><input required className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Client added a reporting phase" /></Field>
        {contractors.length > 0 && <label className="flex items-start gap-2 text-[12.5px] text-[var(--color-text)]"><input type="checkbox" className="mt-0.5" checked={f.coverage} onChange={(e) => setF({ ...f, coverage: e.target.checked })} /> The contracts of {contractors.map((a) => a.employee?.employee_name).join(", ")} cover the new dates (or HR is extending them).</label>}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Extend Project"}</Button></div>
      </form>
    </Modal>
  );
}

/** After closure: the released team, each with Assign to New Project (a fresh allocation, capacity rechecked). */
export function ReleasedTeam({ team, nameOf }) {
  const people = [];
  for (const a of team) {
    const key = a.assignees[0];
    if (key && !people.some((p) => p.key === key)) people.push({ key, name: a.employee?.employee_name || nameOf(key), role: a.role, contractor: Number(a.employee?.custom_is_contractor) === 1 });
  }
  if (!people.length) return null;
  return (
    <Panel title="Released Team" hint="Allocate them to their next project - a new allocation; this project's history stays">
      <div className="space-y-2">
        {people.map((p) => (
          <div key={p.key} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2 text-[12.5px]">
            <span><b className="font-medium text-[var(--color-text)]">{p.name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{p.role}{p.contractor ? " · contractor: needs a contract covering the new dates" : ""}</span></span>
            <Link to={`/pm/assignments?assign=1&person=${encodeURIComponent(p.key)}`}><Button variant="secondary" className="!px-2.5 !py-1 !text-[12px]"><UserPlus size={13} /> Assign to New Project</Button></Link>
          </div>
        ))}
      </div>
    </Panel>
  );
}

