// Candidate pipeline board for one opening: a column per stage, drag a card to move the candidate.
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarClock, ExternalLink, FileSearch, KanbanSquare, Lock, Megaphone, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button } from "../../../components/ui/primitives";
import { Async, Notice, PageHeader } from "../../../components/employee/EmployeeShell";
import { daysUntil, dmy, errMsg, useAsync } from "../../../lib/employeePortal";
import { canApprove, EXITS, fmtTime, listApplicants, setOfferApproval, listInterviews, listOffers, moveStage, offerStage, roundsOf, stageOf, STAGES, vacanciesOf } from "../../../lib/recruitment";
import { RequirementList } from "./Process";
import { CandidateModal, candidateUrl, DecideModal, HireModal, HiringTypeBadge, MoveStageModal, OfferModal, PickCandidates, Rating, ResponseModal, ScheduleModal, SetupHint, StageBadge } from "./shared";
import { OpeningModal, PostJobModal } from "./Openings";
import { LetterModal } from "./OfferLetter";
import { listLetterTemplates, templatesReady } from "../../../lib/offerLetter";
import { ApproveModal, SendModal } from "./Offers";
import { useAuth } from "../../../context/AuthContext";
import { alertDialog, confirmDialog, notify } from "../../../components/ui/dialogs";

