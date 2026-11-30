// HR › Lifecycle: the hire-to-retire tabs the ETHX flowchart adds on top of promotions, transfers and exits -
// probation for permanent employees, contracts for contractual workers (extension, end of engagement, re-engagement,
// conversion to permanent) and what's due soon. See lib/journey.js and lib/journeySetup.js.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BadgeCheck, CalendarClock, CalendarPlus, FileText, Plus, RefreshCw, UserCheck, UserMinus } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../components/ui/primitives";
import { Async, chipCls, Empty, Field, Grid, inputCls, Modal, Notice, Panel, Stat } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, isoDate, isWeekendDay, money, nextWorkday, weekendMsg } from "../../lib/employeePortal";
import { RowMenu } from "../../components/ui/RowMenu";
import { useAuth } from "../../context/AuthContext";
import { canApprove } from "../../lib/recruitment";
import { setAssignmentStatus } from "../../lib/assignments";
import { addDaysIso, addMonthsIso, currentContract, daysTo, decideExtension, dueSoon, endContract, engagementOf, extendContract, hasProbation, PROBATION_MONTHS, saveContract, setProbation } from "../../lib/journey";

const TONE = { green: "var(--color-green)", amber: "var(--color-amber)", red: "var(--color-red-hover)", muted: "var(--color-text-muted)" };
const Pill = ({ tone = "muted", children, title }) => <span title={title} className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${TONE[tone]} 14%, transparent)`, color: TONE[tone] }}>{children}</span>;
const left = (iso) => { const n = daysTo(iso); return n == null ? "" : n < 0 ? `${-n} day(s) overdue` : n === 0 ? "Today" : `in ${n} day(s)`; };
const SetupNote = () => <Notice tone="info">Probation and contracts are set up on the server the next time the Administrator signs in. Until then this tab has nothing to show.</Notice>;

/* ------------------------------------ probation ------------------------------------ */

const PROB_TONE = { Pending: "amber", Extended: "amber", Confirmed: "green", "Not Applicable": "muted" };

export function ProbationTab({ data, onChanged }) {
  const [show, setShow] = useState("due");
  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState("");
  return (
    <Async state={data}>
      {(d) => {
        if (!hasProbation(d.employees)) return <SetupNote />;
        const people = d.employees.filter((e) => !Number(e.custom_is_contractor));
        const st = (e) => e.custom_probation_status || "Not Set";
        const due = (e) => ["Pending", "Extended"].includes(st(e)) && e.custom_probation_end && daysTo(e.custom_probation_end) <= 30;
        const filters = [["due", "Due for Review", due], ["Pending", "Pending"], ["Extended", "Extended"], ["Confirmed", "Confirmed"], ["Not Set", "Not Set"], ["all", "All"]];
        const pick = (id) => filters.find((x) => x[0] === id);
        const test = (id) => (id === "all" ? () => true : pick(id)[2] || ((e) => st(e) === id));
        const rows = people.filter(test(show)).sort((a, b) => String(a.custom_probation_end || "9").localeCompare(String(b.custom_probation_end || "9")));
        return (
          <Panel title="Probation" hint="Permanent employees only. New joiners start on a six-month probation; confirm, extend or mark it not applicable. Set goals and KPIs under Performance." action={<Link to="/hr/performance" className="text-[12px] text-[var(--color-red-hover)] hover:underline">Set KPIs</Link>}>
            {msg && <div className="mb-3"><Notice tone="info">{msg}</Notice></div>}
            <div className="mb-4 flex flex-wrap gap-1.5">{filters.map(([id, label]) => <button key={id} type="button" onClick={() => setShow(id)} className={chipCls(show === id)}>{label}<span className="ml-1.5 text-[var(--color-text-faint)]">{people.filter(test(id)).length}</span></button>)}</div>
            <Grid rows={rows} empty={show === "due" ? "No probation reviews due in the next 30 days." : "No one here."} columns={[
              { key: "employee_name", label: "Employee", render: (e) => <span><b className="font-medium">{e.employee_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[e.designation, e.department].filter(Boolean).join(" · ")}</span></span> },
              { key: "date_of_joining", label: "Joined", render: (e) => dmy(e.date_of_joining) || "—" },
              { key: "end", label: "Probation Ends", render: (e) => (e.custom_probation_end ? <span>{dmy(e.custom_probation_end)}{["Pending", "Extended"].includes(st(e)) && <span className={`block text-[11px] ${daysTo(e.custom_probation_end) < 0 ? "font-medium text-[var(--color-red-hover)]" : "text-[var(--color-text-faint)]"}`}>{left(e.custom_probation_end)}</span>}</span> : "—") },
              { key: "status", label: "Status", render: (e) => <span><Pill tone={PROB_TONE[st(e)] || "muted"}>{st(e)}</Pill>{e.custom_confirmed_on && st(e) === "Confirmed" && <span className="block text-[11px] text-[var(--color-text-faint)]">on {dmy(e.custom_confirmed_on)}</span>}</span> },
              { key: "_a", label: "", render: (e) => (
                <div className="flex items-center justify-end gap-1.5">
                  {["Pending", "Extended"].includes(st(e)) && <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => setModal({ kind: "confirm", emp: e })}><BadgeCheck size={13} /> Confirm</Button>}
                  {st(e) === "Not Set" && <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => setModal({ kind: "start", emp: e })}>Start Probation</Button>}
                  <RowMenu items={[
                    ["Pending", "Extended", "Confirmed"].includes(st(e)) && { label: "Extend Probation", icon: CalendarPlus, onClick: () => setModal({ kind: "extend", emp: e }) },
                    st(e) !== "Not Applicable" && { label: "Not Applicable", onClick: () => setModal({ kind: "na", emp: e }) },
                    st(e) === "Not Applicable" && { label: "Start Probation", onClick: () => setModal({ kind: "start", emp: e }) },
                  ]} />
                </div>
              ) },
            ]} />
            {modal && <ProbationModal {...modal} onClose={() => setModal(null)} onSaved={(text) => { setModal(null); setMsg(text); onChanged(); }} />}
          </Panel>
        );
      }}
    </Async>
  );
}

function ProbationModal({ kind, emp, onClose, onSaved }) {
  const base = emp.custom_probation_end && emp.custom_probation_end > isoDate() ? emp.custom_probation_end : isoDate();
  const [end, setEnd] = useState(kind === "start" ? addMonthsIso(emp.date_of_joining || isoDate(), PROBATION_MONTHS) : kind === "extend" ? addMonthsIso(base, 3) : emp.custom_probation_end || "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const T = { confirm: ["Confirm Employment", "Confirmed", "Confirm"], extend: ["Extend Probation", "Extended", "Extend"], start: ["Start Probation", "Pending", "Start"], na: ["Probation Not Applicable", "Not Applicable", "Save"] }[kind];
  async function submit(e) {
    e.preventDefault();
    if (kind === "extend" && emp.custom_probation_end && end <= emp.custom_probation_end) return setErr("The new end date must be after the current one.");
    if (kind === "extend" && !reason.trim()) return setErr("Give a reason for the extension.");
    setBusy(true);
    setErr("");
    try {
      await setProbation(emp, { status: T[1], end: ["extend", "start"].includes(kind) ? end : undefined, reason: reason.trim() });
      onSaved(`${emp.employee_name}: probation ${T[1].toLowerCase()}.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't update the probation."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`${T[0]} · ${emp.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">Joined {dmy(emp.date_of_joining) || "—"}{emp.custom_probation_end ? ` · probation ends ${dmy(emp.custom_probation_end)}` : ""}</p>
        {["extend", "start"].includes(kind) && <DateField label={kind === "extend" ? "New End Date" : "Probation Ends"} value={end} onChange={setEnd} required />}
        <Field label={kind === "extend" ? "Reason" : "Note (Optional)"}><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === "confirm" ? "e.g. Met all KPIs" : kind === "extend" ? "e.g. Needs more time on client delivery" : ""} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : T[2]}</Button></div>
      </form>
    </Modal>
  );
}

