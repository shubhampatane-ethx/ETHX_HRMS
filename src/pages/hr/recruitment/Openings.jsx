// Job openings: approved vacancies that recruiters source candidates for, with role, skills, salary range, vacancies and
// interview rounds, and their status: Open, Filled (every vacancy has an accepted offer - ready to close) or Closed.
// Where the company uses Job Requisitions (an approval step, Admin › Modules & People) an opening is created only from
// an approved requisition; otherwise HR creates it directly.
// Job posting (careers page, job portals, agencies: share links, ready-to-paste post text, where it's been posted)
// and AI-written descriptions.
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Briefcase, Copy, ExternalLink, FileSearch, Globe, KanbanSquare, Megaphone, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../../components/ui/primitives";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel } from "../../../components/employee/EmployeeShell";
import { dmy, errMsg, getMyEmployee, isoDate, money, useAsync } from "../../../lib/employeePortal";
import { getClientScope } from "../../../lib/clientScope";
import { isStandardDesignation } from "../../../lib/designations";
import { commsError, generateJdWithAi, getCommsSettings, templateJd } from "../../../lib/comms";
import { useAuth } from "../../../context/AuthContext";
import { isDuplicateRound, listApplicants, listOffers, listOpenings, listRequisitions, listRounds, roundsOf, stageOf, vacanciesOf } from "../../../lib/recruitment";
import { useStep } from "../../../lib/steps";
import { enc, HiringTypeBadge, SetupHint } from "./shared";
import { HIRING_TYPES } from "../../../lib/recruitmentFlow";
import { EMPLOYMENT_TYPES, isWorkModeBranch, LEGACY_EMPLOYMENT_TYPES, WORK_MODES } from "../../../lib/recruitmentSetup";
import { alertDialog, confirmDialog } from "../../../components/ui/dialogs";
import { RoundModal } from "./Interviews";

export function useOpeningStats(openings) {
  return useAsync(async () => {
    const apps = await listApplicants();
    const accepted = await listOffers([["docstatus", "=", 1], ["status", "=", "Accepted"]]).catch(() => []);
    const acceptedApps = new Set(accepted.filter((o) => !["No-show", "Withdrawn"].includes(o.custom_joining_status)).map((o) => o.job_applicant));
    const m = {};
    apps.forEach((a) => {
      const k = a.job_title || "";
      const s = (m[k] ||= { total: 0, active: 0, accepted: 0, hired: 0 });
      s.total += 1;
      const st = stageOf(a);
      if (!["Rejected", "Withdrawn", "Hired"].includes(st)) s.active += 1;
      if (acceptedApps.has(a.name)) s.accepted += 1;
      if (st === "Hired") s.hired += 1;
    });
    return m;
  }, [openings?.length]);
}

