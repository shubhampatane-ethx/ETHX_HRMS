// Job requisitions: a manager asks for a hire and it is open straight away (no approval step); HR can edit it, put it
// on hold or close it (filled or no longer needed), and turns it into a job opening. Project Managers use the same
// screen in "mine" mode.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, ExternalLink, Pencil, PauseCircle, PlayCircle, Plus, Sparkles, XCircle } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../../components/ui/primitives";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel } from "../../../components/employee/EmployeeShell";
import { dmy, errMsg, getMyEmployee, isoDate, money, useAsync } from "../../../lib/employeePortal";
import { listOpenings, listRequisitions, openingFromRequisition } from "../../../lib/recruitment";
import { useAuth } from "../../../context/AuthContext";
import { HiringTypeBadge, SetupHint } from "./shared";
import { HIRING_TYPES, isExternal } from "../../../lib/recruitmentFlow";
import { confirmDialog } from "../../../components/ui/dialogs";
import { generateJdWithAi, templateJd } from "../../../lib/comms";

// What a requisition's status means now that there's no approval step. Older "Pending" ones count as open.
const STATE = { Pending: "Open", "Open & Approved": "Open", "On Hold": "On Hold", Filled: "Filled", Cancelled: "Closed", Rejected: "Closed" };
const stateOf = (r) => STATE[r.status] || r.status;
const isOpen = (r) => stateOf(r) === "Open";
const isClosed = (r) => ["Filled", "Closed"].includes(stateOf(r));
const FILTERS = [["open", "Open", isOpen], ["hold", "On Hold", (r) => stateOf(r) === "On Hold"], ["closed", "Closed", isClosed], ["all", "All", () => true]];
const TONE = { Open: "var(--color-green)", "On Hold": "var(--color-amber)", Filled: "#2563eb", Closed: "var(--color-text-muted)" };
const StatePill = ({ r }) => { const s = stateOf(r); return <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${TONE[s] || "var(--color-text-muted)"} 14%, transparent)`, color: TONE[s] || "var(--color-text-muted)" }}>{s}</span>; };
const actBtn = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)]";
const actQuiet = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-muted)] transition-colors hover:border-[color-mix(in_srgb,var(--color-red-hover)_40%,transparent)] hover:text-[var(--color-red-hover)]";

export default function Requisitions({ mine = false }) {
  const { user } = useAuth();
  const me = useAsync(() => getMyEmployee(user.email).catch(() => null), [user.email]);
  const reqs = useAsync(() => (mine ? (me.data ? listRequisitions([["requested_by", "=", me.data.name]]) : Promise.resolve([])) : listRequisitions()), [mine, me.data?.name]);
  const openings = useAsync(() => listOpenings([["job_requisition", "is", "set"]]).catch(() => []), []);
  const [filter, setFilter] = useState("open");
  const [modal, setModal] = useState(null);

  const byReq = useMemo(() => {
    const m = {};
    (openings.data || []).forEach((o) => { (m[o.job_requisition] ||= []).push(o); });
    return m;
  }, [openings.data]);

  const test = FILTERS.find(([id]) => id === filter)[2];
  const rows = (reqs.data || []).filter(test);
  const reload = () => { reqs.reload(); openings.reload(); };

  return (
    <div className="space-y-5">
      <PageHeader icon={ClipboardList} title={mine ? "My Hiring Requests" : "Job Requisitions"} subtitle={mine ? "Ask HR for a hire for your project - HR opens the position" : "Hiring requests from managers: open the position, or put a request on hold or close it"} actions={<Button onClick={() => setModal({ kind: "new" })} disabled={mine && !me.data}><Plus size={14} /> New Requisition</Button>} />
      {!mine && <SetupHint />}
      {mine && me.data === null && !me.loading && <Notice>Your login isn't linked to an employee profile. Ask HR to link your sign-in email to your employee record.</Notice>}
      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">{FILTERS.map(([v, l, t]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}<span className="ml-1.5 text-[var(--color-text-faint)]">{(reqs.data || []).filter(t).length}</span></button>)}</div>
        <Async state={reqs}>
          {() => <Grid rows={rows} empty="No requisitions here." columns={[
            { key: "designation", label: "Role", render: (r) => <span><b className="font-medium">{r.designation}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{r.name}{r.department ? ` · ${r.department}` : ""}</span><span className="mt-1 block"><HiringTypeBadge rec={r} /></span></span> },
            { key: "no_of_positions", label: "Positions" },
            { key: "requested_by_name", label: "Requested By", render: (r) => <span>{r.requested_by_name || r.requested_by}{r.custom_project && <span className="block text-[11px] text-[var(--color-text-faint)]">Project: {r.custom_project}</span>}</span> },
            { key: "expected_compensation", label: "Budget / Position", render: (r) => money(r.expected_compensation) },
            { key: "expected_by", label: "Needed By", render: (r) => dmy(r.expected_by) || "—" },
            { key: "status", label: "Status", render: (r) => <span><StatePill r={r} />{r.custom_decision_note && !isOpen(r) && <span className="mt-0.5 block max-w-[220px] text-[11px] text-[var(--color-text-faint)]" title={r.custom_decision_note}>{r.custom_decision_note}</span>}</span> },
            { key: "opening", label: "Opening", render: (r) => (byReq[r.name] || []).map((o) => <Link key={o.name} to={`/hr/recruitment/openings/${encodeURIComponent(o.name)}`} className="block text-[12px] text-[var(--color-red-hover)] hover:underline">{o.job_title} <ExternalLink size={10} className="inline" /></Link>) },
            { key: "_a", label: "", render: (r) => (
              <div className="flex justify-end gap-1.5 whitespace-nowrap">
                {!mine && isOpen(r) && !(byReq[r.name] || []).length && <button type="button" onClick={() => setModal({ kind: "opening", req: r })} className={actBtn}><Plus size={13} /> Create Opening</button>}
                {!isClosed(r) && <button type="button" onClick={() => setModal({ kind: "edit", req: r })} className={actBtn}><Pencil size={13} /> Edit</button>}
                {isOpen(r) && <button type="button" onClick={() => setModal({ kind: "decide", req: r, to: "On Hold" })} className={actBtn}><PauseCircle size={13} /> Hold</button>}
                {stateOf(r) === "On Hold" && <button type="button" onClick={() => setModal({ kind: "decide", req: r, to: "Open & Approved" })} className={actBtn}><PlayCircle size={13} /> Resume</button>}
                {!isClosed(r) && <button type="button" onClick={() => setModal({ kind: "close", req: r })} className={actQuiet}><XCircle size={13} /> Close</button>}
              </div>
            ) },
          ]} />}
        </Async>
      </Panel>
      {modal?.kind === "new" && <RequisitionModal me={me.data} mine={mine} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.kind === "edit" && <RequisitionModal req={modal.req} me={me.data} mine={mine} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.kind === "decide" && <DecideModal req={modal.req} to={modal.to} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.kind === "close" && <DecideModal req={modal.req} to="close" onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.kind === "opening" && <CreateOpeningModal req={modal.req} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    </div>
  );
}

function RequisitionModal({ req, me, mine, onClose, onSaved }) {
  const [f, setF] = useState({
    designation: req?.designation || "", department: req?.department || me?.department || "", no_of_positions: req?.no_of_positions || 1, expected_compensation: req?.expected_compensation || "",
    company: req?.company || me?.company || "", requested_by: req?.requested_by || me?.name || "", expected_by: req?.expected_by || "", reason_for_requesting: req?.reason_for_requesting || "",
    description: "", custom_project: req?.custom_project || "", kind: "New position",
    custom_hiring_type: req?.custom_hiring_type || "Internal - ETHX", custom_client: req?.custom_client || "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [skills, setSkills] = useState("");
  const [experience, setExperience] = useState("");
  const [writing, setWriting] = useState(false);
  const [jdMsg, setJdMsg] = useState(null);

  // A job description from the role, department, key skills, experience and reason - written by Claude when the
  // Administrator has switched AI on (Admin › Communication), otherwise a structured draft. The requester edits it.
  async function writeDescription() {
    setJdMsg(null);
    if (!f.designation) return setJdMsg({ ok: false, text: "Choose the role (designation) first - the description is written for it." });
    if (f.description.trim() && !(await confirmDialog({ title: "Replace the Description?", message: "The current description will be replaced with a new draft.", confirmLabel: "Replace" }))) return;
    const notes = [!req && f.kind !== "New position" ? f.kind : "", f.reason_for_requesting, f.no_of_positions > 1 ? `${f.no_of_positions} positions` : ""].filter(Boolean).join(". ");
    const details = { title: f.designation, designation: f.designation, company: f.company, department: f.department, experience, keywords: skills, notes };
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
      const doc = { designation: f.designation, department: f.department || null, no_of_positions: Number(f.no_of_positions) || 1, expected_compensation: Number(f.expected_compensation) || 0, company: f.company, requested_by: f.requested_by, expected_by: f.expected_by || null, reason_for_requesting: reason, custom_project: f.custom_project || null, custom_hiring_type: f.custom_hiring_type, custom_client: f.custom_hiring_type.startsWith("External") ? f.custom_client.trim() || null : null };
      if (!req) Object.assign(doc, { status: "Open & Approved", posting_date: isoDate(), description: f.description || reason || f.designation });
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
    <Modal title={req ? `Edit ${req.name}` : "New job requisition"} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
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
        {f.custom_hiring_type.startsWith("External") && <Field label="Client"><input required className={inputCls} value={f.custom_client} onChange={(e) => setF({ ...f, custom_client: e.target.value })} placeholder="e.g. AIR Control Concepts" /></Field>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LinkField label="Role (Designation)" linkDoctype="Designation" value={f.designation} onChange={(v) => setF({ ...f, designation: v })} required frappe={frappe} />
          <LinkField label="Department" linkDoctype="Department" value={f.department} onChange={(v) => setF({ ...f, department: v })} frappe={frappe} />
          <LinkField label="Company" linkDoctype="Company" value={f.company} onChange={(v) => setF({ ...f, company: v })} required frappe={frappe} />
          {mine ? <Field label="Requested By"><p className="py-2 text-[13px] text-[var(--color-text)]">{me?.employee_name}</p></Field> : <LinkField label="Requested by (Employee)" linkDoctype="Employee" value={f.requested_by} onChange={(v) => setF({ ...f, requested_by: v })} required frappe={frappe} />}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Positions"><input type="number" min="1" required className={inputCls} value={f.no_of_positions} onChange={(e) => setF({ ...f, no_of_positions: e.target.value })} /></Field>
          <Field label="Budget per Position (₹/Yr)"><input type="number" min="0" required className={inputCls} value={f.expected_compensation} onChange={(e) => setF({ ...f, expected_compensation: e.target.value })} /></Field>
          <DateField label="Needed by (Joining)" value={f.expected_by} onChange={(v) => setF({ ...f, expected_by: v })} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <LinkField label="Project (Optional)" linkDoctype="Project" titleField="project_name" value={f.custom_project} onChange={(v) => setF({ ...f, custom_project: v })} frappe={frappe} />
          {!req && <Field label="Type"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["New position", "New project", "Backfill / replacement", "Client requirement"].map((k) => <option key={k}>{k}</option>)}</select></Field>}
        </div>
        <Field label="Reason"><input className={inputCls} value={f.reason_for_requesting} onChange={(e) => setF({ ...f, reason_for_requesting: e.target.value })} placeholder="e.g. Oracle Fusion rollout for client X needs a second SCM consultant" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
          <Field label="Key Skills (For the Description)"><input className={inputCls} value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="e.g. Oracle SCM, Fusion, SQL, client handling" /></Field>
          <Field label="Experience"><input className={inputCls} value={experience} onChange={(e) => setExperience(e.target.value)} placeholder="e.g. 4-6 years" /></Field>
          <Button type="button" variant="secondary" disabled={writing} onClick={writeDescription}><Sparkles size={14} /> {writing ? "Writing…" : "Generate Description"}</Button>
        </div>
        {jdMsg && <Notice tone={jdMsg.ok ? "info" : "error"}>{jdMsg.text}</Notice>}
        <Field label="Job Description / Must-Have Skills" hint={req ? "Leave empty to keep the current description." : undefined}><textarea rows={req ? 4 : 9} required={!req} className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : req ? "Save" : "Submit Request"}</Button></div>
      </form>
    </Modal>
  );
}

function DecideModal({ req, to, onClose, onSaved }) {
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState("Filled");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const closing = to === "close";
  const label = closing ? "Close Requisition" : { "Open & Approved": "Resume", "On Hold": "Put on Hold" }[to];
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await frappe.updateDoc("Job Requisition", req.name, { status: closing ? outcome : to, custom_decision_note: note || null, ...(closing && outcome === "Filled" ? { completed_on: isoDate() } : {}) });
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't update the requisition."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`${label} · ${req.designation} × ${req.no_of_positions}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">Requested by {req.requested_by_name || req.requested_by} · budget {money(req.expected_compensation)} per position{req.reason_for_requesting ? ` · ${req.reason_for_requesting}` : ""}</p>
        {closing && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[["Filled", "Position Filled", "The hire(s) joined or were confirmed"], ["Cancelled", "No Longer Needed", "The need went away or was withdrawn"]].map(([v, l, h]) => (
              <button key={v} type="button" onClick={() => setOutcome(v)} className={`rounded-lg border p-3 text-left transition-colors ${outcome === v ? "border-[var(--color-red)] bg-[var(--color-red-wash)]" : "border-[var(--color-border)] hover:border-[var(--color-border-strong)]"}`}>
                <span className="block text-[13px] font-semibold text-[var(--color-text)]">{l}</span><span className="block text-[11.5px] text-[var(--color-text-muted)]">{h}</span>
              </button>
            ))}
          </div>
        )}
        <Field label={to === "Open & Approved" ? "Note (Optional)" : "Reason"}><textarea rows={2} required={to !== "Open & Approved"} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder={to === "On Hold" ? "e.g. Client paused the project" : closing ? "e.g. Two engineers joined on 1 December" : ""} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Back</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : label}</Button></div>
      </form>
    </Modal>
  );
}

