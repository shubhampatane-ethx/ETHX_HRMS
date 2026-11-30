// The ETHX recruitment process (as on the Recruitment Process Flowchart): the step tracker on each candidate, and the
// live flowchart page (HR › Recruitment › Process Flow) showing how many candidates are at every step of each path.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Check, CheckCircle2, ClipboardCheck, Clock3, FileSignature, GitBranch, Handshake, PauseCircle, RotateCcw, ThumbsDown, ThumbsUp, UserCheck, Workflow } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../../components/ui/primitives";
import { Async, Empty, Field, inputCls, Modal, Notice, PageHeader, Panel, Stat } from "../../../components/employee/EmployeeShell";
import { daysUntil, dmy, dmyHm, errMsg, isoDate, useAsync } from "../../../lib/employeePortal";
import { canApprove, emailDocument, listApplicants, listInterviews, listOffers, listOpenings, listRequisitions, offerStage, regretEmail } from "../../../lib/recruitment";
import {
  AGREEMENTS, closeRequirement, completeStep, DOC_CHECKLISTS, EXTERNAL_STEPS, FINAL_STEP, flowInstalled, flowState, hiringTypeLabel, INTERNAL_STEPS, isExternal, PATH_TONE, pathOf, recordClientDecision,
  reopenStep, REQUIREMENT_STEPS, requirementStatus,
} from "../../../lib/recruitmentFlow";
import { useAuth } from "../../../context/AuthContext";
import { candidateUrl, enc, HiringTypeBadge, SetupHint } from "./shared";

const tint = (c, p) => `color-mix(in srgb, ${c} ${p}%, transparent)`;
const LANE = { internal: { tone: PATH_TONE.internal, text: "var(--color-red-hover)", title: "Internal Hiring · ETHX" }, external: { tone: PATH_TONE.external, text: "#4f8cff", title: "External Hiring · Client" } };
const DECISION = {
  Hold: { tone: "var(--color-amber)", icon: PauseCircle, label: "Hold / Feedback pending", sub: "Set follow-up date" },
  Selected: { tone: "var(--color-green)", icon: ThumbsUp, label: "Selected", sub: "Proceed to approval" },
  Rejected: { tone: "var(--color-red-hover)", icon: ThumbsDown, label: "Rejected", sub: "Notify & close application" },
};

/* ================================ candidate tracker ================================ */

/**
 * The process on a candidate's profile: which path they're on, every step with its state and details, and the action
 * for the step they're at. Steps done elsewhere in the app (interviews, offers, hiring) tick themselves.
 */
export function ProcessTracker({ applicant, opening, requisition, interviews, offers, employee, onboarding, onChanged, onSchedule, onOffer, onOpenOffer, onHire, onReject }) {
  const { user } = useAuth();
  const [step, setStep] = useState(null); // step being completed in a modal
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const st = flowState(applicant, { opening, requisition, interviews, offers, employee, onboarding });
  const lane = LANE[st.path];
  const doneCount = st.steps.filter((s) => s.done).length;
  const approver = canApprove(user);
  const lastManual = [...st.steps].reverse().find((s) => s.done && !s.auto && s.data?.on)?.id;

  async function undo(s) {
    setBusy(true);
    setErr("");
    try { await reopenStep(applicant, s.id, s.label); onChanged(); } catch (x) { setErr(errMsg(x, "Couldn't reopen the step.")); }
    setBusy(false);
  }

  if (!flowInstalled(applicant)) {
    return <Panel title="Recruitment Process"><Notice tone="info">The process steps need the latest recruitment setup. It's installed automatically the next time the Administrator signs in.</Notice></Panel>;
  }

  return (
    <Panel title="Recruitment Process" hint={`${lane.title}${opening?.custom_client ? ` · ${opening.custom_client}` : ""} · step ${Math.min(doneCount + 1, st.steps.length)} of ${st.steps.length}`} action={<Link to="/hr/recruitment/process" className="flex items-center gap-1 text-[12px] text-[var(--color-red-hover)] hover:underline"><Workflow size={13} /> Flowchart</Link>}>
      <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-2)]"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${(doneCount / st.steps.length) * 100}%`, background: lane.tone }} /></div>
      {st.ended && <Notice>Process closed - {st.ended === "Rejected" ? "rejected" : "withdrawn"}{applicant.custom_reject_reason ? `: ${applicant.custom_reject_reason}` : ""}.</Notice>}
      {!st.ended && st.onHold && <Notice tone="info">On hold - client feedback pending{st.followUp ? `. Follow up on ${dmy(st.followUp)}${st.followUp < isoDate() ? " (overdue)" : ""}` : ""}.</Notice>}
      {st.complete && <Notice tone="info">Every step is done. <Link to={`/hr/recruitment/openings/${enc(applicant.job_title || "")}`} className="underline">Update the requirement status</Link> - keep it open for unfilled positions, close it when all are filled.</Notice>}
      {!opening && <Notice tone="info">This candidate isn't linked to an opening (talent pool), so the internal path is shown. Link them to an opening to follow a client's process.</Notice>}

      <ol className="mt-3 space-y-0">
        {st.requirement.map((s) => <StepRow key={s.id} s={s} lane={lane} compact />)}
        {st.steps.map((s, i) => (
          <StepRow key={s.id} s={s} lane={lane} last={i === st.steps.length - 1}
            action={s.state === "current" && !st.ended ? (
              <CurrentAction s={s} st={st} applicant={applicant} opening={opening} interviews={interviews} employee={employee} approver={approver}
                onComplete={() => setStep(s)} onSchedule={onSchedule} onOffer={onOffer} onOpenOffer={onOpenOffer} onHire={onHire} onReject={onReject} />
            ) : null}
            onUndo={s.id === lastManual && !st.ended ? () => undo(s) : null} busy={busy} />
        ))}
        <StepRow s={{ ...FINAL_STEP, state: st.complete ? "current" : "upcoming" }} lane={lane} last compact />
      </ol>
      {err && <div className="mt-3"><Notice>{err}</Notice></div>}
      {step && <StepModal step={step} st={st} applicant={applicant} opening={opening} user={user} onClose={() => setStep(null)} onSaved={() => { setStep(null); onChanged(); }} />}
    </Panel>
  );
}

