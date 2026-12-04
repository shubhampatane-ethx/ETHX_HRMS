// The ETHX recruitment process, built into the screens: the step tracker on each candidate and the requirement list on
// each opening. (There is no separate flowchart page; the flow is how the Recruitment screens are ordered and linked.)
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, CheckCircle2, ClipboardCheck, FileSignature, GitBranch, Handshake, PauseCircle, RotateCcw, ThumbsDown, ThumbsUp, UserCheck } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../../components/ui/primitives";
import { Empty, Field, inputCls, Modal, Notice, Panel } from "../../../components/employee/EmployeeShell";
import { dmy, dmyHm, errMsg, isoDate, useAsync } from "../../../lib/employeePortal";
import { canApprove, emailDocument, offerStage, regretEmail } from "../../../lib/recruitment";
import { AGREEMENTS, closeRequirement, completeStep, DOC_CHECKLISTS, FINAL_STEP, flowInstalled, flowState, hiringTypeLabel, isExternal, PATH_TONE, pathOf, recordClientDecision, reopenStep, requirementStatus } from "../../../lib/recruitmentFlow";
import { useAuth } from "../../../context/AuthContext";
import { enc, HiringTypeBadge } from "./shared";

const tint = (c, p) => `color-mix(in srgb, ${c} ${p}%, transparent)`;
const LANE = { internal: { tone: PATH_TONE.internal, text: "var(--color-red-hover)", title: "Internal Hiring · ETHX" }, external: { tone: PATH_TONE.external, text: "#4f8cff", title: "External Hiring · Client" } };
const DECISION = {
  Hold: { tone: "var(--color-amber)", icon: PauseCircle, label: "Hold / Feedback Pending", sub: "Set follow-up date" },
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
    <Panel title="Recruitment Process" hint={`${lane.title}${opening?.custom_client ? ` · ${opening.custom_client}` : ""} · step ${Math.min(doneCount + 1, st.steps.length)} of ${st.steps.length}`}>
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
          {onUndo && <button type="button" disabled={busy} onClick={onUndo} title="Reopen This Step" className="shrink-0 rounded p-1 text-[var(--color-text-faint)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"><RotateCcw size={12} /></button>}
        </div>
        {action && <div className="mt-2.5">{action}</div>}
      </div>
    </li>
  );
}

function CurrentAction({ s, st, applicant, interviews, employee, approver, onComplete, onSchedule, onOffer, onOpenOffer, onHire, onReject }) {
  const pending = (interviews || []).filter((i) => i.docstatus === 0);
  const btn = (label, onClick, opts = {}) => <Button type="button" variant={opts.variant || "primary"} className="!px-3 !py-1.5 !text-[12px]" onClick={onClick} disabled={opts.disabled}>{opts.icon}{label}</Button>;
  const manual = <button type="button" onClick={onComplete} className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2 text-[11px] font-medium text-[var(--color-text)] transition-colors hover:border-[var(--color-red-deep)]">Mark Done Manually</button>;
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
          await completeStep(applicant, step.id, { note, approved_by: by, by }, { label: "Final Selection Approved" });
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