export default function Board() {
  const { opening: id } = useParams();
  const navigate = useNavigate();
  const opening = useAsync(() => frappe.getDoc("Job Opening", id), [id]);
  const apps = useAsync(() => listApplicants([["job_title", "=", id]]), [id]);
  const extra = useAsync(async () => {
    const names = (apps.data || []).map((a) => a.name);
    if (!names.length) return { interviews: [], offers: [] };
    const [interviews, offers] = await Promise.all([listInterviews([["job_applicant", "in", names]]), listOffers([["job_applicant", "in", names], ["docstatus", "<", 2]])]);
    return { interviews, offers };
  }, [apps.data]);
  const [modal, setModal] = useState(null);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [showExits, setShowExits] = useState(false);
  const [err, setErr] = useState("");

  const byStage = useMemo(() => {
    const m = {};
    (apps.data || []).forEach((a) => { (m[stageOf(a)] ||= []).push(a); });
    return m;
  }, [apps.data]);
  const nextInterview = (a) => (extra.data?.interviews || []).filter((i) => i.job_applicant === a.name && i.docstatus === 0).sort((x, y) => `${x.scheduled_on}${x.from_time}`.localeCompare(`${y.scheduled_on}${y.from_time}`))[0];
  const cleared = (a) => (extra.data?.interviews || []).filter((i) => i.job_applicant === a.name && i.docstatus === 1 && i.status === "Cleared").length;
  const offerOf = (a) => (extra.data?.offers || []).find((o) => o.job_applicant === a.name);
  // Offer letters are in use once the company has a template: then the offer is followed straight by its letter.
  const letters = useAsync(async () => ((await templatesReady()) ? (await listLetterTemplates().catch(() => [])).length > 0 : false), []);
  const lettersOn = Boolean(letters.data);
  const { user } = useAuth();
  const approver = canApprove(user);

  // The same steps as on the Offers page, from the card: send for approval, approve, then send to the candidate.
  // A draft offer can be deleted and drafted again from the pipeline; the candidate goes back to Selected.
  async function deleteOffer(a, off) {
    if (!(await confirmDialog({ title: "Delete Offer", message: `Delete the draft offer for ${off.applicant_name}? You can draft it again from this pipeline.`, confirmLabel: "Delete Offer" }))) return;
    try {
      await frappe.deleteDoc("Job Offer", off.name);
      if (stageOf(a) === "Offer") await moveStage(a, "Selected", { note: "Draft offer deleted" });
      reload();
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't delete this offer.") });
    }
  }
  async function sendForApproval(off) {
    if (lettersOn && !off.custom_letter_template) {
      if (await confirmDialog({ title: "Letter Needed", message: `Prepare ${off.applicant_name}'s offer letter first. The HR Manager approves the offer together with its letter.`, confirmLabel: "Prepare Letter" })) setModal({ kind: "letter", offer: off.name });
      return;
    }
    if (!(await confirmDialog(`Send ${off.applicant_name}'s offer for approval?`))) return;
    try {
      await setOfferApproval(off, "Pending Approval");
      notify({ tone: "success", title: "Sent for approval." });
      extra.reload();
    } catch (e) {
      notify({ title: "Couldn't Send", message: errMsg(e, "This action was refused.") });
    }
  }
  const reload = () => { apps.reload(); opening.reload(); };

  async function setStatus(status) {
    const o = opening.data;
    if (!(await confirmDialog(status === "Closed" ? `Close the opening ${o.job_title}? No new candidates can be added.` : `Reopen ${o.job_title}?`))) return;
    try {
      await frappe.updateDoc("Job Opening", o.name, { status });
      opening.reload();
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't update the opening.") });
    }
  }
  async function remove() {
    const o = opening.data;
    if (!(await confirmDialog(`Delete ${o.job_title}? This only works when no candidates are linked to it.`))) return;
    try {
      await frappe.deleteDoc("Job Opening", o.name);
      navigate("/hr/recruitment/openings");
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't delete this opening (it probably has candidates - close it instead).") });
    }
  }

  async function dropOn(stage) {
    const a = (apps.data || []).find((x) => x.name === drag);
    setDrag(null);
    setOver(null);
    if (!a || stageOf(a) === stage) return;
    setErr("");
    if (stage === "Hired") return setErr("Hire the candidate from their Offer card once the offer is accepted. An employee is created then.");
    if (stage === "Interview") return setModal({ kind: "schedule", applicant: a });
    // Dropping on Offer opens the offer right here (and its letter, if the company uses letter templates).
    if (stage === "Offer" && !offerOf(a)) return setModal({ kind: "offer", applicant: a });
    if (stage === "Offer" && offerOf(a)?.docstatus === 0) return setModal({ kind: "letter", offer: offerOf(a).name, applicant: a });
    if (["Rejected", "Withdrawn", "Hold", "Selected"].includes(stage)) return setModal({ kind: "move", applicant: a, to: stage });
    if (!(await confirmDialog(`Move ${a.applicant_name} from ${stageOf(a)} to ${stage}?`))) return;
    try {
      await moveStage(a, stage);
      apps.reload();
    } catch (e) {
      setErr(errMsg(e, "Couldn't move the candidate."));
    }
  }

  const o = opening.data;
  const rounds = roundsOf(o);
  const columns = showExits ? [...STAGES, ...EXITS] : STAGES;
  const exitCount = EXITS.reduce((n, s) => n + (byStage[s.id]?.length || 0), 0);

  return (
    <div className="space-y-4">
      <Link to="/hr/recruitment/openings" className="inline-flex items-center gap-1 text-[12px] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><ArrowLeft size={13} /> All Openings</Link>
      <Async state={opening}>
        {() => (
          <PageHeader icon={KanbanSquare} title={o.job_title} subtitle={<span className="flex flex-wrap items-center gap-2"><HiringTypeBadge rec={o} />{[o.designation, o.department, o.company, `${vacanciesOf(o) || "?"} vacancies`, o.status].filter(Boolean).join(" · ")}</span>} actions={<>
            {o.status === "Open" && <Link to={`/hr/recruitment/candidates?view=search&opening=${encodeURIComponent(o.name)}`}><Button variant="secondary"><FileSearch size={14} /> Match CVs</Button></Link>}
            <Button variant="secondary" onClick={() => setModal({ kind: "edit" })}><Pencil size={14} /> Edit Opening</Button>
            {o.status === "Open" && <Button variant="secondary" onClick={() => setModal({ kind: "post" })}><Megaphone size={14} /> Post Job</Button>}
            {Number(o.publish) === 1 && o.route && o.status === "Open" && <a href={`/${o.route}`} target="_blank" rel="noreferrer"><Button variant="secondary"><ExternalLink size={14} /> Careers Page</Button></a>}
            <Button variant="secondary" onClick={() => setStatus(o.status === "Open" ? "Closed" : "Open")}>{o.status === "Open" ? <><Lock size={14} /> Close</> : <><RotateCcw size={14} /> Reopen</>}</Button>
            <Button variant="secondary" onClick={remove} title="Delete Opening"><Trash2 size={14} /> Delete</Button>
            <Button onClick={() => setModal({ kind: "add" })} disabled={o.status !== "Open"}><Plus size={14} /> Add Candidate</Button>
          </>} />
        )}
      </Async>
      <SetupHint />
      {o && o.status === "Open" && <RequirementList openings={[o]} onChanged={reload} />}
      {o && <p className="text-[12px] text-[var(--color-text-muted)]">Rounds: {rounds.length ? rounds.join(" → ") : <span className="text-[var(--color-amber)]">none configured - edit the opening to add them</span>} · Drag a card to another column to move the candidate. Every move is recorded on their timeline.</p>}
      {err && <Notice>{err}</Notice>}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setShowExits((v) => !v)} className="text-[12px] text-[var(--color-red-hover)] hover:underline">{showExits ? "Hide" : "Show"} Hold / Rejected / Withdrawn ({exitCount})</button>
      </div>
      <Async state={apps}>
        {() => (
          <div className="flex gap-3 overflow-x-auto pb-3">
            {columns.map((s) => (
              <section key={s.id}
                onDragOver={(e) => { e.preventDefault(); setOver(s.id); }}
                onDragLeave={() => setOver((v) => (v === s.id ? null : v))}
                onDrop={(e) => { e.preventDefault(); dropOn(s.id); }}
                className={`flex min-w-[11rem] flex-1 flex-col rounded-xl border bg-[var(--color-surface)] ${over === s.id ? "border-[var(--color-red)]" : "border-[var(--color-border)]"}`}>
                <header className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-2">
                  <div><StageBadge stage={s.id} /><p className="mt-0.5 text-[10.5px] text-[var(--color-text-faint)]">{s.hint}</p></div>
                  <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] text-[var(--color-text-muted)]">{byStage[s.id]?.length || 0}</span>
                </header>
                <div className="flex min-h-24 flex-1 flex-col gap-2 p-2">
                  {(byStage[s.id] || []).map((a) => {
                    const ni = nextInterview(a);
                    const off = offerOf(a);
                    const since = a.custom_stage_since ? -daysUntil(a.custom_stage_since) : null;
                    return (
                      <Link key={a.name} to={candidateUrl(a.name)} draggable onDragStart={(e) => { setDrag(a.name); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", a.name); }} onDragEnd={() => setDrag(null)}
                        className={`block rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-2.5 text-[12px] hover:border-[var(--color-border-strong)] ${drag === a.name ? "opacity-50" : ""}`}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-[var(--color-text)]">{a.applicant_name}</span>
                          <Rating fraction={a.applicant_rating} />
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--color-text-muted)]">{[a.custom_total_experience ? `${a.custom_total_experience} yrs` : null, Number(a.custom_notice_days) > 0 ? `${a.custom_notice_days}d notice` : null, a.source].filter(Boolean).join(" · ") || a.email_id}</p>
                        {ni && <p className="mt-1 flex items-center gap-1 text-[11px] text-[var(--color-amber)]"><CalendarClock size={11} /> {ni.interview_round} · {dmy(ni.scheduled_on)} {fmtTime(ni.from_time)}</p>}
                        {s.id === "Interview" && rounds.length > 0 && <p className="mt-1 text-[10.5px] text-[var(--color-text-faint)]">{cleared(a)}/{rounds.length} rounds cleared</p>}
                        {off && <p className="mt-1 text-[10.5px] text-[var(--color-text-faint)]">Offer: {offerStage(off)}</p>}
                        {off && <div className="mt-2 flex flex-wrap gap-1.5" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
                          {off.docstatus === 0 && ["Draft", "Rejected"].includes(offerStage(off)) && <Button size="sm" variant="secondary" onClick={() => sendForApproval(off)}>Send for Approval</Button>}
                          {offerStage(off) === "Pending Approval" && approver && <>
                            <Button size="sm" onClick={() => setModal({ kind: "decide", offer: off, approve: true })}>Approve</Button>
                            <Button size="sm" variant="secondary" onClick={() => setModal({ kind: "decide", offer: off, approve: false })}>Reject</Button>
                          </>}
                          {offerStage(off) === "Pending Approval" && !approver && <span className="text-[10.5px] text-[var(--color-text-faint)]">Awaiting HR Manager approval</span>}
                          {offerStage(off) === "Approved" && <Button size="sm" onClick={() => setModal({ kind: "send", offer: off })}>Send to Candidate</Button>}
                          {off.docstatus === 0 && <Button size="sm" variant="secondary" onClick={() => deleteOffer(a, off)}><Trash2 size={12} /> Delete Offer</Button>}
                        </div>}
                        {since != null && since > 0 && <p className={`mt-1 text-[10.5px] ${since > 14 ? "text-[var(--color-red-hover)]" : "text-[var(--color-text-faint)]"}`}>{since} day(s) in stage</p>}
                        {/* Each step of the pipeline is done from its card, in the same window the page uses. */}
                        <div className="mt-2 flex flex-wrap gap-1.5" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
                          {ni && <Button size="sm" variant="secondary" onClick={() => setModal({ kind: "decide", interview: ni, applicant: a })}>Record Result</Button>}
                          {s.id === "Selected" && !off && <Button size="sm" onClick={() => setModal({ kind: "offer", applicant: a })}>Make Offer</Button>}
                          {off && off.docstatus === 1 && offerStage(off) === "Sent" && <Button size="sm" variant="secondary" onClick={() => setModal({ kind: "response", offer: off })}>Record Response</Button>}
                          {off && off.docstatus === 1 && offerStage(off) === "Accepted" && <Button size="sm" onClick={() => setModal({ kind: "hire", offer: off, applicant: a })}>Hire</Button>}
                          {s.id === "Hired" && <Link to="/hr/onboarding" className="text-[11.5px] text-[var(--color-red-hover)] hover:underline" onClick={(e) => e.stopPropagation()}>Onboarding →</Link>}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </Async>
      {modal?.kind === "post" && <PostJobModal opening={o} onClose={() => setModal(null)} onChanged={opening.reload} />}
      {modal?.kind === "edit" && <OpeningModal opening={o} onClose={() => setModal(null)} onSaved={() => { setModal(null); opening.reload(); }} />}
      {modal?.kind === "add" && <PickCandidates opening={o} onClose={() => setModal(null)} onNew={() => setModal({ kind: "new" })} onDone={(text) => { setModal(null); reload(); notify({ tone: "success", title: "Candidates Added", message: text }); }} />}
      {modal?.kind === "new" && <CandidateModal openings={[o]} defaultOpening={o.name} lockOpening onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.kind === "move" && <MoveStageModal applicant={modal.applicant} to={modal.to} opening={o} onClose={() => setModal(null)} onSaved={() => { setModal(null); apps.reload(); }} />}
      {modal?.kind === "schedule" && <ScheduleModal applicant={modal.applicant} opening={o} onClose={() => setModal(null)} onSaved={() => { setModal(null); apps.reload(); extra.reload(); }} />}
      {modal?.kind === "offer" && <OfferModal applicant={modal.applicant} opening={o} onClose={() => setModal(null)} onSaved={(saved) => {
        apps.reload();
        extra.reload();
        if (lettersOn && saved?.name) setModal({ kind: "letter", offer: saved.name, applicant: modal.applicant, notice: `Offer drafted for ${modal.applicant.applicant_name}. Now prepare the offer letter - the details are already filled in.` });
        else setModal(null);
      }} />}
      {modal?.kind === "decide" && modal.interview && <DecideModal interview={modal.interview} applicant={modal.applicant} onClose={() => setModal(null)} onSaved={() => { setModal(null); extra.reload(); apps.reload(); }} />}
      {modal?.kind === "response" && <ResponseModal offer={modal.offer} onClose={() => setModal(null)} onSaved={() => { setModal(null); extra.reload(); apps.reload(); }} />}
      {modal?.kind === "hire" && <HireModal offer={modal.offer} onClose={() => setModal(null)} onSaved={(r) => { setModal(null); extra.reload(); apps.reload(); notify({ tone: "success", title: r?.employee ? `Employee ${r.employee.name} created.` : "Onboarding started." }); }} />}
      {modal?.kind === "decide" && !modal.interview && <ApproveModal offer={modal.offer} approve={modal.approve} onClose={() => setModal(null)} onSaved={async () => {
        const off = modal.offer;
        setModal(null);
        extra.reload();
        if (modal.approve && (await confirmDialog({ title: "Offer Approved", message: `Send ${off.applicant_name}'s offer to the candidate now?`, confirmLabel: "Send Now", cancelLabel: "Later" }))) setModal({ kind: "send", offer: { ...off, custom_approval_status: "Approved" } });
      }} />}
      {modal?.kind === "send" && <SendModal offer={modal.offer} onClose={() => setModal(null)} onSaved={(text) => { setModal(null); extra.reload(); notify({ tone: "success", title: text || "Offer sent." }); }} />}
      {modal?.kind === "letter" && <LetterModal offerName={modal.offer} notice={modal.notice} onClose={() => { setModal(null); reload(); extra.reload(); }} onSaved={(text) => { setModal(null); extra.reload(); notify({ tone: "success", title: text || "Offer letter saved." }); }} />}
    </div>
  );
}
