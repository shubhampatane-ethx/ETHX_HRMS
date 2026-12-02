// Offers: draft → offer letter from a company template → HR Manager approval (maker-checker) → preview and send
// (letter as a PDF) → candidate response → joining / hire.
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, ExternalLink, FileDown, FileText, Handshake, Mail, Paperclip, Pencil, Plus, RotateCcw, Send, Trash2, UserPlus, X } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button } from "../../../components/ui/primitives";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel, StatusPill, Tabs } from "../../../components/employee/EmployeeShell";
import { dmy, errMsg, money, useAsync } from "../../../lib/employeePortal";
import { acceptedForOpening, attachedFiles, canApprove, offerTemplates, uploadOfferTemplate, emailDocument, listApplicants, listOffers, offerStage, stageOf, reviseOffer, sendOffer, setOfferApproval, vacanciesOf } from "../../../lib/recruitment";
import { useAuth } from "../../../context/AuthContext";
import { candidateUrl, HireModal, NoShowModal, OfferModal, ResponseModal, SetupHint, StageBadge, WithApplicant } from "./shared";
import { alertDialog, confirmDialog } from "../../../components/ui/dialogs";
import { cleanHtml, fill, letterEmail, letterValues, listLetterTemplates, loadLetterContext, offerPdfUrl, openPreviewTab, parseOverrides, PRINT_FORMAT, templatesReady } from "../../../lib/offerLetter";
import { LetterModal, LetterPreview, LetterTemplatesModal, RichEditor } from "./OfferLetter";

const FILTERS = [["open", "In Progress"], ["approval", "Needs Approval"], ["Sent", "Sent"], ["Accepted", "Accepted"], ["done", "Joined / Closed"], ["all", "All"]];
const pdfUrl = (o) => `/api/method/frappe.utils.print_format.download_pdf?doctype=Job%20Offer&name=${encodeURIComponent(o.name)}&format=Standard&no_letterhead=0`;