function StepRow({ s, lane, action, onUndo, busy, compact, last }) {
  const done = s.state === "done";
  const cur = s.state === "current";
  const d = s.data || {};
  const details = [d.decision && `Decision: ${d.decision}`, d.follow_up && `follow up ${dmy(d.follow_up)}`, d.employment && `${d.employment}`, d.joining && `joining ${dmy(d.joining)}`, d.submitted_on && `submitted ${dmy(d.submitted_on)}`, d.client_ref && `ref ${d.client_ref}`,
    d.engagement_start && `start ${dmy(d.engagement_start)}`, d.po && `PO / ref ${d.po}`, d.project && `project ${d.project}`, Array.isArray(d.rounds) && d.rounds.length && `${d.rounds.length} client round(s)`, Array.isArray(d.checked) && `${d.checked.length} item(s) checked`, d.note].filter(Boolean);
  return (
    <li className="relative flex gap-3 pb-3">
      {!last && <span className="absolute left-[11px] top-6 bottom-0 w-px" style={{ background: done ? lane.tone : "var(--color-border)" }} />}
      <span className={`relative z-[1] mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${cur ? "animate-pulse" : ""}`}
        style={{ borderColor: done || cur ? lane.tone : "var(--color-border-strong)", background: done ? lane.tone : cur ? tint(lane.tone, 18) : "var(--color-surface)" }}>
        {done ? <Check size={13} className="text-white" strokeWidth={3} /> : cur ? <span className="h-2 w-2 rounded-full" style={{ background: lane.tone }} /> : null}
      </span>
      <div className={`min-w-0 flex-1 ${cur && action ? "rounded-lg border p-3" : ""}`} style={cur && action ? { borderColor: tint(lane.tone, 45), background: tint(lane.tone, 6) } : undefined}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-[13px] ${done || cur ? "font-medium text-[var(--color-text)]" : "text-[var(--color-text-muted)]"} ${compact && !cur ? "text-[12.5px]" : ""}`}>{s.label}{s.approval && <span className="ml-1.5 rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--color-text-muted)]">needs approval</span>}</p>
            {(cur || !done) && s.sub && <p className="text-[11.5px] text-[var(--color-text-faint)]">{s.sub}</p>}
            {done && (details.length > 0 || d.on) && <p className="text-[11.5px] text-[var(--color-text-muted)]">{details.join(" · ")}{d.on && <span className="text-[var(--color-text-faint)]">{details.length ? " · " : ""}{dmyHm(d.on)}{d.by ? ` · ${d.by}` : ""}</span>}</p>}
            {done && s.auto && <p className="text-[11px] text-[var(--color-text-faint)]">Done (recorded in interviews / offers / hiring, or passed by a later step)</p>}
          </div>
          {onUndo && <button type="button" disabled={busy} onClick={onUndo} title="Reopen this step" className="shrink-0 rounded p-1 text-[var(--color-text-faint)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"><RotateCcw size={12} /></button>}
        </div>
        {action && <div className="mt-2.5">{action}</div>}
      </div>
    </li>
  );
}

function CurrentAction({ s, st, applicant, interviews, employee, approver, onComplete, onSchedule, onOffer, onOpenOffer, onHire, onReject }) {
  const pending = (interviews || []).filter((i) => i.docstatus === 0);
  const btn = (label, onClick, opts = {}) => <Button type="button" variant={opts.variant || "primary"} className="!px-3 !py-1.5 !text-[12px]" onClick={onClick} disabled={opts.disabled}>{opts.icon}{label}</Button>;
  const manual = <button type="button" onClick={onComplete} className="text-[11.5px] text-[var(--color-text-muted)] underline-offset-2 hover:underline">Mark done manually</button>;
  const row = (...xs) => <div className="flex flex-wrap items-center gap-2">{xs}</div>;
  switch (s.id) {
    case "screen":
      return row(btn("Shortlist", onComplete, { icon: <UserCheck size={13} /> }), btn("Reject", onReject, { variant: "ghost" }));
    case "ethx_interview":
      return <>{pending.length > 0 && <p className="mb-2 text-[12px] text-[var(--color-text-muted)]">{pending.length} interview(s) scheduled - record the panel's decision (Decide) in Interviews below. A Cleared round completes this step.</p>}{row(btn(pending.length ? "Schedule Another Round" : "Schedule Interview", onSchedule, { variant: pending.length ? "secondary" : "primary" }), manual)}</>;
    case "final_selection":
    case "client_confirmation":
      return approver ? row(btn(s.id === "final_selection" ? "Approve Selection" : "Record Approval", onComplete, { icon: <ClipboardCheck size={13} /> }), s.id === "final_selection" && btn("Reject", onReject, { variant: "ghost" }))
        : <p className="text-[12px] text-[var(--color-amber)]">Waiting for an HR Manager to approve.</p>;
    case "offer":
      return st.offer ? row(<span key="o" className="text-[12px] text-[var(--color-text-muted)]">Offer {st.offer.name}: <b className="text-[var(--color-text)]">{offerStage(st.offer)}</b> - approve, send and record the candidate's response on Offers.</span>, btn("Open Offer", onOpenOffer, { variant: "secondary", icon: <Handshake size={13} /> }))
        : row(btn(st.path === "external" ? "Draft Offer / Engagement" : "Draft Offer", onOffer, { icon: <FileSignature size={13} /> }), manual);
    case "joining":
      return employee ? <p className="text-[12px] text-[var(--color-green)]">Employee {employee.employee_name} ({employee.name}) created.</p>
        : st.offer?.status === "Accepted" ? row(btn("Confirm Joining & Create Employee", onHire, { icon: <UserCheck size={13} /> }), manual)
        : <>{row(<span key="w" className="text-[12px] text-[var(--color-text-muted)]">Needs an accepted offer first.</span>, manual)}</>;
    case "client_decision":
      return st.onHold ? row(<span key="h" className="text-[12px] text-[var(--color-amber)]">On hold{st.followUp ? ` - follow up ${dmy(st.followUp)}` : ""}.</span>, btn("Update Client Decision", onComplete, { variant: "secondary" }))
        : row(btn("Record Client Decision", onComplete, { icon: <GitBranch size={13} /> }));
    default:
      return row(btn(ACTION_LABEL[s.id] || "Complete Step", onComplete, { icon: <CheckCircle2 size={13} /> }));
  }
}
const ACTION_LABEL = { hr_round: "Record HR Round", documentation: "Documentation Checklist", documents: "Documents / BGV Checklist", submit_client: "Submit to Client", client_interview: "Record Client Rounds", agreements: "Agreements Checklist", onboarding: "Complete Onboarding" };

/* ---------------------------------- step forms ---------------------------------- */

function StepModal({ step, st, applicant, opening, user, onClose, onSaved }) {
  const prev = st.flow[step.id] || {};
  const [f, setF] = useState(() => ({
    note: "", joining: prev.joining || "", notice: applicant.custom_notice_days || "", ctc: "", employment: prev.employment || (String(opening?.employment_type || "").match(/contract/i) ? "Contractual" : "Permanent"),
    checked: prev.checked || [], submitted_on: prev.submitted_on || isoDate(), client_ref: prev.client_ref || "", consent: Number(applicant.custom_consent) === 1, rounds: prev.rounds || [],
    round: { name: "", date: isoDate(), result: "Cleared", feedback: "" }, decision: prev.decision || "", follow_up: prev.follow_up || "", reason: "", regret: true,
    engagement_start: prev.engagement_start || "", po: prev.po || "", rate: "", project: prev.project || "", onboarded_on: prev.onboarded_on || isoDate(),
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e }));
  const toggle = (item) => setF((v) => ({ ...v, checked: v.checked.includes(item) ? v.checked.filter((x) => x !== item) : [...v.checked, item] }));
  const by = user?.email;
  const list = step.id === "agreements" ? AGREEMENTS : step.id === "onboarding" ? (st.path === "external" ? ["Client onboarding / induction done", "Client system access & ID issued", "Project / reporting manager confirmed"] : ["ETHX orientation done", "Laptop, email & access issued", "Buddy / reporting manager assigned", "Policies acknowledged"]) : DOC_CHECKLISTS[f.employment] || [];

  async function save(e) {
    e?.preventDefault();
    setErr("");
    const note = f.note.trim();
    try {
      setBusy(true);
      switch (step.id) {
        case "hr_round": {
          const patch = {};
          if (f.ctc !== "") patch.custom_expected_ctc = Number(f.ctc);
          if (f.notice !== "") patch.custom_notice_days = Number(f.notice);
          if (Object.keys(patch).length) await frappe.updateDoc("Job Applicant", applicant.name, patch);
          await completeStep(applicant, step.id, { joining: f.joining || null, note: note || (f.ctc ? "Compensation agreed (recorded as expected CTC)" : ""), by }, { label: step.label });
          break;
        }
        case "documentation":
        case "documents":
        case "agreements":
        case "onboarding": {
          const missing = list.filter((x) => !f.checked.includes(x));
          if (missing.length && !note) { setBusy(false); return setErr(`Not ticked yet: ${missing.join(", ")}. Tick them, or add a note saying why it's done anyway.`); }
          await completeStep(applicant, step.id, { checked: f.checked, ...(step.id.startsWith("doc") ? { employment: f.employment } : {}), ...(step.id === "onboarding" ? { onboarded_on: f.onboarded_on, project: f.project || null } : {}), note, by }, { label: step.label });
          break;
        }
        case "submit_client": {
          if (!f.consent) { setBusy(false); return setErr("The candidate's consent to share their profile with the client is required."); }
          if (Number(applicant.custom_consent) !== 1) await frappe.updateDoc("Job Applicant", applicant.name, { custom_consent: 1, custom_consent_on: `${isoDate()} ${new Date().toTimeString().slice(0, 8)}` });
          await completeStep(applicant, step.id, { submitted_on: f.submitted_on, client_ref: f.client_ref.trim() || null, note, by }, { label: `Profile submitted to ${opening?.custom_client || "the client"}` });
          break;
        }
        case "client_interview": {
          if (!f.rounds.length) { setBusy(false); return setErr("Add at least one client round."); }
          await completeStep(applicant, step.id, { rounds: f.rounds, note, by }, { label: step.label });
          break;
        }
        case "client_decision": {
          if (!f.decision) { setBusy(false); return setErr("Choose the client's decision."); }
          if (f.decision === "Hold" && !f.follow_up) { setBusy(false); return setErr("Set a follow-up date for the hold."); }
          if (f.decision === "Rejected" && !f.reason.trim()) { setBusy(false); return setErr("Give the client's reason."); }
          await recordClientDecision(applicant, { decision: f.decision, follow_up: f.follow_up, note, reason: f.reason.trim() });
          if (f.decision === "Rejected" && f.regret) {
            try { const m = regretEmail(applicant, opening); await emailDocument({ doctype: "Job Applicant", name: applicant.name, to: applicant.email_id, subject: m.subject, message: m.message, printFormat: false }); } catch { /* recorded; email can be sent later */ }
          }
          break;
        }
        case "client_confirmation":
          await completeStep(applicant, step.id, { engagement_start: f.engagement_start || null, po: f.po.trim() || null, note, approved_by: by, by }, { label: step.label });
          break;
        case "final_selection":
          await completeStep(applicant, step.id, { note, approved_by: by, by }, { label: "Final selection approved" });
          break;
        default:
          await completeStep(applicant, step.id, { note: note || "Marked done", by }, { label: step.label });
      }
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the step."));
      setBusy(false);
    }
  }

  async function addRound() {
    if (!f.round.name.trim()) return setErr("Name the client round.");
    setErr("");
    const rounds = [...f.rounds, { ...f.round, name: f.round.name.trim() }];
    setF((v) => ({ ...v, rounds, round: { name: "", date: isoDate(), result: "Cleared", feedback: "" } }));
  }

  const footer = (label) => <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : label}</Button></div>;

  return (
    <Modal title={step.label} onClose={onClose} wide={["client_decision", "client_interview", "documentation", "documents"].includes(step.id)}>
      <form onSubmit={save} className="space-y-3">
        {step.sub && <p className="text-[12px] text-[var(--color-text-muted)]">{step.sub}</p>}

        {step.id === "hr_round" && <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Agreed CTC (₹/Yr)" hint="Saved as expected CTC (HR only)"><input type="number" min="0" className={inputCls} value={f.ctc} onChange={set("ctc")} placeholder={applicant.custom_expected_ctc ? String(applicant.custom_expected_ctc) : ""} /></Field>
            <Field label="Notice Period (Days)"><input type="number" min="0" className={inputCls} value={f.notice} onChange={set("notice")} /></Field>
            <DateField label="Expected Joining" value={f.joining} onChange={set("joining")} />
          </div>
        </>}

        {(step.id === "documentation" || step.id === "documents") && (
          <Field label="Employment Type"><div className="flex gap-2">{Object.keys(DOC_CHECKLISTS).map((k) => <button key={k} type="button" onClick={() => setF((v) => ({ ...v, employment: k, checked: [] }))} className={`rounded-md border px-3 py-1.5 text-[12px] ${f.employment === k ? "border-[var(--color-red)] bg-[var(--color-red-wash)] text-[var(--color-text)]" : "border-[var(--color-border)] text-[var(--color-text-muted)]"}`}>{k}</button>)}</div></Field>
        )}
        {["documentation", "documents", "agreements", "onboarding"].includes(step.id) && (
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {list.map((item) => <label key={item} className="flex items-start gap-2 rounded-md border border-[var(--color-border)] px-2.5 py-2 text-[12.5px] text-[var(--color-text)]"><input type="checkbox" className="mt-0.5" checked={f.checked.includes(item)} onChange={() => toggle(item)} />{item}</label>)}
          </div>
        )}
        {step.id === "onboarding" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DateField label={st.path === "external" ? "Client Onboarding Date" : "Orientation Date"} value={f.onboarded_on} onChange={set("onboarded_on")} />
            <LinkField label="Project (Optional)" linkDoctype="Project" titleField="project_name" value={f.project} onChange={set("project")} frappe={frappe} />
          </div>
        )}

        {step.id === "submit_client" && <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DateField label="Submitted On" value={f.submitted_on} onChange={set("submitted_on")} required />
            <Field label="Client Reference (Optional)"><input className={inputCls} value={f.client_ref} onChange={set("client_ref")} placeholder="e.g. client's requisition / email subject" /></Field>
          </div>
          <label className="flex items-start gap-2 text-[12.5px] text-[var(--color-text)]"><input type="checkbox" className="mt-0.5" checked={f.consent} onChange={set("consent")} /> {applicant.applicant_name} agreed to their profile being shared with {opening?.custom_client || "the client"}</label>
        </>}

        {step.id === "client_interview" && <>
          {f.rounds.length > 0 && (
            <ul className="space-y-1.5">{f.rounds.map((r, i) => (
              <li key={i} className="flex items-start justify-between gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-[12.5px]">
                <span><b className="font-medium text-[var(--color-text)]">{r.name}</b> · {dmy(r.date)} · <span style={{ color: r.result === "Cleared" ? "var(--color-green)" : r.result === "Rejected" ? "var(--color-red-hover)" : "var(--color-amber)" }}>{r.result}</span>{r.feedback && <span className="block text-[var(--color-text-muted)]">{r.feedback}</span>}</span>
                <button type="button" onClick={() => setF((v) => ({ ...v, rounds: v.rounds.filter((_, j) => j !== i) }))} className="text-[11px] text-[var(--color-text-faint)] hover:text-[var(--color-red-hover)]">Remove</button>
              </li>
            ))}</ul>
          )}
          <div className="space-y-2 rounded-lg border border-dashed border-[var(--color-border-strong)] p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Field label="Client Round"><input className={inputCls} value={f.round.name} onChange={(e) => setF((v) => ({ ...v, round: { ...v.round, name: e.target.value } }))} placeholder="e.g. Client technical" /></Field>
              <DateField label="Date" value={f.round.date} onChange={(d) => setF((v) => ({ ...v, round: { ...v.round, date: d } }))} />
              <Field label="Result"><select className={inputCls} value={f.round.result} onChange={(e) => setF((v) => ({ ...v, round: { ...v.round, result: e.target.value } }))}>{["Cleared", "Feedback pending", "Rejected"].map((x) => <option key={x}>{x}</option>)}</select></Field>
            </div>
            <Field label="Client Feedback"><textarea rows={2} className={inputCls} value={f.round.feedback} onChange={(e) => setF((v) => ({ ...v, round: { ...v.round, feedback: e.target.value } }))} /></Field>
            <div className="flex justify-end"><Button type="button" variant="secondary" onClick={addRound}>Add Round</Button></div>
          </div>
          <p className="text-[11.5px] text-[var(--color-text-faint)]">Add every client round, then save. The client's overall decision is the next step.</p>
        </>}

        {step.id === "client_decision" && <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {Object.entries(DECISION).map(([k, m]) => {
              const on = f.decision === k;
              const Icon = m.icon;
              return (
                <button key={k} type="button" onClick={() => setF((v) => ({ ...v, decision: k }))} className="rounded-lg border p-3 text-center transition-colors" style={{ borderColor: on ? m.tone : tint(m.tone, 35), background: tint(m.tone, on ? 18 : 6) }}>
                  <Icon size={18} className="mx-auto" style={{ color: m.tone }} />
                  <span className="mt-1 block text-[13px] font-semibold" style={{ color: m.tone }}>{m.label}</span>
                  <span className="block text-[11px] text-[var(--color-text-muted)]">{m.sub}</span>
                </button>
              );
            })}
          </div>
          {f.decision === "Hold" && <DateField label="Follow Up On" value={f.follow_up} onChange={set("follow_up")} required />}
          {f.decision === "Rejected" && <>
            <Field label="Client's Reason"><textarea required rows={2} className={inputCls} value={f.reason} onChange={set("reason")} /></Field>
            <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={f.regret} onChange={set("regret")} /> Email a polite regret note to {applicant.email_id} and close the application</label>
          </>}
          {f.decision === "Selected" && <p className="text-[12px] text-[var(--color-text-muted)]">Next: client confirmation & commercial approval.</p>}
        </>}

        {step.id === "client_confirmation" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DateField label="Engagement Start" value={f.engagement_start} onChange={set("engagement_start")} />
            <Field label="PO / Engagement Reference"><input className={inputCls} value={f.po} onChange={set("po")} /></Field>
          </div>
        )}

        <Field label={step.approval ? "Approval Note" : "Note (Optional)"}><textarea rows={2} className={inputCls} value={f.note} onChange={set("note")} /></Field>
        {err && <Notice>{err}</Notice>}
        {footer(step.id === "client_decision" ? "Save Decision" : step.approval ? "Approve" : "Mark Step Done")}
      </form>
    </Modal>
  );
}