function CreateOpeningModal({ req, onClose, onSaved }) {
  const [f, setF] = useState({ job_title: req.designation, publish: !isExternal(req), closes_on: req.expected_by || "", recruiter: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await openingFromRequisition(req, { job_title: f.job_title, publish: f.publish ? 1 : 0, closes_on: f.closes_on || null, company: req.company, custom_hiring_type: req.custom_hiring_type || "Internal - ETHX", custom_client: req.custom_client || null, custom_recruiter: f.recruiter || null });
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't create the opening."));
      setBusy(false);
    }
  }
  return (
    <Modal title="Create Job Opening" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">Copies the role, department, positions ({req.no_of_positions}), budget and description from {req.name}. You can add skills, salary range and interview rounds on the opening afterwards.</p>
        <p><HiringTypeBadge rec={req} /></p>
        <Field label="Job Title"><input required className={inputCls} value={f.job_title} onChange={(e) => setF({ ...f, job_title: e.target.value })} /></Field>
        <LinkField label="Recruiter (Sources and Links CVs)" linkDoctype="User" titleField="full_name" value={f.recruiter} onChange={(v) => setF({ ...f, recruiter: v })} frappe={frappe} />
        <DateField label="Applications Close on (Optional)" value={f.closes_on} onChange={(v) => setF({ ...f, closes_on: v })} />
        <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={f.publish} onChange={(e) => setF({ ...f, publish: e.target.checked })} /> Publish on the careers page</label>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create Opening"}</Button></div>
      </form>
    </Modal>
  );
}

