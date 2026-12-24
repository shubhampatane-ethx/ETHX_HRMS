// HR › Exit case: one employee's exit from request to close, following the ETHX exit process - HR review (proceed, or a
// retention discussion), the employee's decision, clearance (department checks and item-wise asset returns), final
// settlement, the relieving letter and experience certificate with the document package, then closing the case.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Paperclip, Send, Trash2 } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../components/ui/primitives";
import { Async, Field, inputCls, Notice, PageHeader, Panel, StatusPill } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, isoDate, useAsync } from "../../lib/employeePortal";
import { confirmDialog, notify } from "../../components/ui/dialogs";
import { emailDocument } from "../../lib/recruitment";
import { useAuth } from "../../context/AuthContext";
import {
  assetRows, CLEARANCE_ITEMS, REHIRE_STATUSES, clearanceState, EXIT_TONE, isSettled, letterDefaults, listExitFiles, MAX_DOCS, MAX_DOC_MB, moveExit, printLetter, readCase, REVERSAL_ITEMS, RETURN_OUTCOMES, stageOfExit,
} from "../../lib/exitCase";

const tooBig = (f) => f.size > MAX_DOC_MB * 1024 * 1024;
const areaCls = "w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 py-2 text-[13px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]";

export default function ExitCase() {
  const { name } = useParams();
  const { user: me } = useAuth();
  const user = me?.email || "";
  const sep = useAsync(() => frappe.getDoc("Employee Separation", name), [name]);
  const emp = useAsync(() => (sep.data?.employee ? frappe.getDoc("Employee", sep.data.employee) : Promise.resolve(null)), [sep.data?.employee]);
  const live = useAsync(() => (sep.data?.employee ? frappe.getList("Asset", { filters: [["custodian", "=", sep.data.employee], ["docstatus", "<", 2]], fields: ["name", "asset_name", "custom_asset_code"], limit: 0 }).catch(() => []) : Promise.resolve([])), [sep.data?.employee]);
  const files = useAsync(() => listExitFiles(name), [name]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const reloadAll = () => { sep.reload(); files.reload(); };

  // Each step saves the whole case in one write; a failure leaves the case as it was.
  async function run(step, fn) {
    const { label, done } = typeof step === "string" ? { label: step, done: "Saved." } : step;
    if (step.move && !(await confirmDialog({ title: `Move to ${step.move.to}?`, message: step.move.preview, confirmLabel: "Confirm and Move" }))) return;
    setBusy(label);
    setErr("");
    try {
      await fn();
      notify({ tone: "success", title: done });
    } catch (e) {
      setErr(errMsg(e, "Couldn't save this step. Nothing was changed."));
    }
    setBusy("");
    reloadAll();
  }

  return (
    <Async state={sep}>
      {(doc) => (
        <CaseView doc={doc} emp={emp.data} live={live.data || []} files={files.data || []} user={user} busy={busy} err={err} reload={reloadAll} run={run} />
      )}
    </Async>
  );
}

const STAGE_HINT = {
  "HR Review": "Confirm the last working day, then proceed with the exit or open a retention discussion.",
  Retention: "Record the discussion, then ask the employee to decide, end the discussion with a reason, or proceed.",
  "Employee Decision": "The employee confirms whether to withdraw the resignation or continue with the exit.",
  Clearance: "Each department ticks its checks; each asset is returned, not issued, or covered by an approved exception.",
  Settlement: "Finance records the settlement and its reference. A pending retention discussion must be closed first.",
  Documents: "Edit the relieving letter and experience certificate, attach supporting files, then send the package and close the case.",
  Withdrawn: "The employee withdrew after clearance started. Check what must be reversed, then close the case.",
  Closed: "This exit case is closed.",
};

const ORDER = ["HR Review", "Retention", "Employee Decision", "Clearance", "Settlement", "Documents", "Closed"];
// Position in the process. Withdrawn sits between Clearance and Settlement.
const rank = (s) => (s === "Withdrawn" ? 4 : ORDER.indexOf(s));

function CaseView({ doc, emp, live, files, user, busy, err, reload, run }) {
  const caseObj = readCase(doc);
  const stage = stageOfExit(doc);
  const [viewing, setViewing] = useState(null);
  // An earlier stage can be opened to review or move the case back. Only the current stage has actions.
  const shown = viewing && rank(viewing) < rank(stage) ? viewing : stage;
  const earlier = shown !== stage;
  const who = emp?.employee_name || doc.employee_name || doc.employee;
  const closed = stage === "Closed";
  const outcome = caseObj.closed?.outcome;
  const rows = assetRows(caseObj, live);

  return (
    <div className="space-y-5">
      <PageHeader icon={Paperclip} title={`Exit · ${who}`} subtitle={`${caseObj.type || "Exit"} · last working day ${dmy(doc.boarding_begins_on) || "—"}`}
        actions={<Link to="/hr/lifecycle?tab=exits" className="inline-flex items-center gap-1.5 text-[13px] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><ArrowLeft size={14} /> All Exits</Link>} />
      <Stages current={stage} shown={shown} onPick={(s) => setViewing(s === stage ? null : s)} />
      <Panel title={shown} hint={STAGE_HINT[shown]} action={<StatusPill status={earlier ? "Earlier Stage" : closed ? outcome || "Closed" : stage} />}>
        {err && <div className="mb-3"><Notice>{err}</Notice></div>}
        {earlier && <MoveBack doc={doc} caseObj={caseObj} to={shown} current={stage} run={run} />}
        {!earlier && stage === "HR Review" && <HRReview doc={doc} caseObj={caseObj} run={run} />}
        {!earlier && stage === "Retention" && <Retention doc={doc} caseObj={caseObj} run={run} user={user} />}
        {!earlier && stage === "Employee Decision" && <EmployeeDecision doc={doc} caseObj={caseObj} run={run} />}
        {!earlier && stage === "Clearance" && <Clearance doc={doc} caseObj={caseObj} rows={rows} run={run} user={user} />}
        {!earlier && stage === "Withdrawn" && <Withdrawn doc={doc} caseObj={caseObj} run={run} />}
        {!earlier && stage === "Settlement" && <Settlement doc={doc} caseObj={caseObj} run={run} />}
        {!earlier && stage === "Documents" && <Documents doc={doc} emp={emp} caseObj={caseObj} files={files} run={run} reload={reload} />}
        {!earlier && closed && <p className="text-[13px] text-[var(--color-text)]">{outcome === "Retained" ? `${who} stays with the company. Withdrawal recorded on ${dmy(caseObj.closed?.at)}.` : `${who} has exited. Employee status set to Left from ${dmy(doc.boarding_begins_on)}.`}</p>}
        {busy && <p className="mt-3 text-[12px] text-[var(--color-text-muted)]">{busy}…</p>}
      </Panel>
      <Timeline events={caseObj.events || []} />
    </div>
  );
}

/** Stage pills: the current stage and every earlier one can be opened; later stages are not reached yet. */
function Stages({ current, shown, onPick }) {
  const path = current === "Withdrawn" ? [...ORDER.slice(0, 4), "Withdrawn", "Closed"] : ORDER;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {path.map((s) => {
        const reachable = s === current || (s !== "Withdrawn" && rank(s) < rank(current));
        const on = s === shown;
        const cls = on
          ? "border-transparent text-white"
          : reachable
            ? "border-[var(--color-border-strong)] text-[var(--color-text)] hover:border-[var(--color-red)]"
            : "border-[var(--color-border)] text-[var(--color-text-faint)] opacity-60 cursor-not-allowed";
        return (
          <button key={s} type="button" disabled={!reachable} onClick={() => onPick(s)} title={reachable ? `Open ${s}` : "Not reached yet"}
            className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${cls}`}
            style={on ? { background: EXIT_TONE[s] || "var(--color-red)" } : undefined}>{s}</button>
        );
      })}
    </div>
  );
}

/** Moves the case back to an earlier stage, with a reason and a preview before it happens. */
function MoveBack({ doc, caseObj, to, current, run }) {
  const [reason, setReason] = useState("");
  if (current === "Closed") return <Notice tone="info">This case is closed, so it cannot be moved back. You are viewing the {to} stage for review.</Notice>;
  return (
    <div className="space-y-3">
      <Notice tone="info">{to} is an earlier stage and the case is at {current}. To correct something here, move the case back to {to}. Saved details stay in place.</Notice>
      <Field label="Reason for Moving Back"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What needs correcting" /></Field>
      <Button variant="secondary" disabled={!reason.trim()} onClick={() => run({ label: `Moving back to ${to}`, done: `Case moved back to ${to}.`, move: { to, preview: `The case moves back from ${current} to ${to}. Reason: ${reason.trim()}. Stages after ${to} must be completed again.` } }, () => moveExit(doc, caseObj, to, `Moved back to ${to}: ${reason.trim()}`))}>Move Case Back to {to}</Button>
    </div>
  );
}

function Timeline({ events }) {
  if (!events.length) return null;
  return (
    <Panel title="Case Timeline" hint="Every step of this exit, newest first.">
      <ol className="space-y-2.5">
        {[...events].reverse().map((e, i) => (
          <li key={i} className="flex gap-3 text-[12.5px]">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-red)]" />
            <span><span className="text-[var(--color-text)]">{e.text}</span><span className="block text-[11px] text-[var(--color-text-faint)]">{e.at} · {e.by}</span></span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/** Starts the separation checklist: submitting the separation creates its tasks. */
async function startChecklist(name) {
  const fresh = await frappe.getDoc("Employee Separation", name);
  if (fresh.docstatus === 0) await frappe.submitDoc(fresh);
}

function Info({ label, value }) {
  return <div className="rounded-md border border-[var(--color-border)] px-3 py-2"><p className="text-[11px] uppercase tracking-wide text-[var(--color-text-faint)]">{label}</p><p className="mt-0.5 text-[13px] text-[var(--color-text)]">{value}</p></div>;
}

/* ---------- HR review ---------- */
function HRReview({ doc, caseObj, run }) {
  const [last, setLast] = useState(doc.boarding_begins_on || "");
  const changed = last && last !== doc.boarding_begins_on;
  const proceed = () => run({ label: "Proceeding with exit", done: "Exit confirmed. Clearance has started.", move: { to: "Clearance", preview: "Clearance starts. The department checklist is created, and each asset return is tracked until clearance is confirmed." } }, async () => {
    await moveExit(doc, caseObj, "Clearance", `HR confirmed the last working day ${dmy(last)} and proceeded with exit`, { boarding_begins_on: last });
    await startChecklist(doc.name);
  });
  const retention = () => run({ label: "Starting retention discussion", done: "Retention discussion started.", move: { to: "Retention", preview: "The case moves to Retention. Record the discussion, then ask the employee to decide, end the discussion, or proceed." } }, () =>
    moveExit(doc, { ...caseObj, retention: { ...(caseObj.retention || {}), open: true, history: caseObj.retention?.history || [] } }, "Retention", "HR opened a retention discussion"));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Info label="Exit type" value={caseObj.type || "Resignation"} />
        <Info label="Resigned on" value={dmy(doc.resignation_letter_date) || "—"} />
        <Info label="Reason" value={caseObj.reason || "—"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-[220px_1fr] sm:items-end">
        <DateField label="Last Working Day" value={last} onChange={setLast} required />
        <p className="text-[12px] text-[var(--color-text-muted)]">{changed ? "The new last working day is saved with the exit." : "Confirm or change the last working day before proceeding."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={proceed} disabled={!last}>Proceed with Exit</Button>
        <Button variant="secondary" onClick={retention}>Start Retention Discussion</Button>
      </div>
    </div>
  );
}

/* ---------- Retention discussion ---------- */
function Retention({ doc, caseObj, run, user }) {
  const r = caseObj.retention || {};
  const [owner, setOwner] = useState(r.owner || user || "");
  const [followUp, setFollowUp] = useState(r.followUp || isoDate());
  const [notes, setNotes] = useState(r.notes || "");
  const [reason, setReason] = useState("");
  const entry = (outcome) => ({ at: isoDate(), owner, followUp, notes, outcome });
  const recorded = (open, outcome) => ({ ...caseObj, retention: { ...r, owner, followUp, notes, open, history: [...(r.history || []), entry(outcome)] } });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <LinkField label="Discussion Owner" linkDoctype="User" value={owner} onChange={setOwner} frappe={frappe} />
        <DateField label="Follow-up Date" value={followUp} onChange={setFollowUp} />
      </div>
      <Field label="HR Discussion Notes"><textarea rows={3} className={areaCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!owner || !followUp} onClick={() => run({ label: "Saving discussion", done: "Discussion recorded." }, () => moveExit(doc, recorded(true, "Recorded"), "Retention", `Retention discussion recorded with ${owner}`))}>Save Discussion</Button>
        <Button disabled={!owner || !followUp} onClick={() => run({ label: "Opening the employee decision", done: "The employee can now decide.", move: { to: "Employee Decision", preview: "The employee is asked to withdraw or continue. They will see the choice on their Resignation page." } }, () => moveExit(doc, recorded(true, "Asked to decide"), "Employee Decision", "HR asked the employee to decide: withdraw or continue"))}>Open Employee Decision</Button>
      </div>
      <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">End the discussion</p>
        <Field label="Reason"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why the discussion is ending" /></Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!reason.trim()} onClick={() => run({ label: "Ending the discussion", done: "Discussion ended. Clearance has started.", move: { to: "Clearance", preview: "Clearance starts. The department checklist is created, and each asset return is tracked until clearance is confirmed." } }, async () => {
            await moveExit(doc, { ...caseObj, retention: { ...r, open: false, history: [...(r.history || []), entry(`Ended: ${reason.trim()}`)] } }, "Clearance", `Retention discussion ended: ${reason.trim()}`);
            await startChecklist(doc.name);
          })}>End Discussion & Continue</Button>
          <Button variant="ghost" onClick={() => run({ label: "Proceeding with exit", done: "Exit confirmed. Clearance has started.", move: { to: "Clearance", preview: "Clearance starts. The department checklist is created, and each asset return is tracked until clearance is confirmed." } }, async () => {
            await moveExit(doc, { ...caseObj, retention: { ...r, open: false } }, "Clearance", "HR proceeded with exit after the retention discussion");
            await startChecklist(doc.name);
          })}>Proceed with Exit</Button>
        </div>
      </div>
      <History items={r.history} />
    </div>
  );
}

function History({ items }) {
  if (!items?.length) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-[12px] font-semibold text-[var(--color-text-muted)]">Discussions so far</p>
      {[...items].reverse().map((h, i) => <p key={i} className="text-[12px] text-[var(--color-text-muted)]">{dmy(h.at)} · {h.owner} · follow-up {dmy(h.followUp)} · {h.outcome}{h.notes ? ` · ${h.notes}` : ""}</p>)}
    </div>
  );
}

/* ---------- Employee decision ---------- */
function EmployeeDecision({ doc, caseObj, run }) {
  const choice = caseObj.decision?.choice;
  const withdrew = choice === "withdraw";
  const proceed = () => run({ label: "Proceeding with exit", done: "Exit confirmed. Clearance has started.", move: { to: "Clearance", preview: "Clearance starts. The department checklist is created, and each asset return is tracked until clearance is confirmed." } }, async () => {
    await moveExit(doc, { ...caseObj, retention: { ...(caseObj.retention || {}), open: false } }, "Clearance", "HR proceeded with exit");
    await startChecklist(doc.name);
  });
  return (
    <div className="space-y-4">
      <Notice tone="info">{choice === "withdraw" ? "The employee chose to withdraw the resignation." : choice === "continue" ? "The employee chose to continue with the exit." : "Waiting for the employee to confirm in their portal (Resignation)."}</Notice>
      <div className="flex flex-wrap gap-2">
        {withdrew && <Button onClick={() => run({ label: "Closing the withdrawal", done: "Withdrawal acknowledged. The case is closed.", move: { to: "Closed", preview: "The case closes as Retained. The employee stays with the company and their status does not change." } }, () => moveExit(doc, { ...caseObj, retention: { ...(caseObj.retention || {}), open: false }, closed: { at: isoDate(), outcome: "Retained" } }, "Closed", "HR acknowledged the withdrawal; the employee stays with the company"))}>Acknowledge Withdrawal & Close</Button>}
        {!withdrew && <Button onClick={proceed}>Proceed with Exit</Button>}
        {!withdrew && <Button variant="secondary" onClick={() => run({ label: "Ending the discussion", done: "Discussion ended. Clearance has started.", move: { to: "Clearance", preview: "Clearance starts. The department checklist is created, and each asset return is tracked until clearance is confirmed." } }, async () => {
          await moveExit(doc, { ...caseObj, retention: { ...(caseObj.retention || {}), open: false } }, "Clearance", "HR ended the retention discussion and proceeded with exit");
          await startChecklist(doc.name);
        })}>End Discussion & Proceed</Button>}
      </div>
    </div>
  );
}

/* ---------- Clearance ---------- */
function Clearance({ doc, caseObj, rows, run, user }) {
  const saved = caseObj.clearance || {};
  const [items, setItems] = useState(() => Object.fromEntries(CLEARANCE_ITEMS.map((i) => [i.key, { done: false, comment: "", ...(saved.items?.[i.key] || {}) }])));
  const [assets, setAssets] = useState(() => rows.map((r) => ({ ...r })));
  const [admin, setAdmin] = useState(saved.adminComment || "");
  const [newAsset, setNewAsset] = useState("");
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState(isoDate());
  const state = clearanceState({ clearance: { items, adminComment: admin } }, assets);

  const patchAsset = (key, p) => setAssets((list) => list.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const addAsset = () => { if (!newAsset.trim()) return; setAssets((l) => [...l, { key: `custom:${Date.now()}`, name: newAsset.trim(), code: "", custom: true, returned: false, outcome: "", comment: "", approver: "" }]); setNewAsset(""); };
  const removeAsset = (key) => setAssets((l) => l.filter((r) => r.key !== key));
  const draft = () => ({ items, assets: { rows: assets }, adminComment: admin });

  const save = () => run({ label: "Saving clearance", done: "Clearance saved." }, () => moveExit(doc, { ...caseObj, clearance: { ...saved, ...draft() } }, "Clearance", "Clearance progress saved"));
  const confirm = async () => {
    if (!state.ready) return;
    await run({ label: "Confirming clearance", done: "Clearance confirmed. Settlement is next.", move: { to: "Settlement", preview: "Every department check is ticked and every asset is settled. Settlement is next." } }, () => moveExit(doc, { ...caseObj, clearance: { ...saved, ...draft(), confirmedAt: isoDate(), confirmedBy: user } }, "Settlement", "Clearance confirmed by HR"));
  };
  const recordRetention = () => run({ label: "Recording discussion", done: "Discussion recorded." }, () => moveExit(doc, { ...caseObj, retention: { ...(caseObj.retention || {}), history: [...(caseObj.retention?.history || []), { at: isoDate(), owner: user, followUp, notes: note, outcome: "Recorded during clearance" }] } }, "Clearance", "Retention discussion recorded during clearance"));
  const withdrew = async () => {
    if (!(await confirmDialog({ title: "Employee Withdrew", message: "The employee withdrew after clearance started. The case moves to reversals before it can close.", confirmLabel: "Continue" }))) return;
    await run({ label: "Moving to withdrawal", done: "Withdrawal recorded. Check what must be reversed." }, () => moveExit(doc, { ...caseObj, clearance: { ...saved, ...draft() } }, "Withdrawn", "Employee withdrew after clearance started"));
  };

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Department checks</p>
        {CLEARANCE_ITEMS.map((i) => (
          <div key={i.key} className="grid gap-2 rounded-md border border-[var(--color-border)] p-3 sm:grid-cols-[260px_1fr] sm:items-center">
            <label className="flex items-start gap-2 text-[13px] text-[var(--color-text)]"><input type="checkbox" className="mt-1" checked={items[i.key].done} onChange={(e) => setItems({ ...items, [i.key]: { ...items[i.key], done: e.target.checked } })} /><span>{i.label}<span className="block text-[11px] text-[var(--color-text-faint)]">{i.hint}</span></span></label>
            <input className={inputCls} value={items[i.key].comment} onChange={(e) => setItems({ ...items, [i.key]: { ...items[i.key], comment: e.target.value } })} placeholder="Who cleared it, or what was confirmed" />
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Assets to recover</p>
        {assets.length === 0 && <p className="text-[12.5px] text-[var(--color-text-muted)]">No assets are held by this employee. Add any others below.</p>}
        {assets.map((r) => {
          const settled = isSettled(r);
          return (
            <div key={r.key} className={`grid gap-2 rounded-md border p-3 lg:grid-cols-[1.1fr_auto_170px_1.2fr_1fr_auto] lg:items-center ${settled ? "border-[var(--color-border)]" : "border-[color-mix(in_srgb,var(--color-amber)_50%,transparent)]"}`}>
              <span className="text-[13px] font-medium text-[var(--color-text)]">{r.name}{r.code && r.code !== r.name && <span className="block text-[11px] text-[var(--color-text-faint)]">{r.code}</span>}</span>
              <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={r.returned} onChange={(e) => patchAsset(r.key, { returned: e.target.checked })} /> Returned</label>
              <select className={inputCls} value={r.outcome} onChange={(e) => patchAsset(r.key, { outcome: e.target.value })}><option value="">Return outcome</option>{RETURN_OUTCOMES.map((o) => <option key={o}>{o}</option>)}</select>
              <input className={inputCls} value={r.comment} onChange={(e) => patchAsset(r.key, { comment: e.target.value })} placeholder={r.outcome === "Exception" ? "Reason for the exception" : "Asset ID or condition"} />
              <input className={inputCls} value={r.approver} disabled={r.outcome !== "Exception"} onChange={(e) => patchAsset(r.key, { approver: e.target.value })} placeholder="Approved by" />
              {r.custom ? <Button variant="ghost" size="sm" onClick={() => removeAsset(r.key)}><Trash2 size={12} /></Button> : <span />}
            </div>
          );
        })}
        <div className="flex gap-2">
          <input className={inputCls} value={newAsset} onChange={(e) => setNewAsset(e.target.value)} placeholder="Other asset (name)" />
          <Button variant="secondary" onClick={addAsset} disabled={!newAsset.trim()}>Add Asset</Button>
        </div>
        <p className="text-[11px] text-[var(--color-text-faint)]">Mark an asset Returned, or choose Not issued if it was never assigned. An Exception needs a reason and the approver.</p>
      </section>

      <Field label="Admin's Overall Comments"><textarea rows={2} className={areaCls} value={admin} onChange={(e) => setAdmin(e.target.value)} placeholder="Overall clearance comments" /></Field>

      <section className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Record a later retention discussion</p>
        <p className="text-[11.5px] text-[var(--color-text-muted)]">The clearance checklist stays available. This does not change the stage.</p>
        <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto] sm:items-end">
          <DateField label="Follow-up" value={followUp} onChange={setFollowUp} />
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notes" />
          <Button variant="secondary" onClick={recordRetention}>Record Retention Discussion</Button>
        </div>
      </section>

      {!state.ready && <Notice tone="info">{[state.missingItems.length ? `Still to tick: ${state.missingItems.join(", ")}.` : "", state.pendingAssets.length ? `Assets not settled: ${state.pendingAssets.join(", ")}.` : "", !state.adminNote ? "Add the admin's overall comments." : ""].filter(Boolean).join(" ")}</Notice>}
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={withdrew}>Employee Withdrew</Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={save}>Save Progress</Button>
          <Button onClick={confirm} disabled={!state.ready}>Confirm Clearance</Button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Withdrawn after clearance ---------- */
function Withdrawn({ doc, caseObj, run }) {
  const rev = caseObj.reversal || {};
  const [checks, setChecks] = useState(() => Object.fromEntries(REVERSAL_ITEMS.map((i) => [i.key, Boolean(rev[i.key])])));
  const ready = REVERSAL_ITEMS.every((i) => checks[i.key]);
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-[var(--color-text-muted)]">Check whether any access or asset actions were already completed, and reverse them. Then close the case as retained.</p>
      {REVERSAL_ITEMS.map((i) => <label key={i.key} className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={checks[i.key]} onChange={(e) => setChecks({ ...checks, [i.key]: e.target.checked })} /> {i.label}</label>)}
      <Button disabled={!ready} onClick={() => run({ label: "Closing the case", done: "Withdrawal recorded. The case is closed.", move: { to: "Closed", preview: "The withdrawal is checked and reversed. The case closes as Retained." } }, () => moveExit(doc, { ...caseObj, reversal: checks, closed: { at: isoDate(), outcome: "Retained" } }, "Closed", "Withdrawal checked and reversed; the employee stays with the company"))}>Close as Retained</Button>
    </div>
  );
}

/* ---------- Settlement ---------- */
// Accounting records the final settlement. HR can see it here, but only Accounts users can change it (the server enforces this too).
const SETTLE_ROLES = ["Accounts Manager", "Accounts User", "System Manager"];
function Settlement({ doc, caseObj, run }) {
  const { user: me } = useAuth();
  const canSettle = (me?.erpRoles || []).some((r) => SETTLE_ROLES.includes(r));
  const s = caseObj.settlement || {};
  const [amount, setAmount] = useState(s.amount ?? "");
  const [reference, setReference] = useState(s.reference || "");
  const open = Boolean(caseObj.retention?.open);
  if (!canSettle) {
    return (
      <div className="space-y-3">
        <Notice tone="info">Accounting records the final settlement. HR can see it here, but only Accounts users can change it.</Notice>
        {s.complete
          ? <p className="text-[13px] text-[var(--color-text)]">Settled: ₹{s.amount} · reference {s.reference} · on {dmy(s.at)}</p>
          : <p className="text-[12px] text-[var(--color-text-muted)]">Waiting for Accounting to record the settlement.</p>}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {open && <Notice tone="info">A retention discussion is still open. Close it before the settlement can be marked complete.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Settlement Amount (₹)"><input type="number" min="0" step="0.01" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Payment or Settlement Reference"><input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      </div>
      <Button disabled={open || !reference.trim() || amount === ""} onClick={() => run({ label: "Completing settlement", done: "Settlement complete. Documents are next.", move: { to: "Documents", preview: 'Settlement of ₹${amount || 0} (ref ${reference.trim()}) is recorded. Documents are next.' } }, () => frappe.callMethod("ethx_exit_case", { action: "settle", name: doc.name, amount: Number(amount), reference: reference.trim() }))}>Mark Settlement Complete</Button>
    </div>
  );
}

/* ---------- Letters, attachments, package, close ---------- */
function Documents({ doc, emp, caseObj, files, run, reload }) {
  const defaults = emp ? letterDefaults(emp, doc) : null;
  const stored = caseObj.documents || {};
  const [rel, setRel] = useState(stored.relieving || defaults?.relieving || { body: "", signatory: "" });
  const [exp, setExp] = useState(stored.experience || defaults?.experience || { body: "", signatory: "" });
  const [picked, setPicked] = useState([]);
  const [uploadErr, setUploadErr] = useState("");
  const [uploading, setUploading] = useState(false);
  const sent = stored.sent;
  // Contact details the documents go to, and the rehire status recorded at close. Both are kept on the Employee record.
  const [contact, setContact] = useState({ personal_email: emp?.personal_email || "", current_address: emp?.current_address || "" });
  const [rehire, setRehire] = useState(emp?.custom_rehire_status || "");
  const isTermination = caseObj.type === "Termination";
  const to = contact.personal_email || emp?.company_email || emp?.user_id || "";
  const who = emp?.employee_name || doc.employee_name || "";
  const company = emp?.company || doc.company || "";
  const settled = Boolean(caseObj.settlement?.complete);

  async function upload() {
    if (!picked.length) return;
    if (files.length + picked.length > MAX_DOCS) return setUploadErr(`Up to ${MAX_DOCS} files can be attached to an exit. ${files.length} are attached already.`);
    if (picked.some(tooBig)) return setUploadErr(`Each file must be ${MAX_DOC_MB} MB or smaller.`);
    setUploading(true);
    setUploadErr("");
    try {
      const r = await frappe.uploadFiles(picked, { doctype: "Employee Separation", docname: doc.name, isPrivate: true });
      if (r.failed.length) setUploadErr(`${r.failed.length} file(s) couldn't be attached.`);
      setPicked([]);
      reload();
    } catch (e) {
      setUploadErr(errMsg(e, "Couldn't attach the files."));
    }
    setUploading(false);
  }
  const removeFile = async (f) => {
    if (!(await confirmDialog({ title: "Remove File", message: `Remove ${f.file_name} from this exit?`, confirmLabel: "Remove" }))) return;
    await frappe.deleteDoc("File", f.name).catch(() => null);
    reload();
  };

  const saveLetters = () => run({ label: "Saving letters", done: "Letters saved." }, () => moveExit(doc, { ...caseObj, documents: { ...stored, relieving: rel, experience: exp } }, "Documents", "Relieving letter and experience certificate edited"));
  const sendPack = async () => {
    if (!to) return notify({ tone: "error", title: "No Email", message: "Add a personal or company email to the employee record first." });
    const count = files.length;
    if (!(await confirmDialog({ title: "Send Document Package", message: `Email the relieving letter and experience certificate to ${to}${count ? ` with ${count} attached file${count === 1 ? "" : "s"}` : ""}?`, confirmLabel: "Send Package" }))) return;
    await run({ label: "Sending the package", done: `Package sent to ${to}.` }, async () => {
      const body = `<p>Dear ${who},</p><p>${rel.body}</p><p>${rel.signatory}</p><hr/><p>${exp.body}</p><p>${exp.signatory}</p>`;
      await emailDocument({ doctype: "Employee Separation", name: doc.name, to, subject: `Relieving Letter and Experience Certificate - ${who}`, message: body, printFormat: false, files: files.map((f) => f.name) });
      await moveExit(doc, { ...caseObj, documents: { ...stored, relieving: rel, experience: exp, sent: { at: isoDate(), to, count } } }, "Documents", `Document package emailed to ${to}${count ? ` with ${count} file(s)` : ""}`);
    });
  };
  const saveContact = () => run({ label: "Saving contact details", done: "Contact details saved." }, () => frappe.updateDoc("Employee", doc.employee, { personal_email: contact.personal_email || null, current_address: contact.current_address || null }));
  const close = async () => {
    if (isTermination && !rehire) return notify({ tone: "error", title: "Choose the Rehire Status", message: "For a termination, say whether the person is eligible for rehire, not eligible, or blacklisted." });
    if (!(await confirmDialog({ title: "Close Exit Case", message: `Close the case for ${who}? Their employee status becomes Left from ${dmy(doc.boarding_begins_on)} and their work login is switched off.`, confirmLabel: "Close Exit Case" }))) return;
    await run({ label: "Closing the case", done: "Exit case closed. The employee is marked as Left and their work login is off." }, async () => {
      // The work login goes off first: if that fails, nothing else changes and the case can be closed again.
      if (emp?.user_id) await frappe.callMethod("ethx_employee_login_access", { employee: doc.employee, enable: 0 });
      const changes = { status: "Left", relieving_date: doc.boarding_begins_on, personal_email: contact.personal_email || null, current_address: contact.current_address || null };
      if (rehire) changes.custom_rehire_status = rehire;
      await frappe.updateDoc("Employee", doc.employee, changes);
      await moveExit(doc, { ...caseObj, closed: { at: isoDate(), outcome: "Exited", rehire: rehire || null } }, "Closed", `Exit case closed; employee marked as Left, work login switched off${rehire ? `, rehire: ${rehire}` : ""}`);
    });
  };

  return (
    <div className="space-y-6">
      {!settled && <Notice tone="info">Settlement must be marked complete before the documents are sent.</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Letter title="Relieving Letter" value={rel} onChange={setRel} />
        <Letter title="Experience Certificate" value={exp} onChange={setExp} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={saveLetters}>Save Letters</Button>
        <Button variant="ghost" onClick={() => printLetter("Relieving Letter", rel.body, rel.signatory, company)}>Download Relieving Letter (PDF)</Button>
        <Button variant="ghost" onClick={() => printLetter("Experience Certificate", exp.body, exp.signatory, company)}>Download Experience Certificate (PDF)</Button>
      </div>
      <p className="text-[11.5px] text-[var(--color-text-faint)]">The PDF opens the print view; choose Save as PDF in the browser.</p>

      <section className="space-y-2">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Supporting files ({files.length} of {MAX_DOCS}, up to {MAX_DOC_MB} MB each)</p>
        {files.map((f) => (
          <div key={f.name} className="flex items-center justify-between gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-[12.5px]">
            <span className="truncate text-[var(--color-text)]">{f.file_name}</span>
            <Button variant="ghost" size="sm" onClick={() => removeFile(f)}><Trash2 size={12} /> Remove</Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" multiple className={inputCls} onChange={(e) => { setPicked([...e.target.files]); setUploadErr(""); }} />
          <Button variant="secondary" onClick={upload} disabled={!picked.length || uploading}>{uploading ? "Attaching…" : "Attach Files"}</Button>
        </div>
        {uploadErr && <Notice>{uploadErr}</Notice>}
      </section>

      <section className="space-y-3 rounded-lg border border-[var(--color-border)] p-3">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Contact after exit and rehire</p>
        <p className="text-[12px] text-[var(--color-text-muted)]">The documents go to the personal email below. Both details are saved on the employee's record.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Personal Email"><input type="email" className={inputCls} value={contact.personal_email} onChange={(e) => setContact({ ...contact, personal_email: e.target.value })} /></Field>
          <Field label="Current Address"><textarea rows={2} className={inputCls} value={contact.current_address} onChange={(e) => setContact({ ...contact, current_address: e.target.value })} /></Field>
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <Field label={isTermination ? "Rehire Status (required for a termination)" : "Rehire Status"}>
            <select className={inputCls} value={rehire} onChange={(e) => setRehire(e.target.value)}>
              <option value="">{isTermination ? "Choose…" : "Not decided"}</option>
              {REHIRE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <div><Button variant="secondary" onClick={saveContact}>Save Contact Details</Button></div>
        </div>
      </section>

      <section className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Send the package</p>
        <p className="text-[12px] text-[var(--color-text-muted)]">To: {to || "no email on the employee record"}{sent ? ` · last sent ${dmy(sent.at)} to ${sent.to}` : ""}</p>
        <Button onClick={sendPack} disabled={!settled}><Send size={13} /> Send Document Package</Button>
      </section>

      <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-4">
        <Button onClick={close} disabled={!settled || !sent}>Close Exit Case</Button>
      </div>
    </div>
  );
}

function Letter({ title, value, onChange }) {
  return (
    <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
      <p className="text-[12.5px] font-semibold text-[var(--color-text)]">{title}</p>
      <textarea rows={6} className={areaCls} value={value.body} onChange={(e) => onChange({ ...value, body: e.target.value })} />
      <input className={inputCls} value={value.signatory} onChange={(e) => onChange({ ...value, signatory: e.target.value })} placeholder="Signatory" />
    </div>
  );
}