/* ------------------------------------ contracts ------------------------------------ */

export function ContractsTab({ data, onChanged }) {
  const { user } = useAuth();
  const approver = canApprove(user);
  const [show, setShow] = useState("current");
  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState("");
  return (
    <Async state={data}>
      {(d) => {
        if (!d.contractsReady) return <SetupNote />;
        const workers = d.employees.filter((e) => Number(e.custom_is_contractor));
        const rows = workers.map((e) => ({ emp: e, eng: engagementOf(d, e), contract: currentContract(d.contracts, e.name) }));
        const ending = d.contracts.filter((c) => c.status === "Active" && daysTo(c.end_date) <= 30);
        const requests = d.contracts.filter((c) => c.status === "Active" && c.extension_status === "Requested");
        const noEng = rows.filter((r) => r.eng.label === "No Active Engagement");
        const history = [...d.contracts].sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
        const done = (text) => { setModal(null); setMsg(text); onChanged(); };
        return (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat icon={FileText} label="Active Contracts" value={d.contracts.filter((c) => c.status === "Active").length} sub={`${workers.length} contractual worker(s)`} />
              <Stat icon={CalendarClock} label="Ending in 30 Days" value={ending.length} sub="Extend, reassign or close" accent="var(--color-amber)" />
              <Stat icon={CalendarPlus} label="Extension Requests" value={requests.length} sub={approver ? "Waiting for your approval" : "Waiting for an HR Manager"} accent="#2563eb" />
              <Stat icon={AlertTriangle} label="No Active Engagement" value={noEng.length} sub="Contractors without a valid contract" accent="var(--color-red-hover)" />
            </div>
            {msg && <Notice tone="info">{msg}</Notice>}
            <Panel title="Contractual Workers" hint="Each worker's contract today and whether they're working. New work can't start outside a valid contract." action={<Button onClick={() => setModal({ kind: "new" })}><Plus size={14} /> New Contract</Button>}>
              <div className="mb-4 flex flex-wrap gap-1.5">{[["current", "Workers"], ["history", "All Contracts"]].map(([id, label]) => <button key={id} type="button" onClick={() => setShow(id)} className={chipCls(show === id)}>{label}</button>)}</div>
              {show === "current" ? (
                <Grid rows={rows} rowKey={(r) => r.emp.name} empty="No contractual workers. Add one from Employees › Add Contractor." columns={[
                  { key: "w", label: "Worker", render: (r) => <span><b className="font-medium">{r.emp.employee_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{r.emp.name}</span></span> },
                  { key: "c", label: "Contract", render: (r) => (r.contract ? <span>{r.contract.name}<span className="block text-[11px] text-[var(--color-text-faint)]">{r.contract.engagement_type === "Vendor" ? `Vendor · ${r.contract.vendor || "—"}` : "Direct"}{Number(r.contract.rate) ? ` · ${money(r.contract.rate)}/${String(r.contract.rate_per || "month").toLowerCase()}` : ""}</span></span> : <span className="text-[var(--color-text-faint)]">None</span>) },
                  { key: "p", label: "Period", render: (r) => (r.contract ? <span className="whitespace-nowrap">{dmy(r.contract.start_date)} – {dmy(r.contract.end_date)}<span className={`block text-[11px] ${daysTo(r.contract.end_date) <= 30 ? "font-medium text-[var(--color-amber)]" : "text-[var(--color-text-faint)]"}`}>{r.contract.start_date > isoDate() ? `Starts ${left(r.contract.start_date)}` : `Ends ${left(r.contract.end_date)}`}</span>{r.contract.extension_status === "Requested" && <span className="block text-[11px] font-medium text-[#2563eb]">Extension to {dmy(r.contract.requested_end_date)} requested</span>}</span> : "—") },
                  { key: "e", label: "Engagement", render: (r) => <span><Pill tone={r.eng.tone}>{r.eng.label}</Pill>{r.eng.working.length > 0 && <span className="block text-[11px] text-[var(--color-text-faint)]">{r.eng.working.map((a) => a.subject || a.project).join(", ")}</span>}</span> },
                  { key: "_a", label: "", render: (r) => <ContractActions r={r} approver={approver} setModal={setModal} onDecided={done} /> },
                ]} />
              ) : (
                <Grid rows={history} empty="No contracts yet." columns={[
                  { key: "name", label: "Contract", render: (c) => <span>{c.name}{c.previous_contract && <span className="block text-[11px] text-[var(--color-text-faint)]">Renews {c.previous_contract}</span>}</span> },
                  { key: "employee_name", label: "Worker" },
                  { key: "p", label: "Period", render: (c) => `${dmy(c.start_date)} – ${dmy(c.end_date)}` },
                  { key: "t", label: "Terms", render: (c) => `${c.engagement_type === "Vendor" ? `Vendor · ${c.vendor || "—"}` : "Direct"}${Number(c.rate) ? ` · ${money(c.rate)}/${String(c.rate_per || "month").toLowerCase()}` : ""}` },
                  { key: "status", label: "Status", render: (c) => <span><Pill tone={c.status === "Active" ? "green" : "muted"}>{c.status}</Pill>{c.ended_on && <span className="block text-[11px] text-[var(--color-text-faint)]">{dmy(c.ended_on)}{c.end_reason ? ` · ${c.end_reason}` : ""}</span>}</span> },
                ]} />
              )}
            </Panel>
            {modal?.kind === "new" && <ContractModal d={d} workers={workers} preset={modal.preset} onClose={() => setModal(null)} onSaved={done} />}
            {modal?.kind === "extend" && <ExtendModal c={modal.contract} approver={approver} onClose={() => setModal(null)} onSaved={done} />}
            {modal?.kind === "end" && <EndModal d={d} emp={modal.emp} c={modal.contract} onClose={() => setModal(null)} onSaved={done} />}
            {modal?.kind === "convert" && <ConvertModal d={d} emp={modal.emp} onClose={() => setModal(null)} onSaved={done} />}
          </div>
        );
      }}
    </Async>
  );
}

function ContractActions({ r, approver, setModal, onDecided }) {
  const c = r.contract;
  const [busy, setBusy] = useState(false);
  async function decide(ok) {
    setBusy(true);
    const to = c.requested_end_date;
    try { await decideExtension(c, ok); onDecided(ok ? `Contract ${c.name} extended to ${dmy(to)}.` : `Extension for ${c.name} rejected.`); } catch (x) { onDecided(errMsg(x, "Couldn't record the decision.")); }
    setBusy(false);
  }
  return (
    <div className="flex items-center justify-end gap-1.5">
      {c?.extension_status === "Requested" && approver && <><Button variant="secondary" disabled={busy} className="!px-2.5 !py-1 text-[12px]" onClick={() => decide(true)}>Approve Extension</Button><Button variant="ghost" disabled={busy} className="!px-2 !py-1 text-[12px]" onClick={() => decide(false)}>Reject</Button></>}
      {!c && <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => setModal({ kind: "new", preset: { employee: r.emp.name } })}><RefreshCw size={13} /> Re-engage</Button>}
      <RowMenu items={[
        c && c.extension_status !== "Requested" && { label: approver ? "Extend Contract" : "Request Extension", icon: CalendarPlus, onClick: () => setModal({ kind: "extend", contract: c }) },
        c && { label: "End Engagement", icon: UserMinus, danger: true, onClick: () => setModal({ kind: "end", emp: r.emp, contract: c }) },
        { label: c ? "New Contract After This" : "New Contract", icon: Plus, onClick: () => setModal({ kind: "new", preset: { employee: r.emp.name, previous_contract: c?.name, start_date: c ? nextWorkday(addDaysIso(c.end_date, 1)) : undefined } }) },
        { label: "Convert to Permanent", icon: UserCheck, onClick: () => setModal({ kind: "convert", emp: r.emp }) },
      ]} />
    </div>
  );
}