export default function Offers() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const focus = params.get("offer");
  const offers = useAsync(() => listOffers(), []);
  const [filter, setFilter] = useState(focus ? "all" : "open");
  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState(null);
  const approver = canApprove(user);
  // Offer letters are in use once the company has a template: then an offer needs its letter before approval.
  const letters = useAsync(async () => ((await templatesReady()) ? (await listLetterTemplates().catch(() => [])).length > 0 : false), []);
  const lettersOn = Boolean(letters.data);

  const rows = useMemo(() => (offers.data || []).filter((o) => {
    if (focus && filter === "all") return o.name === focus || o.amended_from === focus;
    const s = offerStage(o);
    if (filter === "open") return ["Draft", "Pending Approval", "Approved", "Rejected", "Sent", "Accepted"].includes(s);
    if (filter === "approval") return s === "Pending Approval";
    if (filter === "done") return ["Joined", "No-show", "Withdrawn", "Declined", "Expired", "Cancelled"].includes(s);
    if (filter === "all") return true;
    return s === filter;
  }), [offers.data, filter, focus]);

  async function act(fn, ok) {
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
      offers.reload();
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e, "This action was refused.") });
    }
  }

  async function afterAccepted(o) {
    const opening = o.custom_job_opening ? await frappe.getDoc("Job Opening", o.custom_job_opening).catch(() => null) : null;
    if (!opening || opening.status !== "Open") return;
    const filled = await acceptedForOpening(opening);
    const v = vacanciesOf(opening);
    if (v && filled >= v && (await confirmDialog(`${filled} of ${v} vacancies for ${opening.job_title} are now filled. Close the opening?`))) {
      await frappe.updateDoc("Job Opening", opening.name, { status: "Closed" }).catch((e) => alertDialog({ tone: "error", message: errMsg(e, "Couldn't close the opening.") }));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader icon={Handshake} title="Offers" subtitle="Draft → offer letter → HR Manager approval → preview and send → candidate response → joining" actions={<><Button variant="secondary" onClick={() => setModal({ kind: "templates" })}><FileText size={14} /> Offer Letter Templates</Button><Button onClick={() => setModal({ kind: "pick" })}><Plus size={14} /> New Offer</Button></>} />
      <SetupHint />
      {!approver && <Notice tone="info">You can draft offers and send them for approval. An HR Manager approves them.</Notice>}
      {msg && <Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice>}
      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">{FILTERS.map(([v, l]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}{v === "approval" && (offers.data || []).filter((o) => offerStage(o) === "Pending Approval").length ? ` (${(offers.data || []).filter((o) => offerStage(o) === "Pending Approval").length})` : ""}</button>)}</div>
        <Async state={offers}>
          {() => <Grid rows={rows} empty={filter === "all" || filter === "open" ? "No offers yet. Use New Offer to make one for a selected candidate." : "No offers here."} columns={[
            { key: "applicant_name", label: "Candidate", render: (o) => <Link to={candidateUrl(o.job_applicant)} className="hover:underline"><b className="font-medium">{o.applicant_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{o.name}{o.amended_from ? ` · revises ${o.amended_from}` : ""}</span></Link> },
            { key: "designation", label: "Role", render: (o) => <span>{o.designation}<span className="block text-[11px] text-[var(--color-text-faint)]">{o.company}</span></span> },
            { key: "custom_ctc", label: "CTC", render: (o) => (o.custom_ctc ? money(o.custom_ctc) : "—") },
            { key: "dates", label: "Joining / Valid Till", render: (o) => <span>{dmy(o.custom_joining_date) || "—"}<span className="block text-[11px] text-[var(--color-text-faint)]">valid till {dmy(o.custom_valid_till) || "—"}</span></span> },
            { key: "stage", label: "Status", render: (o) => <span><StatusPill status={offerStage(o)} />{o.custom_approved_by && <span className="block text-[10.5px] text-[var(--color-text-faint)]">{o.custom_approval_status} by {o.custom_approved_by}</span>}{o.custom_rounds_override && <span className="block text-[10.5px] text-[var(--color-amber)]" title={o.custom_rounds_override}>Without interview rounds</span>}{lettersOn && o.docstatus === 0 && !o.custom_letter_template && <span className="block text-[10.5px] text-[var(--color-amber)]">Letter not prepared</span>}</span> },
            { key: "_a", label: "", render: (o) => <Actions o={o} user={user} approver={approver} lettersOn={lettersOn} setModal={setModal} act={act} /> },
          ]} />}
        </Async>
      </Panel>
      {modal?.kind === "templates" && <LetterTemplatesModal onClose={() => { setModal(null); letters.reload(); }} uploaded={<UploadedFormats />} />}
      {modal?.kind === "letter" && <LetterModal offerName={modal.offer} notice={modal.notice} onClose={() => { setModal(null); offers.reload(); }} onSaved={(text) => { setModal(null); setMsg({ ok: true, text }); offers.reload(); }} />}
      {modal?.kind === "pick" && <PickCandidate offers={offers.data || []} onClose={() => setModal(null)} onPick={(name) => setModal({ kind: "new", applicant: name })} />}
      {modal?.kind === "new" && <WithApplicant name={modal.applicant} onClose={() => setModal(null)}>{({ applicant, opening }) => <OfferModal applicant={applicant} opening={opening} onClose={() => setModal(null)} onSaved={(saved) => {
        setFilter("open");
        offers.reload();
        if (lettersOn && saved?.name) setModal({ kind: "letter", offer: saved.name, notice: `Offer drafted for ${applicant.applicant_name}. Now prepare the offer letter - the details are already filled in.` });
        else { setModal(null); setMsg({ ok: true, text: `Offer drafted for ${applicant.applicant_name}. Send it for approval from the list.` }); }
      }} />}</WithApplicant>}
      {modal?.kind === "edit" && <EditOffer offer={modal.offer} onClose={() => setModal(null)} onSaved={() => {
        const o = modal.offer;
        offers.reload();
        if (o.custom_letter_template) setModal({ kind: "letter", offer: o.name, notice: "The offer was updated. Check the letter and save it so it shows the new details." });
        else setModal(null);
      }} />}
      {modal?.kind === "decide" && <ApproveModal offer={modal.offer} approve={modal.approve} onClose={() => setModal(null)} onSaved={async () => {
        const o = modal.offer;
        setModal(null);
        offers.reload();
        if (modal.approve && (await confirmDialog({ title: "Offer Approved", message: `Send ${o.applicant_name}'s offer now?`, confirmLabel: "Send Now", cancelLabel: "Later" }))) setModal({ kind: "send", offer: { ...o, custom_approval_status: "Approved" } });
      }} />}
      {modal?.kind === "send" && <SendModal offer={modal.offer} onClose={() => setModal(null)} onSaved={(text) => { setModal(null); setMsg({ ok: true, text }); offers.reload(); }} />}
      {modal?.kind === "response" && <ResponseModal offer={modal.offer} onClose={() => setModal(null)} onSaved={async (status) => {
        const o = modal.offer;
        setModal(null);
        offers.reload();
        if (status !== "Accepted") return;
        await afterAccepted(o);
        if (await confirmDialog({ title: "Offer Accepted", message: `Create ${o.applicant_name}'s employee record now (or start onboarding)?`, confirmLabel: "Hire Now", cancelLabel: "Later" })) setModal({ kind: "hire", offer: { ...o, status: "Accepted" } });
      }} />}
      {modal?.kind === "hire" && <HireModal offer={modal.offer} onClose={() => setModal(null)} onSaved={(r) => { setModal(null); setMsg({ ok: true, text: r.employee ? `Employee ${r.employee.name} created. Give them a portal login from HR › Employees.` : `Onboarding ${r.onboarding.name} started.` }); offers.reload(); }} />}
      {modal?.kind === "noshow" && <NoShowWrapper offer={modal.offer} onClose={() => setModal(null)} onSaved={() => { setModal(null); offers.reload(); }} />}
    </div>
  );
}

// Candidates who can get an offer: still in the process (not hired, rejected or withdrawn) and without an open offer.
// Selected candidates come first.
const OFFER_READY = ["Selected", "Interview", "Shortlisted", "Screening", "Applied", "Hold"];
function PickCandidate({ offers, onClose, onPick }) {
  const apps = useAsync(() => listApplicants(), []);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState("");
  const live = new Set(offers.filter((o) => o.docstatus < 2 && !["Declined", "Withdrawn", "Expired"].includes(offerStage(o))).map((o) => o.job_applicant));
  const list = (apps.data || [])
    .filter((a) => OFFER_READY.includes(stageOf(a)) && !live.has(a.name))
    .filter((a) => !q || [a.applicant_name, a.email_id].some((v) => String(v || "").toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => OFFER_READY.indexOf(stageOf(a)) - OFFER_READY.indexOf(stageOf(b)));
  return (
    <Modal title="New Offer · Choose Candidate" onClose={onClose} wide>
      <div className="space-y-3">
        <input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" />
        <Async state={apps}>
          {() => (list.length ? (
            <div className="max-h-80 overflow-y-auto rounded-md border border-[var(--color-border)]">
              {list.map((a) => (
                <label key={a.name} className={`flex cursor-pointer items-center justify-between gap-3 border-b border-[var(--color-border)] px-3 py-2 text-[13px] last:border-0 ${picked === a.name ? "bg-[var(--color-surface-2)]" : ""}`}>
                  <span className="flex items-center gap-2"><input type="radio" name="offer-candidate" checked={picked === a.name} onChange={() => setPicked(a.name)} /><span>{a.applicant_name}<span className="block text-[11px] text-[var(--color-text-faint)]">{a.email_id}</span></span></span>
                  <StageBadge stage={stageOf(a)} />
                </label>
              ))}
            </div>
          ) : <Notice tone="info">No candidates are waiting for an offer. Move a candidate to Selected (Candidates › Change Status) first.</Notice>)}
        </Async>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" disabled={!picked} onClick={() => onPick(picked)}>Continue</Button></div>
      </div>
    </Modal>
  );
}

function Actions({ o, user, approver, lettersOn, setModal, act }) {
  const s = offerStage(o);
  const btn = "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]";
  return (
    <div className="flex flex-wrap justify-end gap-1 whitespace-nowrap">
      {o.docstatus === 0 && <button type="button" title="Edit" className={btn} onClick={() => setModal({ kind: "edit", offer: o })}><Pencil size={14} /></button>}
      {o.docstatus === 0 && (lettersOn || o.custom_letter_template) && <Button variant={o.custom_letter_template ? "secondary" : "primary"} className="!px-2 !py-1 text-[11px]" onClick={() => setModal({ kind: "letter", offer: o.name })}><FileText size={12} /> {o.custom_letter_template ? "Letter" : "Prepare Letter"}</Button>}
      {["Draft", "Rejected"].includes(s) && <Button variant="secondary" className="!px-2 !py-1 text-[11px]" onClick={async () => {
        if (lettersOn && !o.custom_letter_template) {
          if (await confirmDialog({ title: "Letter Needed", message: `Prepare ${o.applicant_name}'s offer letter first. The HR Manager approves the offer together with its letter.`, confirmLabel: "Prepare Letter" })) setModal({ kind: "letter", offer: o.name });
          return;
        }
        if (await confirmDialog(`Send ${o.applicant_name}'s offer for approval?`)) act(() => setOfferApproval(o, "Pending Approval"), "Sent for approval.");
      }}>Send for Approval</Button>}
      {/* The drafter can approve only when no other HR Manager exists (the server checks). */}
      {s === "Pending Approval" && approver && <>
        <button type="button" title="Approve" className={`${btn} !text-[var(--color-green)]`} onClick={() => setModal({ kind: "decide", offer: o, approve: true })}><Check size={14} /></button>
        <button type="button" title="Reject" className={btn} onClick={() => setModal({ kind: "decide", offer: o, approve: false })}><X size={14} /></button>
      </>}
      {s === "Pending Approval" && !approver && <span className="px-1 text-[11px] text-[var(--color-text-faint)]">Awaiting HR Manager approval</span>}
      {s === "Approved" && <Button className="!px-2 !py-1 text-[11px]" onClick={() => setModal({ kind: "send", offer: o })}><Send size={12} /> Send</Button>}
      {o.docstatus === 1 && <a href={o.custom_letter_template ? offerPdfUrl(o) : pdfUrl(o)} title="Offer Letter PDF" className={btn}><FileDown size={14} /></a>}
      {["Sent", "Expired"].includes(s) && <>
        <Button variant="secondary" className="!px-2 !py-1 text-[11px]" onClick={() => setModal({ kind: "response", offer: o })}>Response</Button>
        <button type="button" title="Revise (cancel and create an amended copy)" className={btn} onClick={async () => (await confirmDialog("Revise this offer? It is cancelled and a new draft copy is created, which needs approval again.")) && act(() => reviseOffer(o), "Revised - edit the new draft and send it for approval.")}><RotateCcw size={14} /></button>
      </>}
      {s === "Accepted" && <>
        <Button className="!px-2 !py-1 text-[11px]" onClick={() => setModal({ kind: "hire", offer: o })}><UserPlus size={12} /> Hire</Button>
        <Button variant="ghost" className="!px-2 !py-1 text-[11px]" onClick={() => setModal({ kind: "noshow", offer: o })}>Didn't Join</Button>
      </>}
      {o.docstatus === 0 && <button type="button" title="Delete Draft" className={`${btn} hover:!text-[var(--color-red-hover)]`} onClick={async () => (await confirmDialog("Delete this draft offer?")) && act(() => frappe.deleteDoc("Job Offer", o.name), "Draft deleted.")}><Trash2 size={14} /></button>}
    </div>
  );
}

function EditOffer({ offer, onClose, onSaved }) {
  const data = useAsync(async () => {
    const applicant = await frappe.getDoc("Job Applicant", offer.job_applicant);
    const openingName = offer.custom_job_opening || applicant.job_title;
    const opening = openingName ? await frappe.getDoc("Job Opening", openingName).catch(() => null) : null;
    const full = await frappe.getDoc("Job Offer", offer.name);
    return { applicant, opening, full };
  }, [offer.name]);
  if (!data.data) return <Modal title="Loading…" onClose={onClose}><p className="text-[13px] text-[var(--color-text-muted)]">{data.error ? errMsg(data.error) : "Loading…"}</p></Modal>;
  return <OfferModal applicant={data.data.applicant} opening={data.data.opening} offer={{ ...offer, ...data.data.full }} onClose={onClose} onSaved={onSaved} />;
}

/** Is the saved letter still what the offer's details give? (False when the offer or candidate changed since.) */
function letterStale(ctx) {
  const { offer, templates } = ctx;
  if (!offer.custom_letter_html || !offer.custom_letter_body) return false;
  const t = templates.find((x) => x.name === offer.custom_letter_template) || ctx.template;
  if (!t) return false;
  return !offer.custom_letter_html.includes(fill(offer.custom_letter_body, letterValues(ctx, t, parseOverrides(offer.custom_letter_values))));
}

function ApproveModal({ offer, approve, onClose, onSaved }) {
  const ctx = useAsync(() => loadLetterContext(offer.name).catch(() => null), [offer.name]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const letter = ctx.data?.offer.custom_letter_html;
  const stale = ctx.data ? letterStale(ctx.data) : false;
  async function decide() {
    if (!approve && !note.trim()) return setErr("Say what needs to change.");
    setBusy(true);
    try {
      await setOfferApproval(offer, approve ? "Approved" : "Rejected", note.trim());
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't record the decision."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`${approve ? "Approve" : "Reject"} Offer · ${offer.applicant_name}`} onClose={onClose} wide={letter ? "xl" : true}>
      <div className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{offer.designation} · {offer.custom_ctc ? money(offer.custom_ctc) : "CTC not set"} · joining {dmy(offer.custom_joining_date) || "—"} · valid till {dmy(offer.custom_valid_till) || "—"} · drafted by {offer.owner}</p>
        {offer.custom_rounds_override && <Notice tone="info">{offer.custom_rounds_override}</Notice>}
        {ctx.loading ? <p className="text-[12px] text-[var(--color-text-muted)]">Loading the offer letter…</p> : letter ? (
          <>
            {stale && <Notice tone="warning">The offer or candidate details changed after this letter was prepared, so it may show old details. Reject it and ask for the letter to be updated.</Notice>}
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-medium text-[var(--color-text)]">Offer Letter{ctx.data.offer.custom_letter_template ? <span className="ml-1.5 text-[11.5px] font-normal text-[var(--color-text-faint)]">from the {ctx.data.offer.custom_letter_template} template</span> : null}</p>
              <Button variant="ghost" onClick={() => openPreviewTab(letter)}><ExternalLink size={14} /> Open Full Page</Button>
            </div>
            <LetterPreview html={letter} height="52vh" />
          </>
        ) : <Notice tone="info">No letter was prepared from a template for this offer; any letter HR attached to it is sent with it.</Notice>}
        <Field label={approve ? "Note (Optional)" : "What Needs to Change?"}><textarea rows={2} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" onClick={decide} disabled={busy}>{busy ? "Saving…" : approve ? (letter ? "Approve Offer and Letter" : "Approve") : "Reject"}</Button></div>
      </div>
    </Modal>
  );
}

function SendModal({ offer, onClose, onSaved }) {
  const ctx = useAsync(() => loadLetterContext(offer.name).catch(() => null), [offer.name]);
  const files = useAsync(() => attachedFiles("Job Offer", offer.name).catch(() => []), [offer.name]);
  if (ctx.loading || files.loading) return <Modal title={`Send Offer · ${offer.applicant_name}`} onClose={onClose}><p className="text-[13px] text-[var(--color-text-muted)]">Loading…</p></Modal>;
  return <SendForm offer={offer} ctx={ctx.data} files={files.data || []} onClose={onClose} onSaved={onSaved} />;
}

function SendForm({ offer, ctx, files, onClose, onSaved }) {
  const letter = ctx?.offer.custom_letter_html || "";
  const template = ctx ? ctx.templates.find((t) => t.name === ctx.offer.custom_letter_template) || ctx.template : null;
  const [mail, setMail] = useState(() => {
    if (ctx && template && letter) return letterEmail(template, letterValues(ctx, template, parseOverrides(ctx.offer.custom_letter_values)));
    return { subject: `Offer of employment - ${offer.designation}`, message: `<p>Dear ${String(offer.applicant_name || "").split(" ")[0]},</p><p>We are delighted to offer you the position of ${offer.designation}. Please find your offer letter attached${offer.custom_valid_till ? `; this offer is valid until ${dmy(offer.custom_valid_till)}` : ""}.</p><p>Regards,<br/>HR Team</p>` };
  });
  const [email, setEmail] = useState(true);
  const hasFiles = files.length > 0;
  const [withFiles, setWithFiles] = useState(true);
  const [pdf, setPdf] = useState(null); // older offers: the standard PDF only when HR attached no letter of their own
  const withStdPdf = !letter && (pdf ?? !hasFiles);
  const stale = ctx ? letterStale(ctx) : false;
  const [tab, setTab] = useState(letter ? "letter" : "email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function go() {
    setErr("");
    if (stale) return setErr("Update the letter first: the offer or candidate details changed after it was prepared.");
    if (email && !letter && !withStdPdf && !(hasFiles && withFiles)) return setErr("Attach the offer letter to the offer, or include the system-generated PDF.");
    if (email && !mail.subject.trim()) return setErr("Add an email subject.");
    if (!(await confirmDialog({ title: "Send Offer", message: `Send the offer to ${offer.applicant_name}${email ? ` at ${offer.applicant_email || "their email"}` : ""}? Sending locks the offer; to change it later, use Revise.`, confirmLabel: "Send Offer" }))) return;
    setBusy(true);
    try {
      await sendOffer(offer);
    } catch (x) {
      setErr(errMsg(x, "This offer couldn't be sent."));
      setBusy(false);
      return;
    }
    if (email && offer.applicant_email) {
      try {
        await emailDocument({
          doctype: "Job Offer", name: offer.name, to: offer.applicant_email, subject: mail.subject.trim(), message: cleanHtml(mail.message),
          printFormat: letter ? PRINT_FORMAT : withStdPdf ? undefined : false, letterhead: !letter,
          files: withFiles ? files.map((x) => x.name) : [],
        });
        return onSaved(`Offer sent and emailed to ${offer.applicant_email} with ${[letter ? "the offer letter PDF" : withStdPdf && "the PDF letter", withFiles && hasFiles && `${files.length} attachment(s)`].filter(Boolean).join(" and ")}.`);
      } catch (x) {
        return onSaved(`Offer marked as sent, but the email failed (${errMsg(x, "check the outgoing email settings")}). Download the PDF and send it yourself.`);
      }
    }
    onSaved("Offer marked as sent.");
  }

  return (
    <Modal title={`Send Offer · ${offer.applicant_name}`} onClose={onClose} wide="xl">
      <div className="space-y-3">
        {stale && <Notice tone="warning">The offer or candidate details changed after the letter was prepared. Revise the offer and update the letter before sending.</Notice>}
        <label className="flex items-center gap-2 text-[12.5px] text-[var(--color-text)]"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /><Mail size={13} /> Email the offer to {offer.applicant_email || "the candidate"}</label>
        {email && (
          <>
            <Tabs tabs={[...(letter ? [{ id: "letter", label: "Offer Letter (PDF)" }] : []), { id: "email", label: "Email" }]} value={tab} onChange={setTab} />
            {tab === "letter" && letter ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] text-[var(--color-text-muted)]">Attached as a PDF on the company letterhead, exactly as approved.</p>
                  <Button variant="ghost" onClick={() => openPreviewTab(letter)}><ExternalLink size={14} /> Open Full Page</Button>
                </div>
                <LetterPreview html={letter} height="56vh" />
              </div>
            ) : (
              <div className="space-y-3">
                <Field label="To"><input className={inputCls} value={offer.applicant_email || ""} readOnly /></Field>
                <Field label="Subject"><input className={inputCls} value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} /></Field>
                <RichEditor value={mail.message} onChange={(message) => setMail((m) => ({ ...m, message }))} label="Message" minHeight={240} />
              </div>
            )}
            <div className="space-y-1.5 rounded-lg border border-[var(--color-border)] p-3 text-[12px] text-[var(--color-text-muted)]">
              <p className="font-medium text-[var(--color-text)]">Attachments</p>
              {letter && <p className="flex items-center gap-1.5"><FileText size={12} /> Offer letter (PDF)</p>}
              {hasFiles && <label className="flex items-center gap-2"><input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} /><Paperclip size={12} /> {files.map((x) => x.file_name).join(", ")}</label>}
              {!letter && <label className="flex items-center gap-2"><input type="checkbox" checked={withStdPdf} onChange={(e) => setPdf(e.target.checked)} /> Include the system-generated PDF letter</label>}
              {!letter && !hasFiles && <p>No offer letter is attached - edit the offer to attach one.</p>}
            </div>
          </>
        )}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-3"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go} disabled={busy || stale}><Send size={14} /> {busy ? "Sending…" : "Send Offer"}</Button></div>
      </div>
    </Modal>
  );
}