export default function Openings() {
  const openings = useAsync(() => listOpenings(), []);
  const stats = useOpeningStats(openings.data);
  const [filter, setFilter] = useState("Open");
  const [modal, setModal] = useState(null);
  const [posting, setPosting] = useState(null);
  const requisitions = useStep("job_requisition");
  const statusOf = (o) => { if (o.status === "Closed") return "Closed"; const s = stats.data?.[o.name]; const v = vacanciesOf(o); return s && v && s.accepted >= v ? "Filled" : "Open"; };
  const FILTERS = [["Open", "Open"], ["Filled", "Filled"], ["Closed", "Closed"], ["all", "All"]];
  const count = (v) => (openings.data || []).filter((o) => v === "all" || statusOf(o) === v).length;
  const rows = (openings.data || []).filter((o) => filter === "all" || statusOf(o) === filter);

  async function toggle(o, field, value) {
    if (field === "status" && !(await confirmDialog(value === "Closed" ? `Close the opening ${o.job_title}? No new candidates can be added.` : `Reopen ${o.job_title}?`))) return;
    try {
      await frappe.updateDoc("Job Opening", o.name, { [field]: value });
      openings.reload();
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't update the opening.") });
    }
  }
  async function remove(o) {
    if (!(await confirmDialog(`Delete ${o.job_title}? This only works when no candidates are linked to it.`))) return;
    try {
      await frappe.deleteDoc("Job Opening", o.name);
      openings.reload();
    } catch (e) {
      alertDialog({ tone: "error", message: errMsg(e, "Couldn't delete this opening (it probably has candidates - close it instead).") });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader icon={Briefcase} title="Job Openings" subtitle="Approved vacancies recruiters are filling: publish them, source candidates and track each pipeline" actions={<Button onClick={() => setModal(requisitions ? { choose: true } : {})}><Plus size={14} /> New Opening</Button>} />
      <SetupHint />
      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">{FILTERS.map(([v, l]) => <button key={v} type="button" onClick={() => setFilter(v)} className={chipCls(filter === v)}>{l}<span className="ml-1.5 text-[var(--color-text-faint)]">{count(v)}</span></button>)}</div>
        <Async state={openings}>
          {() => <Grid rows={rows} empty="No openings here." columns={[
            { key: "job_title", label: "Opening", render: (o) => <span><Link to={`/hr/recruitment/openings/${enc(o.name)}`} className="hover:underline"><b className="font-medium">{o.job_title}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[o.designation, o.department, o.custom_work_mode, isWorkModeBranch(o.location) ? "" : o.location].filter(Boolean).join(" · ")}</span></Link>{o.job_requisition && <Link to="/hr/recruitment/requisitions" className="block text-[11px] text-[var(--color-text-faint)] hover:underline">From {o.job_requisition}</Link>}<span className="mt-1 block"><HiringTypeBadge rec={o} /></span></span> },
            { key: "vac", label: "Filled", render: (o) => { const s = stats.data?.[o.name]; const v = vacanciesOf(o); return <span>{s ? s.accepted : stats.data ? 0 : "…"} / {v || "—"}</span>; } },
            { key: "pipe", label: "Candidates", render: (o) => { const s = stats.data?.[o.name]; return s ? <span>{s.active} active<span className="block text-[11px] text-[var(--color-text-faint)]">{s.total} total</span></span> : "0"; } },
            { key: "rounds", label: "Rounds", render: (o) => roundsOf(o).length ? <span className="text-[11.5px]">{roundsOf(o).join(" → ")}</span> : <span className="text-[11px] text-[var(--color-amber)]">Not set</span> },
            { key: "salary", label: "Salary Range", render: (o) => (o.lower_range || o.upper_range ? `${money(o.lower_range, o.currency || "INR")} – ${money(o.upper_range, o.currency || "INR")}` : "—") },
            { key: "closes_on", label: "Closes", render: (o) => (o.status === "Closed" ? `Closed ${dmy(o.closed_on)}` : dmy(o.closes_on) || "—") },
            { key: "status", label: "Status", render: (o) => <span className="flex items-center gap-1.5"><OpeningStatus status={statusOf(o)} />{Number(o.publish) === 1 && <Globe size={12} className="text-[var(--color-green)]" title="On the Careers Page" />}</span> },
            { key: "_a", label: "", render: (o) => (
              <div className="flex justify-end gap-1 whitespace-nowrap">
                <Link to={`/hr/recruitment/openings/${enc(o.name)}`} title="Pipeline Board" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><KanbanSquare size={14} /></Link>
                {o.status === "Open" && <Link to={`/hr/recruitment/candidates?view=search&opening=${enc(o.name)}`} title="Match CVs to This Opening" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><FileSearch size={14} /></Link>}
                <button type="button" title="Edit" onClick={() => setModal({ opening: o })} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><Pencil size={14} /></button>
                {o.status === "Open" && <button type="button" title="Post Job" onClick={() => setPosting(o)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:!text-[var(--color-red-hover)]"><Megaphone size={14} /></button>}
                {Number(o.publish) === 1 && o.route && o.status === "Open" && <a href={`/${o.route}`} target="_blank" rel="noreferrer" title="Open on Careers Page" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><ExternalLink size={14} /></a>}
                <button type="button" onClick={() => toggle(o, "status", o.status === "Open" ? "Closed" : "Open")} className="rounded px-1.5 py-1 text-[11px] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)]">{o.status === "Open" ? "Close" : "Reopen"}</button>
                <button type="button" title="Delete" onClick={() => remove(o)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:!text-[var(--color-red-hover)]"><Trash2 size={14} /></button>
              </div>
            ) },
          ]} />}
        </Async>
      </Panel>
      {modal?.choose && <ChooseRequisition openings={openings.data || []} onClose={() => setModal(null)} onPick={(requisition) => setModal({ requisition })} />}
      {modal && !modal.choose && <OpeningModal opening={modal.opening} requisition={modal.requisition} onClose={() => setModal(null)} onSaved={() => { setModal(null); openings.reload(); }} />}
      {posting && <PostJobModal opening={posting} onClose={() => setPosting(null)} onChanged={openings.reload} />}
    </div>
  );
}

/** A new opening starts from an approved requisition that hasn't been opened yet. */
function ChooseRequisition({ openings, onClose, onPick }) {
  const opened = new Set(openings.map((o) => o.job_requisition).filter(Boolean));
  const reqs = useAsync(() => listRequisitions([["status", "=", "Open & Approved"]]).then((r) => r.filter((x) => !opened.has(x.name))), []);
  return (
    <Modal title="New Job Opening" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">A job opening is an approved vacancy. Choose the approved requisition it comes from - its position, department, vacancies, experience and budget are filled in for you.</p>
        <Async state={reqs}>
          {(rows) => rows.length === 0 ? (
            <Notice tone="info">No approved requisitions are waiting to be opened. Raise one under <Link to="/hr/recruitment/requisitions" className="font-medium underline">Job Requisitions</Link> and have an HR Manager approve it.</Notice>
          ) : (
            <div className="max-h-[22rem] overflow-y-auto rounded-lg border border-[var(--color-border)]">
              {rows.map((r) => (
                <button key={r.name} type="button" onClick={() => onPick(r)} className="flex w-full items-center justify-between gap-3 border-b border-[var(--color-border)] px-3 py-2.5 text-left last:border-0 hover:bg-[var(--color-surface-2)]">
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-[var(--color-text)]">{r.designation} × {r.no_of_positions}</span>
                    <span className="block truncate text-[11.5px] text-[var(--color-text-faint)]">{[r.name, r.department, r.custom_experience, r.requested_by_name && `requested by ${r.requested_by_name}`, r.expected_by && `needed by ${dmy(r.expected_by)}`].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-[12px] font-medium text-[var(--color-red-hover)]">Open →</span>
                </button>
              ))}
            </div>
          )}
        </Async>
        <div className="flex justify-end border-t border-[var(--color-border)] pt-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Modal>
  );
}

const TONE = { Open: "var(--color-green)", Filled: "#2563eb", Closed: "var(--color-text-muted)" };
const HINT = { Open: "Taking candidates", Filled: "Every vacancy has an accepted offer - close it when they join", Closed: "No new candidates" };
function OpeningStatus({ status }) {
  const c = TONE[status] || "var(--color-text-muted)";
  return <span title={HINT[status]} className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${c} 14%, transparent)`, color: c }}>{status}</span>;
}

/* --------------------------------- job posting --------------------------------- */

const BOARDS = ["Careers Page", "LinkedIn", "Naukri", "Indeed", "Foundit", "Instahire", "Internal Referral", "WhatsApp Groups"];
const parseBoards = (o) => { try { return JSON.parse(o.custom_job_boards || "[]"); } catch { return []; } };
const plain = (html) => String(html || "").replace(/<\/(p|div|li|h\d)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\n{3,}/g, "\n\n").trim();

/** Get an opening out: careers-page link, one-click shares, a post to paste into job boards, and where it's been posted. */
function PostJobModal({ opening, onClose, onChanged }) {
  const { user } = useAuth();
  const full = useAsync(() => frappe.getDoc("Job Opening", opening.name), [opening.name]);
  const [edited, setBoards] = useState(null); // null until HR ticks a board: then the saved list comes from the record
  const boards = edited ?? parseBoards(full.data || opening);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);
  const o = full.data || opening;
  const published = Number(o.publish) === 1 && o.route;
  const link = published ? `${window.location.origin}/${o.route}` : "";
  const salary = Number(o.publish_salary_range) === 1 && (o.lower_range || o.upper_range) ? `${money(o.lower_range, o.currency || "INR")} – ${money(o.upper_range, o.currency || "INR")} per ${String(o.salary_per || "year").toLowerCase()}` : "";
  const post = [
    `We're hiring: ${o.job_title}${o.company ? ` at ${o.company}` : ""}`,
    "",
    [o.location && `📍 ${o.location}`, o.employment_type && `💼 ${o.employment_type}`, o.custom_experience && `🧭 ${o.custom_experience} experience`, salary && `💰 ${salary}`].filter(Boolean).join("   "),
    o.custom_skills && `Key skills: ${o.custom_skills}`,
    "",
    plain(o.description),
    "",
    link ? `Apply here: ${link}` : "Interested? Send your CV to our HR team.",
  ].filter((l) => l !== false && l !== undefined && l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const shareText = `We're hiring: ${o.job_title}${o.location ? ` (${o.location})` : ""}. ${link ? `Apply: ${link}` : ""}`.trim();

  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); setMsg({ ok: true, text: `${what} copied.` }); } catch { setMsg({ ok: false, text: "Couldn't copy - select the text and copy it manually." }); }
  }

  async function publish() {
    setBusy("publish");
    setMsg(null);
    try {
      await frappe.updateDoc("Job Opening", o.name, { publish: 1 });
      await full.reload();
      onChanged();
      setMsg({ ok: true, text: "Published on the careers page." });
    } catch (x) {
      setMsg({ ok: false, text: errMsg(x, "Couldn't publish the opening.") });
    }
    setBusy("");
  }

  async function toggleBoard(board) {
    const next = boards.some((b) => b.board === board) ? boards.filter((b) => b.board !== board) : [...boards, { board, on: isoDate(), by: user?.email || "" }];
    setBoards(next);
    try {
      await frappe.updateDoc("Job Opening", o.name, { custom_job_boards: JSON.stringify(next) });
      onChanged();
    } catch (x) {
      setBoards(boards);
      setMsg({ ok: false, text: /custom_job_boards/.test(String(x?.response?.data?.exception || "")) ? "Tracking job boards isn't set up on the server yet - it's added the next time the Administrator signs in." : errMsg(x, "Couldn't save where it was posted.") });
    }
  }

  const share = [
    ["LinkedIn", link && `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`],
    ["WhatsApp", `https://wa.me/?text=${encodeURIComponent(shareText)}`],
    ["X", `https://x.com/intent/post?text=${encodeURIComponent(shareText)}`],
    ["Email", `mailto:?subject=${encodeURIComponent(`Job opening: ${o.job_title}`)}&body=${encodeURIComponent(post)}`],
  ].filter(([, url]) => url);

  return (
    <Modal title={`Post Job · ${o.job_title}`} onClose={onClose} wide="xl">
      <div className="grid grid-cols-1 gap-5 text-[13px] lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <div className="rounded-lg border border-[var(--color-border)] p-3">
            <p className="mb-2 font-medium text-[var(--color-text)]">Careers Page</p>
            {published ? (
              <>
                <div className="flex gap-2"><input readOnly className={`${inputCls} !text-[12px]`} value={link} onFocus={(e) => e.target.select()} /><Button type="button" variant="secondary" onClick={() => copy(link, "Link")}><Copy size={13} /></Button></div>
                <a href={link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[12px] text-[var(--color-red-hover)] hover:underline"><ExternalLink size={12} /> Open the public page</a>
                <p className="mt-1 text-[11px] text-[var(--color-text-faint)]">Candidates apply there with their CV; applications appear under Candidates with source Careers Page.</p>
              </>
            ) : (
              <>
                <p className="mb-2 text-[12px] text-[var(--color-text-muted)]">Not published yet. Publishing gives the job a public page with an application form.</p>
                <Button type="button" disabled={busy === "publish"} onClick={publish}><Globe size={14} /> {busy === "publish" ? "Publishing…" : "Publish on Careers Page"}</Button>
              </>
            )}
          </div>
          <div className="rounded-lg border border-[var(--color-border)] p-3">
            <p className="mb-2 font-medium text-[var(--color-text)]">Share</p>
            <div className="flex flex-wrap gap-2">{share.map(([name, url]) => <a key={name} href={url} target="_blank" rel="noreferrer"><Button type="button" variant="secondary">{name}</Button></a>)}</div>
            {!link && <p className="mt-2 text-[11px] text-[var(--color-text-faint)]">Publish on the careers page to share a link candidates can apply through (LinkedIn needs it).</p>}
          </div>
          <div className="rounded-lg border border-[var(--color-border)] p-3">
            <p className="mb-1 font-medium text-[var(--color-text)]">Posted On</p>
            <p className="mb-2 text-[11px] text-[var(--color-text-faint)]">Tick each job board once you've posted it there, so the team knows where it's live.</p>
            <div className="grid grid-cols-2 gap-1.5">
              {BOARDS.map((b) => { const hit = boards.find((x) => x.board === b); return (
                <label key={b} className="flex items-start gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" className="mt-0.5" checked={Boolean(hit)} onChange={() => toggleBoard(b)} /><span>{b}{hit && <span className="block text-[10.5px] text-[var(--color-text-faint)]">{dmy(hit.on)}</span>}</span></label>
              ); })}
            </div>
          </div>
        </div>
        <div className="space-y-2 lg:col-span-3">
          <div className="flex items-center justify-between"><p className="font-medium text-[var(--color-text)]">Job Post</p><Button type="button" variant="secondary" onClick={() => copy(post, "Job post")}><Copy size={13} /> Copy</Button></div>
          <p className="text-[11px] text-[var(--color-text-faint)]">Ready to paste into Naukri, Indeed, LinkedIn Jobs or a WhatsApp group. Edit the opening to change the description.</p>
          <Async state={full}>{() => <textarea readOnly rows={18} className={`${inputCls} !text-[12.5px]`} value={post} />}</Async>
        </div>
      </div>
      {msg && <div className="mt-4"><Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice></div>}
    </Modal>
  );
}

/** Ordered list of interview rounds for an opening: add, remove, reorder. */
export function RoundsPicker({ value, onChange, designation }) {
  const rounds = useAsync(listRounds, []);
  // New and edited rounds open on top of the opening form, so nothing typed there is lost.
  const [roundModal, setRoundModal] = useState(null);
  async function roundSaved(roundName) {
    const editing = roundModal?.round;
    setRoundModal(null);
    const list = await listRounds().catch(() => null);
    rounds.reload();
    if (editing || !list) return;
    const made = list.find((r) => r.round_name === roundName || r.name === roundName);
    if (made && !value.includes(made.name)) onChange([...value, made.name]);
  }
  const options = useMemo(() => (rounds.data || []).filter((r) => !value.includes(r.name) && !isDuplicateRound(r.round_name) && (!r.designation || !designation || r.designation === designation)), [rounds.data, value, designation]);
  const move = (i, d) => { const v = [...value]; [v[i], v[i + d]] = [v[i + d], v[i]]; onChange(v); };
  return (
    <div className="space-y-2">
      {value.length === 0 && <p className="text-[12px] text-[var(--color-text-muted)]">No rounds yet - offers can then be sent without interview checks.</p>}
      <ol className="space-y-1">
        {value.map((r, i) => (
          <li key={r} className="flex items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--color-text)]">
            <span className="w-5 text-[11px] text-[var(--color-text-faint)]">{i + 1}.</span>
            <span className="flex-1">{r}{(() => { const d = (rounds.data || []).find((x) => x.name === r); return d?.skills?.length ? <span className="ml-2 text-[11px] text-[var(--color-text-faint)]">{d.skills.join(", ")}</span> : null; })()}</span>
            {(() => { const d = (rounds.data || []).find((x) => x.name === r); return d ? <button type="button" title="Edit Round" onClick={() => setRoundModal({ round: d })} className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><Pencil size={13} /></button> : null; })()}
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="text-[var(--color-text-muted)] disabled:opacity-30"><ArrowUp size={13} /></button>
            <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="text-[var(--color-text-muted)] disabled:opacity-30"><ArrowDown size={13} /></button>
            <button type="button" onClick={() => onChange(value.filter((x) => x !== r))} className="text-[var(--color-text-muted)] hover:text-[var(--color-red-hover)]"><X size={13} /></button>
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2">
        <select className={`${inputCls} !w-auto`} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">+ Add a round…</option>
          {options.map((r) => <option key={r.name} value={r.name}>{r.round_name}{r.designation ? ` (${r.designation})` : ""}</option>)}
        </select>
        <button type="button" onClick={() => setRoundModal({})} className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-red-hover)] hover:underline"><Plus size={13} /> New Round</button>
      </div>
      {roundModal && createPortal(<div onSubmit={(e) => e.stopPropagation()}><RoundModal round={roundModal.round} onClose={() => setRoundModal(null)} onSaved={roundSaved} /></div>, document.body)}
    </div>
  );
}

export function OpeningModal({ opening, requisition, onClose, onSaved }) {
  // A new opening made from an approved requisition starts with what the requisition asked for.
  const r = !opening && requisition ? requisition : null;
  const o = opening || (r ? {
    job_title: r.designation, designation: r.designation, department: r.department, company: r.company, vacancies: r.no_of_positions, closes_on: r.expected_by, upper_range: r.expected_compensation || "",
    custom_skills: r.custom_key_skills, custom_experience: r.custom_experience, custom_hiring_type: r.custom_hiring_type, custom_client: r.custom_client, publish: r.custom_hiring_type?.startsWith("External") ? 0 : 1,
  } : {});
  const linkedReq = r?.name || o.job_requisition || "";
  const roundsFirst = useStep("interview_rounds");
  const { user } = useAuth();
  // Designations are typed (there are many); existing ones are suggested and a new one is added on save.
  const designations = useAsync(() => frappe.getList("Designation", { fields: ["name"], limit: 0 }).then((r) => r.map((d) => d.name)).catch(() => []), []);
  // External (client) openings don't ask for a company or department; the opening is kept under the HR user's company.
  const homeCompany = useAsync(async () => getClientScope() || (await getMyEmployee(user.email).catch(() => null))?.company || (await frappe.getList("Company", { fields: ["name"], limit: 1 }).catch(() => []))[0]?.name || "", [user.email]);
  const [f, setF] = useState({
    job_title: o.job_title || "", designation: o.designation || "", department: o.department || "", company: o.company || "", location: isWorkModeBranch(o.location) ? "" : o.location || "", employment_type: LEGACY_EMPLOYMENT_TYPES[o.employment_type] || o.employment_type || "",
    custom_work_mode: o.custom_work_mode || (/remote|work from home|wfh/i.test(o.location || "") ? "Remote" : /hybrid/i.test(o.location || "") ? "Hybrid" : ""),
    vacancies: o.vacancies || o.planned_vacancies || 1, closes_on: o.closes_on || "", currency: o.currency || "INR", lower_range: o.lower_range || "", upper_range: o.upper_range || "", salary_per: o.salary_per || "Year",
    publish_salary_range: Number(o.publish_salary_range) === 1, publish: Number(o.publish) === 1, custom_skills: o.custom_skills || "", custom_experience: o.custom_experience || "", description: "", rounds: roundsOf(o),
    custom_hiring_type: o.custom_hiring_type || "Internal - ETHX", custom_client: o.custom_client || "", custom_recruiter: o.custom_recruiter || "",
  });
  const full = useAsync(() => (o.name ? frappe.getDoc("Job Opening", o.name) : r ? frappe.getDoc("Job Requisition", r.name).then((d) => ({ description: d?.description || "" })).catch(() => null) : Promise.resolve(null)), [o.name, r?.name]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const desc = f.description || (full.data?.description || "").replace(/<[^>]+>/g, "\n").replace(/\n{2,}/g, "\n").trim();
  const ai = useAsync(() => getCommsSettings().then((s) => Boolean(s && Number(s.ai_enabled))).catch(() => false), []);
  const [notes, setNotes] = useState("");
  const [writing, setWriting] = useState(false);
  const [jdMsg, setJdMsg] = useState(null);

  // A description from the form's title, skills, experience, location and type (plus any notes): Claude when the
  // Administrator has switched AI on, otherwise a structured template draft. HR reviews it before saving.
  async function writeDescription() {
    setJdMsg(null);
    if (!f.job_title.trim() && !f.custom_skills.trim()) return setJdMsg({ ok: false, text: "Fill in the job title and key skills first." });
    if (desc && !(await confirmDialog({ title: "Replace the Description?", message: "The current job description will be replaced with a new draft.", confirmLabel: "Replace" }))) return;
    const details = { title: f.job_title, designation: f.designation, company: f.company, department: f.department, location: [f.location, f.custom_work_mode].filter(Boolean).join(" · "), work_mode: f.custom_work_mode, employment_type: f.employment_type, experience: f.custom_experience, keywords: f.custom_skills, notes,
      salary: f.publish_salary_range && (f.lower_range || f.upper_range) ? `${f.lower_range}–${f.upper_range} ${f.currency} per ${f.salary_per}` : "" };
    if (!ai.data) {
      setF((v) => ({ ...v, description: templateJd(details) }));
      return setJdMsg({ ok: true, text: "Draft written from your keywords - edit it before saving. (AI writing can be switched on by the Administrator in Admin › Communication.)" });
    }
    setWriting(true);
    try {
      const r = await generateJdWithAi(details);
      setF((v) => ({ ...v, description: r.text }));
      setJdMsg({ ok: true, text: "Written by AI - review and edit it before saving." });
    } catch (x) {
      setJdMsg({ ok: false, text: commsError(x, errMsg, "The AI couldn't write the description.") });
    }
    setWriting(false);
  }

  const external = f.custom_hiring_type.startsWith("External");

  /** The typed designation as an existing one (ignoring case and spaces), or added as a new designation. */
  async function designationFor(typed) {
    const t = typed.trim().replace(/\s+/g, " ");
    const found = (designations.data || []).find((d) => d.toLowerCase() === t.toLowerCase());
    if (found) return found;
    try {
      await frappe.createDoc("Designation", { designation_name: t });
    } catch (x) {
      throw new Error(`Couldn't add the new designation "${t}": ${errMsg(x, "permission denied")}`);
    }
    return t;
  }

  async function submit(e) {
    e.preventDefault();
    if (f.lower_range && f.upper_range && Number(f.upper_range) < Number(f.lower_range)) return setErr("The upper salary can't be below the lower one.");
    const company = external ? f.company || homeCompany.data : f.company;
    if (!f.designation.trim()) return setErr("Type the designation.");
    if (!company) return setErr(external ? "Couldn't work out which company to keep this opening under. Link your login to your employee record, or switch the hiring type to Internal and pick the company." : "Choose the company.");
    setBusy(true);
    setErr("");
    try {
      const designation = await designationFor(f.designation);
      const doc = {
        job_title: f.job_title.trim(), designation, department: external ? null : f.department || null, company, location: f.custom_work_mode === "Remote" ? null : f.location || null, custom_work_mode: f.custom_work_mode || null, employment_type: f.employment_type || null,
        vacancies: Number(f.vacancies) || 0, closes_on: f.closes_on || null, currency: f.currency || null, lower_range: Number(f.lower_range) || 0, upper_range: Number(f.upper_range) || 0, salary_per: f.salary_per,
        publish_salary_range: f.publish_salary_range ? 1 : 0, publish: f.publish ? 1 : 0, custom_skills: f.custom_skills || null, custom_experience: f.custom_experience || null,
        custom_interview_rounds: JSON.stringify(f.rounds), custom_hiring_type: f.custom_hiring_type, custom_client: f.custom_hiring_type.startsWith("External") ? f.custom_client.trim() || null : null, custom_recruiter: f.custom_recruiter || null, description: desc ? desc.split("\n").map((l) => `<p>${l.replace(/</g, "&lt;")}</p>`).join("") : undefined,
      };
      if (!o.name) { doc.status = "Open"; if (linkedReq) doc.job_requisition = linkedReq; }
      // Until setup has added the standard employment types, add the one chosen (ignored if it exists or isn't allowed).
      if (doc.employment_type) await frappe.getList("Employment Type", { filters: [["name", "=", doc.employment_type]], fields: ["name"], limit: 1 }).then((r) => (r.length ? null : frappe.createDoc("Employment Type", { employee_type_name: doc.employment_type }))).catch(() => null);
      if (o.name) await frappe.updateDoc("Job Opening", o.name, doc);
      else await frappe.createDoc("Job Opening", doc);
      onSaved();
    } catch (x) {
      setErr(x instanceof Error && !x.response ? x.message : errMsg(x, "Couldn't save the opening."));
      setBusy(false);
    }
  }

  return (
    <Modal title={o.name ? `Edit ${o.job_title}` : "New Job Opening"} onClose={onClose} wide="xl">
      <form onSubmit={submit} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {linkedReq && <div className="lg:col-span-2"><Notice tone="info">{r ? `From approved requisition ${r.name}${r.requested_by_name ? ` (requested by ${r.requested_by_name})` : ""}. Position, vacancies, experience and budget come from the request - adjust them if needed.` : `From job requisition ${linkedReq}.`}</Notice></div>}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hiring Type"><select className={inputCls} value={f.custom_hiring_type} onChange={set("custom_hiring_type")}>{HIRING_TYPES.map((h) => <option key={h}>{h}</option>)}</select></Field>
            {f.custom_hiring_type.startsWith("External") ? <Field label="Client"><input required className={inputCls} value={f.custom_client} onChange={set("custom_client")} /></Field> : <span />}
          </div>
          <Field label="Job Title"><input required className={inputCls} value={f.job_title} onChange={set("job_title")} /></Field>
          <LinkField label="Recruiter" linkDoctype="User" titleField="full_name" value={f.custom_recruiter} onChange={(v) => setF({ ...f, custom_recruiter: v })} frappe={frappe} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Designation">
              <input required className={inputCls} list="opening-designations" value={f.designation} onChange={set("designation")} placeholder="e.g. Oracle Fusion Finance Consultant" />
              <datalist id="opening-designations">{(designations.data || []).filter(isStandardDesignation).map((d) => <option key={d} value={d} />)}</datalist>
            </Field>
            {!external && <LinkField label="Department" linkDoctype="Department" value={f.department} onChange={(v) => setF({ ...f, department: v })} frappe={frappe} />}
            {!external && <LinkField label="Company" linkDoctype="Company" value={f.company} onChange={(v) => setF({ ...f, company: v })} required frappe={frappe} />}
            <Field label="Work Mode"><select required className={inputCls} value={f.custom_work_mode} onChange={set("custom_work_mode")}><option value="">Choose…</option>{WORK_MODES.map((m) => <option key={m}>{m}</option>)}</select></Field>
            {f.custom_work_mode === "Remote" ? <span /> : <LinkField label="Office Location" linkDoctype="Branch" value={f.location} onChange={(v) => setF({ ...f, location: v })} filters={[["name", "not in", ["Remote", "Work From Home", "WFH", "Hybrid", "Onsite"]]]} frappe={frappe} />}
            <Field label="Employment Type"><select required className={inputCls} value={f.employment_type} onChange={set("employment_type")}><option value="">Choose…</option>{[...EMPLOYMENT_TYPES, ...(f.employment_type && !EMPLOYMENT_TYPES.includes(f.employment_type) ? [f.employment_type] : [])].map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Vacancies"><input type="number" min="1" className={inputCls} value={f.vacancies} onChange={set("vacancies")} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Experience"><input className={inputCls} value={f.custom_experience} onChange={set("custom_experience")} placeholder="e.g. 4–7 years" /></Field>
            <DateField label="Applications Close On" value={f.closes_on} onChange={(v) => setF({ ...f, closes_on: v })} />
          </div>
          <Field label="Key Skills" hint="Comma separated"><input className={inputCls} value={f.custom_skills} onChange={set("custom_skills")} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Salary From"><input type="number" min="0" className={inputCls} value={f.lower_range} onChange={set("lower_range")} /></Field>
            <Field label="Salary To"><input type="number" min="0" className={inputCls} value={f.upper_range} onChange={set("upper_range")} /></Field>
            <Field label="Per"><select className={inputCls} value={f.salary_per} onChange={set("salary_per")}><option>Year</option><option>Month</option></select></Field>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={f.publish} onChange={(e) => setF({ ...f, publish: e.target.checked })} /> Publish on the careers page</label>
          <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={f.publish_salary_range} onChange={(e) => setF({ ...f, publish_salary_range: e.target.checked })} /> Show the salary range publicly</label>
        </div>
        <div className="space-y-3">
          <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[12rem] flex-1"><Field label="Notes for the Description (Optional)"><input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. client-facing, night shift, travel 20%" /></Field></div>
              <Button type="button" variant="secondary" disabled={writing || ai.loading} onClick={writeDescription}><Sparkles size={14} /> {writing ? "Writing…" : ai.data ? "Generate With AI" : "Generate Draft"}</Button>
            </div>
            <p className="text-[11px] text-[var(--color-text-faint)]">Uses the job title, key skills, experience, location and employment type above.</p>
            {jdMsg && <Notice tone={jdMsg.ok ? "info" : "error"}>{jdMsg.text}</Notice>}
          </div>
          <Field label="Job Description"><textarea rows={12} className={inputCls} value={desc} onChange={set("description")} placeholder="Responsibilities, must-haves, nice-to-haves…" /></Field>
          <div>
            <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">Interview Rounds, in Order</span>
            <RoundsPicker value={f.rounds} onChange={(rounds) => setF({ ...f, rounds })} designation={f.designation} />
          </div>
          <p className="text-[11px] text-[var(--color-text-faint)]">{roundsFirst ? "Rounds are tracked per candidate; an offer can be sent only after every round is cleared." : "Rounds are tracked per candidate; an offer can still be released without them (the offer notes which were skipped)."} Use Post Job on the openings list to share it and track where it is posted.</p>
        </div>
        {err && <div className="lg:col-span-2"><Notice>{err}</Notice></div>}
        <div className="flex justify-end gap-2 lg:col-span-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : o.name ? "Save" : "Create Opening"}</Button></div>
      </form>
    </Modal>
  );
}