function ContractModal({ d, workers, preset = {}, onClose, onSaved }) {
  const last = d.contracts.filter((c) => c.employee === preset.employee).sort((a, b) => String(b.end_date).localeCompare(String(a.end_date)))[0];
  const start = preset.start_date || nextWorkday(isoDate());
  const [f, setF] = useState({ employee: preset.employee || "", engagement_type: last?.engagement_type || "Direct", vendor: last?.vendor || "", start_date: start, end_date: addDaysIso(addMonthsIso(start, 6), -1), rate: last?.rate || "", rate_per: last?.rate_per || "Month", project: "", scope: "", previous_contract: preset.previous_contract || last?.name || "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (!f.employee) return setErr("Choose the worker.");
    if (f.end_date < f.start_date) return setErr("The contract can't end before it starts.");
    if (isWeekendDay(f.start_date)) return setErr(weekendMsg("A contract's start date"));
    if (f.engagement_type === "Vendor" && !f.vendor.trim()) return setErr("Name the vendor.");
    setBusy(true);
    setErr("");
    try {
      const saved = await saveContract(null, f);
      onSaved(`Contract ${saved.name || ""} is active for ${d.byId[f.employee]?.employee_name || f.employee} from ${dmy(f.start_date)} to ${dmy(f.end_date)}.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the contract."));
      setBusy(false);
    }
  }
  return (
    <Modal title={f.previous_contract ? "Re-engage · New Contract" : "New Contract"} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Worker">
          <select required className={inputCls} value={f.employee} onChange={set("employee")} disabled={Boolean(preset.employee)}>
            <option value="">Select…</option>
            {workers.map((w) => <option key={w.name} value={w.name}>{w.employee_name} ({w.name})</option>)}
          </select>
        </Field>
        {f.previous_contract && <p className="-mt-1 text-[11.5px] text-[var(--color-text-muted)]">Linked to the previous contract {f.previous_contract}. The worker keeps the same employee record.</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Engagement"><select className={inputCls} value={f.engagement_type} onChange={set("engagement_type")}><option>Direct</option><option>Vendor</option></select></Field>
          {f.engagement_type === "Vendor" ? <Field label="Vendor"><input className={inputCls} value={f.vendor} onChange={set("vendor")} placeholder="Agency name" /></Field> : <div />}
          <DateField label="Start Date" value={f.start_date} onChange={(v) => setF({ ...f, start_date: v })} required />
          <DateField label="End Date" value={f.end_date} onChange={(v) => setF({ ...f, end_date: v })} required />
          <Field label="Rate"><input type="number" min="0" step="0.01" className={inputCls} value={f.rate} onChange={set("rate")} /></Field>
          <Field label="Rate Per"><select className={inputCls} value={f.rate_per} onChange={set("rate_per")}><option>Hour</option><option>Day</option><option>Month</option></select></Field>
        </div>
        <LinkField label="Project (Optional)" linkDoctype="Project" value={f.project} onChange={(v) => setF({ ...f, project: v })} frappe={frappe} />
        <Field label="Scope"><textarea rows={2} className={inputCls} value={f.scope} onChange={set("scope")} placeholder="What the worker is engaged to do" /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Activate Contract"}</Button></div>
      </form>
    </Modal>
  );
}

function ExtendModal({ c, approver, onClose, onSaved }) {
  const [end, setEnd] = useState(addMonthsIso(c.end_date, 3));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (end <= c.end_date) return setErr("The new end date must be after the current one.");
    if (!reason.trim()) return setErr("Give a reason for the extension.");
    setBusy(true);
    setErr("");
    try {
      await extendContract(c, { end, reason: reason.trim(), approve: approver });
      onSaved(approver ? `Contract ${c.name} extended to ${dmy(end)}.` : `Extension of ${c.name} to ${dmy(end)} sent to an HR Manager for approval.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't extend the contract."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`${approver ? "Extend" : "Request Extension"} · ${c.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{c.name} runs {dmy(c.start_date)} – {dmy(c.end_date)}. The same contract continues on the same project.</p>
        <DateField label="New End Date" value={end} onChange={setEnd} required />
        <Field label="Reason"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client extended phase 2 by a quarter" /></Field>
        {!approver && <p className="text-[11.5px] text-[var(--color-text-faint)]">An HR Manager approves the extension before it takes effect.</p>}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : approver ? "Extend" : "Send Request"}</Button></div>
      </form>
    </Modal>
  );
}

function EndModal({ d, emp, c, onClose, onSaved }) {
  const open = d.assignments.filter((a) => emp.user_id && a.assignees.includes(emp.user_id) && !["Completed", "Cancelled"].includes(a.status));
  const [on, setOn] = useState(c.end_date < isoDate() ? c.end_date : isoDate());
  const [reason, setReason] = useState("");
  const [closeWork, setCloseWork] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!reason.trim()) return setErr("Give a reason (contract expiry, early end, client request…).");
    setBusy(true);
    setErr("");
    try {
      await endContract(c, { on, reason: reason.trim() });
      let failed = 0;
      if (closeWork) for (const a of open) await setAssignmentStatus(a.name, "Completed", a).catch(() => { failed += 1; });
      onSaved(`${emp.employee_name}'s engagement ends on ${dmy(on)}.${closeWork && open.length ? ` ${open.length - failed} assignment(s) closed.` : ""}${failed ? ` ${failed} couldn't be closed - end them under Assignments.` : ""} For handover, assets and access, start their exit under Exits.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't end the engagement."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`End Engagement · ${emp.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{c.name}: {dmy(c.start_date)} – {dmy(c.end_date)}. Ending it leaves the worker with no active engagement unless another contract covers them.</p>
        <DateField label="Effective Date" value={on} onChange={setOn} required />
        <Field label="Reason"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Contract expired / early end" /></Field>
        {open.length > 0 && <label className="flex items-start gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" className="mt-0.5" checked={closeWork} onChange={(e) => setCloseWork(e.target.checked)} /> Also close their {open.length} open assignment(s): {open.map((a) => a.subject || a.project).join(", ")}</label>}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "End Engagement"}</Button></div>
      </form>
    </Modal>
  );
}

/** A contractor selected for a permanent role: same person and record, the contract ends, probation starts. */
function ConvertModal({ d, emp, onClose, onSaved }) {
  const active = d.contracts.filter((c) => c.employee === emp.name && c.status === "Active");
  const [on, setOn] = useState(nextWorkday(isoDate()));
  const [designation, setDesignation] = useState(emp.designation || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (isWeekendDay(on)) return setErr(weekendMsg("The joining date"));
    setBusy(true);
    setErr("");
    const problems = [];
    try {
      for (const c of active) await endContract(c, { on: addDaysIso(on, -1) < c.start_date ? c.start_date : addDaysIso(on, -1), reason: "Converted to permanent", status: "Converted" });
      await frappe.updateDoc("Employee", emp.name, { custom_is_contractor: 0, designation: designation || undefined, custom_probation_status: "Pending", custom_probation_end: addMonthsIso(on, PROBATION_MONTHS) });
      await frappe.createDoc("Comment", { comment_type: "Comment", reference_doctype: "Employee", reference_name: emp.name, content: `Converted from contractor to permanent from ${on}` }).catch(() => {});
      // The login becomes a normal employee login (Contractor role off, Employee role on). Only the Administrator may.
      if (emp.user_id) {
        try {
          const u = await frappe.getDoc("User", emp.user_id);
          const roles = new Set((u.roles || []).map((r) => r.role));
          roles.delete("Contractor");
          roles.add("Employee");
          await frappe.updateDoc("User", emp.user_id, { roles: [...roles].map((role) => ({ role })) });
        } catch { problems.push("Their login still has the Contractor role: ask the Administrator to change it to Employee (Admin › Users)."); }
      }
      onSaved(`${emp.employee_name} is permanent from ${dmy(on)}, on probation until ${dmy(addMonthsIso(on, PROBATION_MONTHS))}. Give them a project through a new assignment.${problems.length ? ` ${problems.join(" ")}` : ""}`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't convert the worker."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`Convert to Permanent · ${emp.employee_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">Use this once the permanent requisition and offer are approved. The person keeps the same employee record; {active.length ? `their contract${active.length > 1 ? "s" : ""} (${active.map((c) => c.name).join(", ")}) end${active.length > 1 ? "" : "s"} the day before` : "they have no active contract"}, and a {PROBATION_MONTHS}-month probation starts.</p>
        <DateField label="Permanent From" value={on} onChange={setOn} required />
        <LinkField label="Designation" linkDoctype="Designation" value={designation} onChange={setDesignation} frappe={frappe} />
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Converting…" : "Convert"}</Button></div>
      </form>
    </Modal>
  );
}

/* ------------------------------------ due soon ------------------------------------ */

const KIND_TONE = { "Probation Review": "amber", "Contract Ends": "amber", "Extension Request": "green", "Assignment Ends": "muted", Retirement: "red" };

export function DueSoonTab({ data, onGo }) {
  const items = useMemo(() => (data.data ? dueSoon(data.data) : []), [data.data]);
  return (
    <Async state={data}>
      {() => (
        <Panel title="Due Soon" hint="Probation reviews and contract ends in the next 30 days, assignments ending in 14, retirements in 90, and extension requests. Act before the date.">
          {items.length === 0 ? <Empty icon={CalendarClock} text="Nothing due soon." /> : (
            <ul className="divide-y divide-[var(--color-border)]">
              {items.map((it) => (
                <li key={it.key} className="flex flex-wrap items-center gap-3 py-2.5">
                  <div className="w-11 shrink-0 text-center leading-tight"><div className="text-[16px] font-semibold text-[var(--color-text)]">{String(it.date).slice(8, 10)}</div><div className="text-[10px] uppercase text-[var(--color-text-faint)]">{new Date(`${it.date}T00:00`).toLocaleString("en", { month: "short" })}</div></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="text-[13px] font-medium text-[var(--color-text)]">{it.emp.employee_name}</span><Pill tone={KIND_TONE[it.kind]}>{it.kind}</Pill></div>
                    <div className="text-[11.5px] text-[var(--color-text-muted)]">{[it.sub, left(it.date)].filter(Boolean).join(" · ")}</div>
                  </div>
                  {it.link ? <Link to={it.link} className="text-[12px] text-[var(--color-red-hover)] hover:underline">Open</Link> : <button type="button" onClick={() => onGo(it.tab)} className="text-[12px] text-[var(--color-red-hover)] hover:underline">Open</button>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </Async>
  );
}

