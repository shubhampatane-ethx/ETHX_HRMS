// Job requisitions: the internal request to hire. A department or hiring manager asks for a new or replacement hire
// (position, department, budget, reporting manager, experience and reason); an HR Manager approves, holds or rejects
// it (never their own); an approved requisition becomes a job opening that recruiters fill. Project Managers use the
// same screen in "mine" mode.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ClipboardList, ExternalLink, Pencil, PauseCircle, Plus, Sparkles, Undo2, X, XCircle } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../../components/ui/primitives";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel } from "../../../components/employee/EmployeeShell";
import { dmy, errMsg, getMyEmployee, isoDate, listTry, money, useAsync } from "../../../lib/employeePortal";
import { canApprove, listOpenings, listRequisitions } from "../../../lib/recruitment";
import { useAuth } from "../../../context/AuthContext";
import { HiringTypeBadge, SetupHint } from "./shared";
import { HIRING_TYPES } from "../../../lib/recruitmentFlow";
import { confirmDialog, notify } from "../../../components/ui/dialogs";
import { generateJdWithAi, templateJd } from "../../../lib/comms";
import { OpeningModal } from "./Openings";

// How each requisition status reads.
const STATE = { Pending: "Awaiting Approval", "Open & Approved": "Approved", "On Hold": "On Hold", Rejected: "Rejected", Filled: "Filled", Cancelled: "Withdrawn" };
const stateOf = (r) => STATE[r.status] || r.status;
const CLOSED = ["Rejected", "Filled", "Cancelled"];
const FILTERS = [
  ["pending", "Awaiting Approval", (r) => r.status === "Pending"],
  ["approved", "Approved", (r) => r.status === "Open & Approved"],
  ["hold", "On Hold", (r) => r.status === "On Hold"],
  ["closed", "Closed", (r) => CLOSED.includes(r.status)],
  ["all", "All", () => true],
];
const TONE = { "Awaiting Approval": "var(--color-amber)", Approved: "var(--color-green)", "On Hold": "#64748b", Rejected: "var(--color-red-hover)", Filled: "#2563eb", Withdrawn: "var(--color-text-muted)" };
const StatePill = ({ r }) => { const s = stateOf(r); const c = TONE[s] || "var(--color-text-muted)"; return <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${c} 14%, transparent)`, color: c }}>{s}</span>; };
const actBtn = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)]";
const actPrimary = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-red)] bg-[var(--color-red)] px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-[var(--color-red-hover)]";
const actQuiet = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-muted)] transition-colors hover:border-[color-mix(in_srgb,var(--color-red-hover)_40%,transparent)] hover:text-[var(--color-red-hover)]";

export default function Requisitions({ mine = false }) {
  const { user } = useAuth();
  const me = useAsync(() => getMyEmployee(user.email).catch(() => null), [user.email]);
  const reqs = useAsync(() => (mine ? (me.data ? listRequisitions([["requested_by", "=", me.data.name]]) : Promise.resolve([])) : listRequisitions()), [mine, me.data?.name]);
  const openings = useAsync(() => listOpenings([["job_requisition", "is", "set"]]).catch(() => []), []);
  const people = useAsync(() => listTry("Employee", { fields: ["name", "employee_name"] }, ["name", "employee_name"]).catch(() => []), []);
  const [filter, setFilter] = useState("pending");
  const [modal, setModal] = useState(null);
  const approver = canApprove(user) && !mine;

  const byReq = useMemo(() => {
    const m = {};
    (openings.data || []).forEach((o) => { (m[o.job_requisition] ||= []).push(o); });
    return m;
  }, [openings.data]);
  const nameOf = useMemo(() => Object.fromEntries((people.data || []).map((e) => [e.name, e.employee_name])), [people.data]);

  const test = FILTERS.find(([id]) => id === filter)[2];
  const rows = (reqs.data || []).filter(test);
  const reload = () => { reqs.reload(); openings.reload(); };
  const done = (msg) => { setModal(null); reload(); if (msg) notify({ tone: "success", title: msg }); };
  const own = (r) => Boolean(me.data && r.requested_by === me.data.name);

  return (
    <div className="space-y-5">
      <PageHeader icon={ClipboardList} title={mine ? "My Hiring Requests" : "Job Requisitions"}
        subtitle={mine ? "Ask for a new or replacement hire - an HR Manager approves it, then HR opens the position" : "Internal requests to hire: a manager raises one, an HR Manager approves it, and an approved requisition becomes a job opening"}
        actions={<Button onClick={() => setModal({ kind: "new" })} disabled={mine && !me.data}><Plus size={14} /> New Requisition</Button>} />
      {!mine && <SetupHint />}
      {mine && me.data === null && !me.loading && <Notice>Your login isn't linked to an employee profile. Ask HR to link your sign-in email to your employee record.</Notice>}
      {!mine && !approver && <Notice tone="info">You can raise and edit requisitions. Approving, holding or rejecting one needs an HR Manager.</Notice>}
      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">{FILTERS.map(([v, l, t]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}<span className="ml-1.5 text-[var(--color-text-faint)]">{(reqs.data || []).filter(t).length}</span></button>)}</div>
        <Async state={reqs}>
          {() => <Grid rows={rows} empty="No requisitions here." columns={[
            { key: "designation", label: "Position", render: (r) => <span><b className="font-medium">{r.designation}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{r.name}{r.department ? ` · ${r.department}` : ""}</span><span className="mt-1 block"><HiringTypeBadge rec={r} /></span></span> },
            { key: "no_of_positions", label: "Positions" },
            { key: "requested_by_name", label: "Requested By", render: (r) => <span>{r.requested_by_name || r.requested_by}{r.custom_reporting_manager && <span className="block text-[11px] text-[var(--color-text-faint)]">Reports to {nameOf[r.custom_reporting_manager] || r.custom_reporting_manager}</span>}</span> },
            { key: "custom_experience", label: "Experience", render: (r) => r.custom_experience || "—" },
            { key: "expected_compensation", label: "Budget / Position", render: (r) => money(r.expected_compensation) },
            { key: "expected_by", label: "Needed By", render: (r) => dmy(r.expected_by) || "—" },
            { key: "status", label: "Status", render: (r) => <span><StatePill r={r} />{r.custom_approved_by && r.status !== "Pending" && <span className="block text-[10.5px] text-[var(--color-text-faint)]">by {r.custom_approved_by}</span>}{r.custom_decision_note && r.status !== "Open & Approved" && <span className="mt-0.5 block max-w-[220px] text-[11px] text-[var(--color-text-faint)]" title={r.custom_decision_note}>{r.custom_decision_note}</span>}</span> },
            { key: "opening", label: "Job Opening", render: (r) => (byReq[r.name] || []).length
              ? byReq[r.name].map((o) => <Link key={o.name} to={`/hr/recruitment/openings/${encodeURIComponent(o.name)}`} className="block text-[12px] text-[var(--color-red-hover)] hover:underline">{o.job_title} <ExternalLink size={10} className="inline" /></Link>)
              : <span className="text-[11px] text-[var(--color-text-faint)]">{r.status === "Open & Approved" ? "Not opened yet" : "—"}</span> },
            { key: "_a", label: "", render: (r) => (
              <div className="flex justify-end gap-1.5 whitespace-nowrap">
                {approver && ["Pending", "On Hold"].includes(r.status) && !own(r) && <>
                  <button type="button" onClick={() => setModal({ kind: "decide", req: r, to: "Open & Approved" })} className={actBtn}><Check size={13} className="text-[var(--color-green)]" /> Approve</button>
                  <button type="button" onClick={() => setModal({ kind: "decide", req: r, to: "Rejected" })} className={actQuiet}><X size={13} /> Reject</button>
                </>}
                {approver && ["Pending", "Open & Approved"].includes(r.status) && !own(r) && !(byReq[r.name] || []).length && <button type="button" onClick={() => setModal({ kind: "decide", req: r, to: "On Hold" })} className={actBtn}><PauseCircle size={13} /> Hold</button>}
                {approver && own(r) && r.status === "Pending" && <span className="self-center text-[11px] text-[var(--color-text-faint)]">Another HR Manager approves</span>}
                {!mine && r.status === "Open & Approved" && !(byReq[r.name] || []).length && <button type="button" onClick={() => setModal({ kind: "opening", req: r })} className={actPrimary}><Plus size={13} /> Create Opening</button>}
                {["Pending", "On Hold"].includes(r.status) && <button type="button" onClick={() => setModal({ kind: "edit", req: r })} className={actBtn}><Pencil size={13} /> Edit</button>}
                {r.status === "Pending" && (mine || own(r) || !approver) && <button type="button" onClick={() => setModal({ kind: "decide", req: r, to: "Cancelled" })} className={actQuiet}><Undo2 size={13} /> Withdraw</button>}
                {!mine && r.status === "Open & Approved" && <button type="button" onClick={() => setModal({ kind: "close", req: r })} className={actQuiet}><XCircle size={13} /> Close</button>}
              </div>
            ) },
          ]} />}
        </Async>
      </Panel>
      {modal?.kind === "new" && <RequisitionModal me={me.data} mine={mine} onClose={() => setModal(null)} onSaved={() => done("Requisition submitted for approval.")} />}
      {modal?.kind === "edit" && <RequisitionModal req={modal.req} me={me.data} mine={mine} onClose={() => setModal(null)} onSaved={() => done("Requisition saved.")} />}
      {modal?.kind === "decide" && <DecideModal req={modal.req} to={modal.to} nameOf={nameOf} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.kind === "close" && <DecideModal req={modal.req} to="close" nameOf={nameOf} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.kind === "opening" && <OpeningModal requisition={modal.req} onClose={() => setModal(null)} onSaved={() => done(`Job opening created from ${modal.req.name}.`)} />}
    </div>
  );
}

function RequisitionModal({ req, me, mine, onClose, onSaved }) {
  const [f, setF] = useState({
    designation: req?.designation || "", department: req?.department || me?.department || "", no_of_positions: req?.no_of_positions || 1, expected_compensation: req?.expected_compensation || "",
    company: req?.company || me?.company || "", requested_by: req?.requested_by || me?.name || "", expected_by: req?.expected_by || "", reason_for_requesting: req?.reason_for_requesting || "",
    custom_reporting_manager: req?.custom_reporting_manager || (req ? "" : me?.name || ""), custom_experience: req?.custom_experience || "", custom_key_skills: req?.custom_key_skills || "",
    description: "", custom_project: req?.custom_project || "", kind: "New position", custom_replaces: req?.custom_replaces || "",
    custom_hiring_type: req?.custom_hiring_type || "Internal - ETHX", custom_client: req?.custom_client || "",
    custom_billing_rate: req?.custom_billing_rate || "", custom_billing_unit: req?.custom_billing_unit || "Per Day",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [writing, setWriting] = useState(false);
  const [jdMsg, setJdMsg] = useState(null);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));

  // A job description from the position, department, key skills, experience and reason - written by Claude when the
  // Administrator has switched AI on (Admin › Communication), otherwise a structured draft. The requester edits it.
  async function writeDescription() {
    setJdMsg(null);
    if (!f.designation) return setJdMsg({ ok: false, text: "Choose the position (designation) first - the description is written for it." });
    if (f.description.trim() && !(await confirmDialog({ title: "Replace the Description?", message: "The current description will be replaced with a new draft.", confirmLabel: "Replace" }))) return;
    const notes = [!req && f.kind !== "New position" ? f.kind : "", f.reason_for_requesting, f.no_of_positions > 1 ? `${f.no_of_positions} positions` : ""].filter(Boolean).join(". ");
    const details = { title: f.designation, designation: f.designation, company: f.company, department: f.department, experience: f.custom_experience, keywords: f.custom_key_skills, notes };
    setWriting(true);
    try {
      const r = await generateJdWithAi(details);
      setF((v) => ({ ...v, description: r.text }));
      setJdMsg({ ok: true, text: "Written by AI - review and edit it before submitting." });
    } catch (x) {
      // AI switched off, no key, or not installed yet: fall back to the structured draft.
      const why = String(x?.response?.data?._server_messages || x?.response?.data?.exception || x?.message || "");
      if (/switched on|API key|not found|not whitelisted|Failed to get method|404/i.test(why) || x?.response?.status === 404) {
        setF((v) => ({ ...v, description: templateJd(details) }));
        setJdMsg({ ok: true, text: "Draft written from your keywords - edit it before submitting. (AI writing can be switched on by the Administrator in Admin › Communication.)" });
      } else {
        setJdMsg({ ok: false, text: errMsg(x, "The AI couldn't write the description.") });
      }
    }
    setWriting(false);
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const reason = req ? f.reason_for_requesting : `${f.kind}${f.reason_for_requesting ? ` - ${f.reason_for_requesting}` : ""}`;
      const doc = {
        designation: f.designation, department: f.department || null, no_of_positions: Number(f.no_of_positions) || 1, expected_compensation: Number(f.expected_compensation) || 0, company: f.company,
        requested_by: f.requested_by, expected_by: f.expected_by || null, reason_for_requesting: reason, custom_project: f.custom_project || null,
        custom_reporting_manager: f.custom_reporting_manager || null, custom_experience: f.custom_experience.trim() || null, custom_key_skills: f.custom_key_skills.trim() || null,
        custom_hiring_type: f.custom_hiring_type, custom_client: f.custom_hiring_type.startsWith("External") ? f.custom_client.trim() || null : null,
        custom_billing_rate: f.custom_hiring_type.startsWith("External") && f.custom_billing_rate !== "" ? Number(f.custom_billing_rate) || 0 : null,
        custom_billing_unit: f.custom_hiring_type.startsWith("External") ? f.custom_billing_unit : null,
      };
      if (!req) {
        // The reason for hiring is stored as its own field (a replacement names the employee who is leaving).
        if (f.kind === "Replacement" && !f.custom_replaces) throw new Error("Choose the employee who is leaving.");
        Object.assign(doc, { status: "Pending", posting_date: isoDate(), description: f.description || reason || f.designation, custom_requisition_type: f.kind, custom_replaces: f.kind === "Replacement" ? f.custom_replaces : null });
      }
      else if (f.description) doc.description = f.description;
      if (req) await frappe.updateDoc("Job Requisition", req.name, doc);
      else await frappe.createDoc("Job Requisition", doc);
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the requisition."));
      setBusy(false);
    }
  }

  return (
    <Modal title={req ? `Edit ${req.name}` : "New Job Requisition"} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        {!req && <p className="text-[12px] text-[var(--color-text-muted)]">A request to hire. It goes to an HR Manager for approval; once approved, HR opens it as a job opening.</p>}
        <div>
          <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">Hiring Type</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {HIRING_TYPES.map((h) => {
              const on = f.custom_hiring_type === h;
              const ext = h.startsWith("External");
              return (
                <button key={h} type="button" onClick={() => setF({ ...f, custom_hiring_type: h, kind: ext ? "Client requirement" : f.kind === "Client requirement" ? "New position" : f.kind })}
                  className={`rounded-lg border p-3 text-left transition-colors ${on ? "border-[var(--color-red)] bg-[var(--color-red-wash)]" : "border-[var(--color-border)] hover:border-[var(--color-border-strong)]"}`}>
                  <span className="block text-[13px] font-semibold text-[var(--color-text)]">{ext ? "External Hiring · Client" : "Internal Hiring · ETHX"}</span>
                  <span className="block text-[11.5px] text-[var(--color-text-muted)]">{ext ? "For a client: ETHX interview, then client submission, client rounds and SOW / NDA" : "For ETHX itself: ETHX interview, HR round, approval, offer and onboarding"}</span>
                </button>
              );
            })}
          </div>
        </div>
        {f.custom_hiring_type.startsWith("External") && <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto]">
          <Field label="Client"><input required className={inputCls} value={f.custom_client} onChange={set("custom_client")} placeholder="e.g. AIR Control Concepts" /></Field>
          <Field label="Client Billing Rate (₹)"><input type="number" min="0" required className={inputCls} value={f.custom_billing_rate} onChange={set("custom_billing_rate")} placeholder="e.g. 12000" /></Field>
          <Field label="Billed Per"><select className={inputCls} value={f.custom_billing_unit} onChange={set("custom_billing_unit")}><option>Per Day</option><option>Per Hour</option></select></Field>
        </div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LinkField label="Position (Designation)" linkDoctype="Designation" value={f.designation} onChange={(v) => setF({ ...f, designation: v })} required frappe={frappe} />
          <LinkField label="Department" linkDoctype="Department" value={f.department} onChange={(v) => setF({ ...f, department: v })} required frappe={frappe} />
          <LinkField label="Company" linkDoctype="Company" value={f.company} onChange={(v) => setF({ ...f, company: v })} required frappe={frappe} />
          {mine ? <Field label="Requested By"><p className="py-2 text-[13px] text-[var(--color-text)]">{me?.employee_name}</p></Field> : <LinkField label="Requested By (Employee)" linkDoctype="Employee" value={f.requested_by} onChange={(v) => setF({ ...f, requested_by: v })} required frappe={frappe} />}
          <LinkField label="Reporting Manager" linkDoctype="Employee" value={f.custom_reporting_manager} onChange={(v) => setF({ ...f, custom_reporting_manager: v })} required frappe={frappe} />
          {!req ? <Field label="Reason for Hiring"><select className={inputCls} value={f.kind} onChange={set("kind")}>{["New position", "Replacement", "New project", "Client requirement"].map((k) => <option key={k}>{k}</option>)}</select></Field> : <span />}
          {!req && f.kind === "Replacement" ? <LinkField label="Employee Leaving" linkDoctype="Employee" value={f.custom_replaces} onChange={(v) => setF({ ...f, custom_replaces: v })} required frappe={frappe} /> : null}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field label="Positions"><input type="number" min="1" required className={inputCls} value={f.no_of_positions} onChange={set("no_of_positions")} /></Field>
          <Field label="Budget (₹/Yr)"><input type="number" min="0" required className={inputCls} value={f.expected_compensation} onChange={set("expected_compensation")} /></Field>
          <Field label="Experience Required"><input required className={inputCls} value={f.custom_experience} onChange={set("custom_experience")} placeholder="e.g. 4-6 years" /></Field>
          <DateField label="Needed By (Joining)" value={f.expected_by} onChange={(v) => setF({ ...f, expected_by: v })} />
        </div>
        <Field label={req ? "Reason for Hiring" : "Details of the Reason"}><input required className={inputCls} value={f.reason_for_requesting} onChange={set("reason_for_requesting")} placeholder={f.kind === "Replacement" ? "e.g. Replacing Priya (resigned, last day 31 December)" : "e.g. Oracle Fusion rollout for client X needs a second SCM consultant"} /></Field>
        <LinkField label="Project (Optional)" linkDoctype="Project" titleField="project_name" value={f.custom_project} onChange={(v) => setF({ ...f, custom_project: v })} frappe={frappe} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Key Skills"><input className={inputCls} value={f.custom_key_skills} onChange={set("custom_key_skills")} placeholder="e.g. Oracle SCM, Fusion, SQL, client handling" /></Field>
          <Button type="button" variant="secondary" disabled={writing} onClick={writeDescription}><Sparkles size={14} /> {writing ? "Writing…" : "Generate Description"}</Button>
        </div>
        {jdMsg && <Notice tone={jdMsg.ok ? "info" : "error"}>{jdMsg.text}</Notice>}
        <Field label="Job Description" hint={req ? "Leave empty to keep the current description." : undefined}><textarea rows={req ? 4 : 8} required={!req} className={inputCls} value={f.description} onChange={set("description")} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : req ? "Save" : "Submit for Approval"}</Button></div>
      </form>
    </Modal>
  );
}

const DECISIONS = {
  "Open & Approved": { label: "Approve Requisition", note: "Note (Optional)", ok: "Requisition approved - it can now be opened as a job opening." },
  "On Hold": { label: "Put on Hold", note: "Reason", hint: "e.g. Budget review this quarter", ok: "Requisition put on hold." },
  Rejected: { label: "Reject Requisition", note: "Reason", hint: "e.g. Work can be covered by the current team", ok: "Requisition rejected." },
  Cancelled: { label: "Withdraw Requisition", note: "Reason", hint: "e.g. No longer needed", ok: "Requisition withdrawn." },
};

function DecideModal({ req, to, nameOf, onClose, onSaved }) {
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState("Filled");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const closing = to === "close";
  const d = closing ? { label: "Close Requisition", note: "Reason", hint: "e.g. Two engineers joined on 1 December" } : DECISIONS[to];
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await frappe.updateDoc("Job Requisition", req.name, { status: closing ? outcome : to, custom_decision_note: note || null, ...(closing && outcome === "Filled" ? { completed_on: isoDate() } : {}) });
      onSaved(closing ? `Requisition closed (${outcome === "Filled" ? "position filled" : "no longer needed"}).` : d.ok);
    } catch (x) {
      setErr(errMsg(x, "Couldn't update the requisition."));
      setBusy(false);
    }
  }
  const facts = [
    ["Position", `${req.designation} × ${req.no_of_positions}`], ["Department", req.department], ["Budget per Position", money(req.expected_compensation)],
    ["Reporting Manager", req.custom_reporting_manager ? nameOf[req.custom_reporting_manager] || req.custom_reporting_manager : ""], ["Experience Required", req.custom_experience],
    ["Needed By", dmy(req.expected_by)], ["Requested By", req.requested_by_name || req.requested_by], ["Reason", req.reason_for_requesting], ["Key Skills", req.custom_key_skills],
  ].filter(([, v]) => v);
  return (
    <Modal title={`${d.label} · ${req.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-[var(--color-border)] p-3 text-[12.5px]">
          {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-[var(--color-text-muted)]">{k}</dt><dd className="text-[var(--color-text)]">{v}</dd></div>)}
        </dl>
        {closing && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[["Filled", "Position Filled", "The hire(s) joined or were confirmed"], ["Cancelled", "No Longer Needed", "The need went away or was withdrawn"]].map(([v, l, h]) => (
              <button key={v} type="button" onClick={() => setOutcome(v)} className={`rounded-lg border p-3 text-left transition-colors ${outcome === v ? "border-[var(--color-red)] bg-[var(--color-red-wash)]" : "border-[var(--color-border)] hover:border-[var(--color-border-strong)]"}`}>
                <span className="block text-[13px] font-semibold text-[var(--color-text)]">{l}</span><span className="block text-[11.5px] text-[var(--color-text-muted)]">{h}</span>
              </button>
            ))}
          </div>
        )}
        <Field label={d.note}><textarea rows={2} required={to !== "Open & Approved"} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder={d.hint || ""} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : d.label}</Button></div>
      </form>
    </Modal>
  );
}