/** The older uploaded offer letter formats (Word / PDF) that HR fills in by hand and attaches to an offer. */
function UploadedFormats() {
  const list = useAsync(offerTemplates, []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function upload(picked) {
    const files = [...(picked || [])];
    if (!files.length) return;
    if (files.some((x) => x.size > 10 * 1024 * 1024)) return setMsg({ ok: false, text: "Each file must be 10 MB or smaller." });
    setBusy(true);
    setMsg(null);
    try {
      for (const file of files) await uploadOfferTemplate(file);
      setMsg({ ok: true, text: `${files.length} file(s) uploaded.` });
      list.reload();
    } catch (x) {
      setMsg({ ok: false, text: errMsg(x, "Couldn't upload the file.") });
    }
    setBusy(false);
  }
  async function remove(t) {
    if (!(await confirmDialog({ title: "Remove File", message: `Remove ${t.file_name}? Offers that already have a letter attached keep theirs.`, confirmLabel: "Remove", danger: true }))) return;
    try { await frappe.deleteDoc("File", t.name); list.reload(); } catch (x) { setMsg({ ok: false, text: errMsg(x, "Couldn't remove it.") }); }
  }
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-[12px] text-[var(--color-text-muted)]">Word or PDF formats kept for reference or special cases. Letter templates are quicker: the letter is filled in for you.</p>
      <label className="flex cursor-pointer items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-[12.5px] text-[var(--color-text)] hover:border-[var(--color-red)]"><Paperclip size={13} /> {busy ? "Uploading…" : "Upload File"}</span><input type="file" multiple accept=".pdf,.doc,.docx" className="hidden" disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} /></label>
      {msg && <Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice>}
      <Async state={list}>
        {(rows) => <Grid rows={rows} empty="No uploaded formats." columns={[
          { key: "file_name", label: "File", render: (t) => <a href={t.file_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[var(--color-red-hover)] hover:underline"><FileDown size={13} /> {t.file_name}</a> },
          { key: "creation", label: "Added", render: (t) => dmy(t.creation) },
          { key: "_a", label: "", render: (t) => <button type="button" aria-label={`Remove ${t.file_name}`} onClick={() => remove(t)} className="text-[12px] text-[var(--color-text-faint)] hover:text-[var(--color-red-hover)]"><Trash2 size={13} /></button> },
        ]} />}
      </Async>
    </div>
  );
}

function NoShowWrapper({ offer, onClose, onSaved }) {
  const opening = useAsync(() => (offer.custom_job_opening ? frappe.getDoc("Job Opening", offer.custom_job_opening).catch(() => null) : Promise.resolve(null)), [offer.name]);
  if (opening.loading) return null;
  return <NoShowModal offer={offer} opening={opening.data} onClose={onClose} onSaved={onSaved} />;
}