/* ================================ flowchart page ================================ */

async function loadProcess() {
  const [openings, apps, interviews, offers, reqs, emps] = await Promise.all([
    listOpenings(),
    listApplicants(),
    listInterviews().catch(() => []),
    listOffers([["docstatus", "<", 2]]).catch(() => []),
    listRequisitions().catch(() => []),
    frappe.getList("Employee", { filters: [["job_applicant", "is", "set"]], fields: ["name", "employee_name", "job_applicant"], limit: 0 }).catch(() => []),
  ]);
  const byOpening = Object.fromEntries(openings.map((o) => [o.name, o]));
  const byReq = Object.fromEntries(reqs.map((r) => [r.name, r]));
  const empBy = Object.fromEntries(emps.map((e) => [e.job_applicant, e]));
  const intBy = {};
  interviews.forEach((i) => { (intBy[i.job_applicant] ||= []).push(i); });
  const offBy = {};
  offers.forEach((o) => { (offBy[o.job_applicant] ||= []).push(o); });
  const people = apps.map((a) => {
    const opening = byOpening[a.job_title] || null;
    const st = flowState(a, { opening, requisition: opening?.job_requisition ? byReq[opening.job_requisition] : null, interviews: intBy[a.name], offers: offBy[a.name], employee: empBy[a.name] });
    return { a, opening, st };
  });
  return { openings, reqs, people };
}

export default function ProcessFlow() {
  const data = useAsync(loadProcess, []);
  const [pick, setPick] = useState(null); // { lane, step } | { decision } | { common }
  const today = isoDate();
  const d = data.data;

  const at = useMemo(() => {
    const m = { internal: {}, external: {}, decision: { Hold: [], Selected: [], Rejected: [] }, ended: [], done: [] };
    (d?.people || []).forEach((p) => {
      const lane = p.st.path;
      const dec = p.st.flow.client_decision?.decision;
      if (lane === "external" && dec) m.decision[dec]?.push(p);
      if (p.st.ended) return m.ended.push(p);
      if (p.st.complete) return m.done.push(p);
      if (["source", "screen"].includes(p.st.current)) (m[p.st.current] ||= []).push(p);
      else (m[lane][p.st.current] ||= []).push(p);
    });
    return m;
  }, [d]);
  const followUps = (d?.people || []).filter((p) => p.st.onHold && !p.st.ended && p.st.followUp).sort((x, y) => x.st.followUp.localeCompare(y.st.followUp));
  const reqPending = (d?.reqs || []).filter((r) => r.status === "Pending");
  const openOpenings = (d?.openings || []).filter((o) => o.status === "Open");
  const selected = pick ? pick.list : null;

  return (
    <div className="space-y-5">
      <PageHeader icon={Workflow} title="Recruitment Process Flow" subtitle="Every candidate on the ETHX process - click a step to see who is there" actions={<Link to="/hr/recruitment/requisitions"><Button variant="secondary">Requisitions</Button></Link>} />
      <SetupHint />
      <Async state={data}>
        {() => (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat icon={Workflow} label="Candidates in Process" value={d.people.filter((p) => !p.st.ended && !p.st.complete).length} sub={`${d.people.length} in total`} accent="#4f8cff" />
              <Stat icon={Clock3} label="Requirements to Approve" value={reqPending.length} sub="Review & approve requirement and JD" accent="var(--color-amber)" to="/hr/recruitment/requisitions" />
              <Stat icon={PauseCircle} label="Client Feedback Pending" value={followUps.length} sub={`${followUps.filter((p) => p.st.followUp <= today).length} follow-up(s) due`} accent="var(--color-amber)" />
              <Stat icon={CheckCircle2} label="Process Complete" value={at.done.length} sub="Joined and onboarded" accent="var(--color-green)" />
            </div>

            <Panel>
              <div className="mx-auto max-w-5xl">
                <FlowBox label={REQUIREMENT_STEPS[0].label} sub={REQUIREMENT_STEPS[0].sub} count={openOpenings.length} unit="open" onClick={() => setPick({ title: "Open requirements", openings: openOpenings })} />
                <Arrow />
                <FlowBox label={REQUIREMENT_STEPS[1].label} sub={REQUIREMENT_STEPS[1].sub} count={reqPending.length} unit="to approve" link="/hr/recruitment/requisitions" />
                <Arrow />
                <FlowBox label="Source CVs & check for duplicates" sub="Assign recruiter and link CVs to the requirement" count={(at.source || []).length} onClick={() => setPick({ title: "Sourced - to screen", list: at.source || [] })} />
                <Arrow />
                <FlowBox label="Screen & shortlist candidates" sub="Check JD fit and confirm interest" count={(at.screen || []).length} onClick={() => setPick({ title: "Being screened", list: at.screen || [] })} />
                <Split />
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {[["internal", INTERNAL_STEPS], ["external", EXTERNAL_STEPS]].map(([lane, steps]) => (
                    <div key={lane} className="rounded-2xl border p-3" style={{ borderColor: tint(LANE[lane].tone, 30), background: tint(LANE[lane].tone, 4) }}>
                      <div className="mb-3 rounded-xl py-2.5 text-center text-[14px] font-semibold text-white" style={{ background: LANE[lane].tone }}>{LANE[lane].title}</div>
                      {steps.slice(2).map((s, i) => (
                        <div key={s.id}>
                          {i > 0 && <Arrow tone={LANE[lane].tone} />}
                          <FlowBox label={s.label} sub={s.sub} count={(at[lane][s.id] || []).length} tone={LANE[lane].tone} onClick={() => setPick({ title: `${LANE[lane].title} · ${s.label}`, list: at[lane][s.id] || [] })} />
                          {s.id === "client_decision" && (
                            <div className="mt-2 grid grid-cols-3 gap-1.5">
                              {Object.entries(DECISION).map(([k, m]) => (
                                <button key={k} type="button" onClick={() => setPick({ title: `Client decision · ${m.label}`, list: at.decision[k] })} className="rounded-lg border px-1.5 py-1.5 text-center transition-transform hover:-translate-y-0.5" style={{ borderColor: tint(m.tone, 45), background: tint(m.tone, 10) }}>
                                  <span className="block text-[11.5px] font-semibold" style={{ color: m.tone }}>{m.label}</span>
                                  <span className="block text-[10.5px] text-[var(--color-text-muted)]">{m.sub}</span>
                                  <span className="mt-0.5 block text-[13px] font-semibold text-[var(--color-text)]">{at.decision[k].length}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                <Join />
                <FlowBox dark label={FINAL_STEP.label} sub={FINAL_STEP.sub} count={openOpenings.length} unit="open requirement(s)" onClick={() => setPick({ title: "Requirement status", openings: openOpenings })} />
              </div>
            </Panel>

            {pick && (
              <Panel title={pick.title} action={<button type="button" onClick={() => setPick(null)} className="text-[12px] text-[var(--color-text-muted)] hover:text-[var(--color-text)]">Close</button>}>
                {pick.openings ? <RequirementList openings={pick.openings} onChanged={data.reload} />
                  : selected.length === 0 ? <Empty text="Nobody at this step right now." /> : (
                    <ul className="divide-y divide-[var(--color-border)]">
                      {selected.map(({ a, opening, st }) => {
                        const since = a.custom_stage_since ? -daysUntil(a.custom_stage_since) : null;
                        return (
                          <li key={a.name} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                            <span className="min-w-0"><Link to={candidateUrl(a.name)} className="font-medium text-[var(--color-text)] hover:underline">{a.applicant_name}</Link>
                              <span className="block text-[11.5px] text-[var(--color-text-muted)]">{opening?.job_title || "Talent pool"}{opening?.custom_client ? ` · ${opening.custom_client}` : ""} · {st.currentStep?.label || st.ended || "Complete"}{st.followUp ? ` · follow up ${dmy(st.followUp)}` : ""}</span></span>
                            <span className="flex items-center gap-2">{opening && <HiringTypeBadge rec={opening} client={false} />}{since != null && since > 0 && <span className={`text-[11.5px] ${since > 14 ? "text-[var(--color-red-hover)]" : "text-[var(--color-text-faint)]"}`}>{since}d</span>}<Link to={candidateUrl(a.name)} className="text-[var(--color-red-hover)]"><ArrowRight size={14} /></Link></span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
              </Panel>
            )}

            {followUps.length > 0 && (
              <Panel title="Client Follow-Ups" hint="Candidates on hold until the client decides">
                <ul className="divide-y divide-[var(--color-border)]">
                  {followUps.map(({ a, opening, st }) => (
                    <li key={a.name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
                      <Link to={candidateUrl(a.name)} className="hover:underline">{a.applicant_name} <span className="text-[11.5px] text-[var(--color-text-muted)]">· {opening?.job_title}{opening?.custom_client ? ` · ${opening.custom_client}` : ""}</span></Link>
                      <span className={`text-[12px] ${st.followUp <= today ? "font-medium text-[var(--color-red-hover)]" : "text-[var(--color-text-muted)]"}`}>{st.followUp < today ? <AlertTriangle size={12} className="mr-1 inline" /> : null}Follow up {dmy(st.followUp)}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )}
      </Async>
    </div>
  );
}

function FlowBox({ label, sub, count, unit = "candidate(s)", tone, dark, onClick, link }) {
  const body = (
    <>
      <span className={`block text-[13.5px] font-semibold ${dark ? "text-white" : "text-[var(--color-text)]"}`}>{label}</span>
      {sub && <span className={`block text-[11.5px] ${dark ? "text-white/80" : "text-[var(--color-text-muted)]"}`}>{sub}</span>}
      <span className="absolute right-2.5 top-2.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={dark ? { background: "rgba(255,255,255,.15)", color: "#fff" } : { background: tint(tone || "var(--color-text-muted)", 14), color: tone ? "var(--color-text)" : "var(--color-text-muted)" }} title={unit}>{count}</span>
    </>
  );
  const cls = `relative block w-full rounded-xl border px-4 py-2.5 pr-12 text-center transition-all hover:-translate-y-0.5 hover:shadow-md ${dark ? "border-transparent bg-[#1f2937]" : "border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)]"}`;
  return link ? <Link to={link} className={cls}>{body}</Link> : <button type="button" onClick={onClick} className={cls}>{body}</button>;
}
const Arrow = ({ tone }) => <div className="flex justify-center py-0.5" aria-hidden><span className="h-3 w-px" style={{ background: tone || "var(--color-border-strong)" }} /></div>;
function Split() {
  return (
    <div className="relative h-8" aria-hidden>
      <span className="absolute left-1/2 top-0 h-3 w-px bg-[var(--color-border-strong)]" />
      <span className="absolute left-1/4 right-1/2 top-3 h-px" style={{ background: PATH_TONE.internal }} />
      <span className="absolute left-1/2 right-1/4 top-3 h-px" style={{ background: PATH_TONE.external }} />
      <span className="absolute left-1/4 top-3 h-5 w-px" style={{ background: PATH_TONE.internal }} />
      <span className="absolute right-1/4 top-3 h-5 w-px" style={{ background: PATH_TONE.external }} />
    </div>
  );
}
function Join() {
  return (
    <div className="relative h-8" aria-hidden>
      <span className="absolute left-1/4 top-0 h-4 w-px" style={{ background: PATH_TONE.internal }} />
      <span className="absolute right-1/4 top-0 h-4 w-px" style={{ background: PATH_TONE.external }} />
      <span className="absolute left-1/4 right-1/2 top-4 h-px" style={{ background: PATH_TONE.internal }} />
      <span className="absolute left-1/2 right-1/4 top-4 h-px" style={{ background: PATH_TONE.external }} />
      <span className="absolute left-1/2 top-4 h-4 w-px bg-[var(--color-border-strong)]" />
    </div>
  );
}

/** Update requirement status: filled vs vacancies per open requirement, with "close" once all are filled. */
export function RequirementList({ openings, onChanged }) {
  const stats = useAsync(async () => Object.fromEntries(await Promise.all(openings.map(async (o) => [o.name, await requirementStatus(o)]))), [openings.map((o) => o.name).join("|")]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  async function close(o) {
    setBusy(o.name);
    setErr("");
    try { await closeRequirement(o); onChanged?.(); } catch (x) { setErr(errMsg(x, "Couldn't close the requirement.")); }
    setBusy("");
  }
  if (!openings.length) return <Empty text="No open requirements." />;
  return (
    <div className="space-y-2">
      {err && <Notice>{err}</Notice>}
      {openings.map((o) => {
        const s = stats.data?.[o.name];
        return (
          <div key={o.name} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2.5">
            <span className="min-w-0 text-[13px]"><Link to={`/hr/recruitment/openings/${enc(o.name)}`} className="font-medium text-[var(--color-text)] hover:underline">{o.job_title}</Link> <HiringTypeBadge rec={o} />
              <span className="block text-[11.5px] text-[var(--color-text-muted)]">{s ? `${s.joined} of ${s.vacancies || "?"} filled · ${s.accepted} accepted, not joined yet · ${s.candidates} candidate(s)` : "Checking…"}</span></span>
            {s && (s.filled ? <Button className="!px-3 !py-1.5 !text-[12px]" disabled={busy === o.name} onClick={() => close(o)}>{busy === o.name ? "Closing…" : "All Filled · Close Requirement"}</Button>
              : <span className="text-[12px] text-[var(--color-text-muted)]">Keep open · {s.open} position(s) left</span>)}
          </div>
        );
      })}
    </div>
  );
}

export { hiringTypeLabel, isExternal, pathOf };
