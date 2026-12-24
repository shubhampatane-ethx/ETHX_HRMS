// Recruitment UI pieces used by several screens: stage badge, stars, candidate form, stage moves,
// interview scheduling / decision, offers and hiring.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarPlus, Paperclip, Star } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, DateField, LinkField } from "../../../components/ui/primitives";
import { Field, inputCls, Modal, Notice } from "../../../components/employee/EmployeeShell";
import { dmy, errMsg, isoDate, nowStamp, useAsync, isWeekendDay, noWeekend, weekendMsg, nextWorkday } from "../../../lib/employeePortal";
import {
  addComment, ALL_STAGES, attachedFiles, listApplicants, listOpenings, offerTemplates, stageLabel, createEmployee, decideInterview, downloadIcs, emailDocument, employeeForApplicant, employeeForEmail, feedbackFor, findSamePerson, recordInternalMove,
  fmtTime, interviewClashes, interviewersOf, isoPlus, listRounds, listUsers, moveStage, notifyInterview, onboardingForApplicant, onboardingTemplates, prepareInterviewers,
  recordJoining, recordResponse, regretEmail, roundsOf, roundsStatus, saveOffer, saveRound, scheduleInterview, stageOf, STAGE_TONE, startOnboarding, toStars, isDuplicateRound, STANDARD_ROUNDS,
} from "../../../lib/recruitment";
import { recruitmentReady } from "../../../lib/recruitmentSetup";
import { hiringTypeLabel, isExternal, PATH_TONE } from "../../../lib/recruitmentFlow";
import { useAuth } from "../../../context/AuthContext";
import { useStep } from "../../../lib/steps";

export const enc = encodeURIComponent;
export const candidateUrl = (name) => `/hr/recruitment/candidates/${enc(name)}`;

/* ------------------------------- small bits ------------------------------- */
/** Internal · ETHX (red) or External · Client (blue), as on the process flowchart. */
export function HiringTypeBadge({ rec, client = true }) {
  const ext = isExternal(rec);
  const tone = ext ? PATH_TONE.external : PATH_TONE.internal;
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: ext ? "#4f8cff" : "var(--color-red-hover)" }}>{hiringTypeLabel(rec)}{client && ext && rec.custom_client ? ` · ${rec.custom_client}` : ""}</span>;
}


export function StageBadge({ stage }) {
  const tone = STAGE_TONE[stage] || "var(--color-text-muted)";
  return <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `color-mix(in srgb, ${tone} 16%, transparent)`, color: tone }}>{stageLabel(stage)}</span>;
}

export function Stars({ value, onChange, size = 14 }) {
  const v = Number(value) || 0;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${v} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)} className={onChange ? "cursor-pointer" : "cursor-default"} title={onChange ? `${n} of 5` : undefined}>
          <Star size={size} className={n <= Math.round(v) ? "fill-[var(--color-amber)] text-[var(--color-amber)]" : "text-[var(--color-text-faint)]"} />
        </button>
      ))}
    </span>
  );
}

export function Rating({ fraction }) {
  const s = toStars(fraction);
  return s == null || s === 0 ? <span className="text-[var(--color-text-faint)]">—</span> : <span className="inline-flex items-center gap-1"><Stars value={s} size={12} /><span className="text-[11px] text-[var(--color-text-muted)]">{s}</span></span>;
}

/** Shown when the Administrator hasn't run the one-time recruitment setup yet. */
export function SetupHint() {
  const ready = useAsync(recruitmentReady, []);
  const { user } = useAuth();
  if (ready.loading || ready.data) return null;
  return (
    <Notice>
      Recruitment isn't fully set up yet (pipeline stages, CTC, offer approval and retention fields are missing).{" "}
      {user?.email === "Administrator" ? <Link to="/admin/roles" className="underline">See what's missing</Link> : "It's set up automatically the next time the Administrator signs in."}
    </Notice>
  );
}

export function Row({ children }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}

function Buttons({ onClose, busy, label, busyLabel = "Saving…", disabled }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      <Button type="submit" disabled={busy || disabled}>{busy ? busyLabel : label}</Button>
    </div>
  );
}

/** Wraps an async submit with busy/error state. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn, fallback) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (x) {
      setErr(x?.friendly || errMsg(x, fallback));
      setBusy(false);
    }
  };
  return { busy, err, setErr, run };
}

/* -------------------------------- candidate -------------------------------- */

/** Add or edit a candidate. New candidates are checked for duplicates by email and phone. */
/** `lockOpening`: added from an opening's own page, so they go into that opening only. */
export function CandidateModal({ applicant, openings, defaultOpening, lockOpening = false, onClose, onSaved }) {
  const edit = Boolean(applicant);
  const a = applicant || {};
  const [f, setF] = useState({
    applicant_name: a.applicant_name || "", email_id: a.email_id || "", phone_number: a.phone_number || "", job_title: a.job_title || defaultOpening || "",
    source: a.source || "", source_name: a.source_name || "", custom_current_company: a.custom_current_company || "", custom_total_experience: a.custom_total_experience ?? "",
    custom_notice_days: a.custom_notice_days ?? "", custom_location: a.custom_location || "", custom_skills: a.custom_skills || "", custom_current_ctc: a.custom_current_ctc ?? "",
    custom_expected_ctc: a.custom_expected_ctc ?? "", resume_link: a.resume_link || "", cover_letter: a.cover_letter || "", consent: Boolean(a.custom_consent),
  });
  // A new candidate can go into several openings at once: one application each.
  const [picked, setPicked] = useState(defaultOpening ? [defaultOpening] : []);
  const [file, setFile] = useState(null);
  const [dupes, setDupes] = useState(null);
  const { busy, err, setErr, run } = useSubmit();
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const openOnes = (openings || []).filter((o) => o.status === "Open" || o.name === f.job_title);

  async function checkDupes() {
    if (edit || (!f.email_id && !f.phone_number)) return setDupes(null);
    try { setDupes(await findSamePerson({ email: f.email_id, phone: f.phone_number })); } catch { setDupes(null); }
  }

  function submit(e) {
    e.preventDefault();
    if (!edit && !f.consent) return setErr("Record the candidate's consent to process their data before adding them.");
    const sameOpening = (dupes || []).find((d) => d.job_title && picked.includes(d.job_title));
    if (!edit && sameOpening) return setErr(`${sameOpening.applicant_name} has already applied for ${openOnes.find((o) => o.name === sameOpening.job_title)?.job_title || "this opening"}. Untick it.`);
    run(async () => {
      const targets = edit ? [f.job_title] : picked.length ? picked : [""];
      const opening = openOnes.find((o) => o.name === targets[0]);
      const num = (v) => (v === "" || v == null ? null : Number(v));
      const doc = {
        applicant_name: f.applicant_name.trim(), email_id: f.email_id.trim(), phone_number: f.phone_number.trim() || null, job_title: targets[0] || null,
        designation: opening?.designation || a.designation || null, source: f.source || null, source_name: f.source === "Employee Referral" ? f.source_name || null : null,
        custom_current_company: f.custom_current_company || null, custom_total_experience: num(f.custom_total_experience), custom_notice_days: num(f.custom_notice_days),
        custom_location: f.custom_location || null, custom_skills: f.custom_skills || null, custom_current_ctc: num(f.custom_current_ctc), custom_expected_ctc: num(f.custom_expected_ctc),
        resume_link: f.resume_link || null, cover_letter: f.cover_letter || null,
      };
      if (!edit) Object.assign(doc, { status: "Open", custom_ethx_stage: "Applied", custom_stage_since: nowStamp(), custom_consent: 1, custom_consent_on: nowStamp() });
      else if (f.consent && !a.custom_consent) Object.assign(doc, { custom_consent: 1, custom_consent_on: nowStamp() });
      const saved = edit ? await frappe.updateDoc("Job Applicant", a.name, doc) : await frappe.createDoc("Job Applicant", doc);
      let cv = null;
      if (file) {
        const up = await frappe.uploadFile(file, { doctype: "Job Applicant", docname: saved.name, isPrivate: true });
        cv = up.file_url;
        await frappe.updateDoc("Job Applicant", saved.name, { resume_attachment: cv });
      }
      // The same person's application for each further opening ticked.
      for (const t of targets.slice(1)) {
        const o = openOnes.find((x) => x.name === t);
        await frappe.createDoc("Job Applicant", { ...doc, job_title: t, designation: o?.designation || null, ...(cv ? { resume_attachment: cv } : {}) });
      }
      onSaved(saved);
    }, "Couldn't save the candidate.");
  }

  return (
    <Modal title={edit ? `Edit ${a.applicant_name}` : "Add Candidate"} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <Row>
          <Field label="Full Name"><input required className={inputCls} value={f.applicant_name} onChange={set("applicant_name")} /></Field>
          {lockOpening && !edit ? (
            <Field label="Opening"><input readOnly className={`${inputCls} opacity-80`} value={openOnes.find((o) => o.name === defaultOpening)?.job_title || defaultOpening} /></Field>
          ) : edit ? (
            <Field label="Opening">
              <select className={inputCls} value={f.job_title} onChange={set("job_title")}>
                <option value="">General / talent pool</option>
                {openOnes.map((o) => <option key={o.name} value={o.name}>{o.job_title}{o.department ? ` · ${o.department}` : ""}</option>)}
              </select>
            </Field>
          ) : (
            <OpeningPicker hint={picked.length > 1 ? `${picked.length} openings: one application each.` : "Tick one or more. None ticked adds them to the talent pool."} openings={openOnes} value={picked} onChange={setPicked} />
          )}
          <Field label="Email"><input required type="email" className={inputCls} value={f.email_id} onChange={set("email_id")} onBlur={checkDupes} disabled={edit} /></Field>
          <Field label="Phone"><input className={inputCls} value={f.phone_number} onChange={set("phone_number")} onBlur={checkDupes} /></Field>
        </Row>
        {dupes?.length > 0 && (
          <Notice tone="info">
            <AlertTriangle size={12} className="mr-1 inline" /> Same person found: {dupes.map((d) => <span key={d.name} className="mr-2"><Link className="underline" to={candidateUrl(d.name)} target="_blank">{d.applicant_name}</Link> ({d.job_title || "no opening"} · {stageOf(d)})</span>)}
            A new application for a different opening is fine; the same opening is blocked.
          </Notice>
        )}
        <Row>
          <Field label="Source">
            <select className={inputCls} value={f.source} onChange={set("source")}>
              <option value="">—</option>
              {["Careers Page", "LinkedIn", "Naukri", "Employee Referral", "Agency", "Walk In", "Campaign"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          {f.source === "Employee Referral" ? <LinkField label="Referred by (Employee)" linkDoctype="Employee" value={f.source_name} onChange={(v) => setF({ ...f, source_name: v })} frappe={frappe} /> : <Field label="Current Company"><input className={inputCls} value={f.custom_current_company} onChange={set("custom_current_company")} /></Field>}
        </Row>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Experience (Yrs)"><input type="number" min="0" step="0.5" className={inputCls} value={f.custom_total_experience} onChange={set("custom_total_experience")} /></Field>
          <Field label="Notice (Days)"><input type="number" min="0" className={inputCls} value={f.custom_notice_days} onChange={set("custom_notice_days")} /></Field>
          <Field label="Current CTC (₹/Yr)"><input type="number" min="0" className={inputCls} value={f.custom_current_ctc} onChange={set("custom_current_ctc")} /></Field>
          <Field label="Expected CTC (₹/Yr)"><input type="number" min="0" className={inputCls} value={f.custom_expected_ctc} onChange={set("custom_expected_ctc")} /></Field>
        </div>
        <Row>
          <Field label="Current Location"><input className={inputCls} value={f.custom_location} onChange={set("custom_location")} /></Field>
          <Field label="Key Skills" hint="Comma separated"><input className={inputCls} value={f.custom_skills} onChange={set("custom_skills")} placeholder="Oracle Fusion, SQL, OIC" /></Field>
        </Row>
        <Row>
          <Field label={a.resume_attachment ? "Replace CV" : "CV (PDF / Word)"}><input type="file" accept=".pdf,.doc,.docx" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
          <Field label="Or CV / Profile Link"><input className={inputCls} value={f.resume_link} onChange={set("resume_link")} placeholder="https://" /></Field>
        </Row>
        <Field label="Cover Note (Optional)"><textarea rows={2} className={inputCls} value={f.cover_letter} onChange={set("cover_letter")} /></Field>
        {(!edit || !a.custom_consent) && (
          <label className="flex items-start gap-2 text-[12px] text-[var(--color-text-muted)]">
            <input type="checkbox" className="mt-0.5" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} />
            The candidate has consented to ETHX processing their personal data for recruitment (DPDP Act 2023). Data is kept for 12 months after the process ends, then anonymised.
          </label>
        )}
        {err && <Notice>{err}</Notice>}
        <Buttons onClose={onClose} busy={busy} label={edit ? "Save" : picked.length > 1 ? `Add to ${picked.length} Openings` : "Add Candidate"} />
      </form>
    </Modal>
  );
}

/* ----------------------------- add to openings ----------------------------- */

// One person can be in several openings: each opening gets its own Job Applicant record (the pipeline is per
// application), so adding someone already in another opening creates a new application with the same details.
const COPY_FIELDS = ["applicant_name", "email_id", "phone_number", "source", "source_name", "resume_attachment", "resume_link", "custom_current_company", "custom_total_experience", "custom_notice_days", "custom_location", "custom_skills", "custom_current_ctc", "custom_expected_ctc",
  "custom_current_title", "custom_target_title", "custom_relevant_experience", "custom_preferred_locations", "custom_work_mode", "custom_cv_updated_on", "custom_cv_hash", "custom_cv_text", "custom_consent", "custom_consent_on", "cover_letter"];

/** Openings as a tick list, for putting one candidate into several openings at once. Not inside a <label>. */
export function OpeningPicker({ label = "Openings", hint, openings, value, onChange, disabled = [] }) {
  const toggle = (name) => onChange(value.includes(name) ? value.filter((x) => x !== name) : [...value, name]);
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{label}</span>
      {!openings.length ? <p className="rounded-md border border-[var(--color-border)] px-3 py-2 text-[12px] text-[var(--color-text-muted)]">No open openings.</p> : (
    <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)]">
      {openings.map((o) => {
        const off = disabled.includes(o.name);
        return (
          <label key={o.name} className={`flex items-center gap-2 border-b border-[var(--color-border)] px-3 py-2 text-[12.5px] last:border-0 ${off ? "opacity-50" : "cursor-pointer hover:bg-[var(--color-surface)]"}`}>
            <input type="checkbox" disabled={off} checked={off || value.includes(o.name)} onChange={() => toggle(o.name)} />
            <span className="min-w-0 flex-1 truncate text-[var(--color-text)]">{o.job_title || o.name}<span className="text-[var(--color-text-faint)]">{o.department ? ` · ${o.department}` : ""}{off ? " · already applied" : ""}</span></span>
          </label>
        );
      })}
    </div>
      )}
      {hint && <span className="mt-1 block text-[11px] text-[var(--color-text-faint)]">{hint}</span>}
    </div>
  );
}

/**
 * Put existing candidates into openings (names in `picked`), as Shortlisted: a talent-pool record takes the first
 * opening, anyone already elsewhere gets a new application with the same details, and nobody is added twice to an
 * opening. Returns { text } on success, or { error } naming what failed.
 */
export async function addToOpenings(candidates, picked, openings) {
  let added = 0;
  let moved = 0;
  let already = 0;
  const failed = [];
  const pooled = new Set(); // talent-pool records already given their first opening
  for (const opening of picked) {
    const o = openings.find((x) => x.name === opening);
    for (const a of candidates) {
      try {
        if (a.job_title === opening) {
          if (!["Shortlisted", "Interview", "Selected", "Offer", "Hired"].includes(stageOf(a))) { await frappe.updateDoc("Job Applicant", a.name, { custom_ethx_stage: "Shortlisted", status: "Open", custom_stage_since: nowStamp() }); moved += 1; } else already += 1;
          continue;
        }
        const same = await listApplicants([["email_id", "=", a.email_id], ["job_title", "=", opening]]);
        if (same.length) { already += 1; continue; } // HIR-02: no duplicate application for the same opening
        if (!a.job_title && !pooled.has(a.name)) {
          await frappe.updateDoc("Job Applicant", a.name, { job_title: opening, designation: o?.designation || null, custom_ethx_stage: "Shortlisted", status: "Open", custom_stage_since: nowStamp() });
          pooled.add(a.name);
          moved += 1;
          continue;
        }
        const doc = Object.fromEntries(COPY_FIELDS.filter((k) => a[k] !== undefined && a[k] !== null && a[k] !== "").map((k) => [k, k === "custom_cv_text" ? a.cv_text || a[k] : a[k]]));
        await frappe.createDoc("Job Applicant", { ...doc, job_title: opening, designation: o?.designation || null, status: "Open", custom_ethx_stage: "Shortlisted", custom_stage_since: nowStamp() });
        added += 1;
      } catch (e) {
        failed.push(`${a.applicant_name} → ${o?.job_title || opening}: ${errMsg(e, "refused")}`);
      }
    }
  }
  const parts = [moved && `${moved} shortlisted`, added && `${added} added`, already && `${already} already there`].filter(Boolean).join(", ");
  const where = picked.map((p) => openings.find((x) => x.name === p)?.job_title || p).join(", ");
  return failed.length ? { error: `${parts ? `${parts}. ` : ""}Couldn't add: ${failed.join("; ")}` } : { text: `${where}: ${parts}.` };
}

/**
 * Add Candidate on an opening: pick people already in the system (one row per person, newest application), search by
 * name, email, phone or skills, and add the ticked ones as Shortlisted. `onNew` opens the form for someone new.
 */
export function PickCandidates({ opening, onClose, onDone, onNew }) {
  const people = useAsync(async () => {
    const all = await listApplicants();
    const here = new Set(all.filter((a) => a.job_title === opening.name).map((a) => (a.email_id || a.name).toLowerCase()));
    const byPerson = new Map();
    for (const a of all) {
      const key = (a.email_id || a.name).toLowerCase();
      if (Number(a.custom_anonymised) === 1) continue;
      const p = byPerson.get(key) || { ...a, openings: [] };
      if (a.job_title) p.openings.push(a.job_title);
      if (!byPerson.has(key)) byPerson.set(key, p);
    }
    return [...byPerson.entries()].map(([key, p]) => ({ ...p, inHere: here.has(key) }));
  }, [opening.name]);
  const titles = useAsync(() => listOpenings().then((r) => Object.fromEntries(r.map((o) => [o.name, o.job_title]))).catch(() => ({})), []);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const needle = q.trim().toLowerCase();
  const rows = (people.data || []).filter((p) => !needle || [p.applicant_name, p.email_id, p.phone_number, p.custom_skills, p.custom_current_company, p.custom_location].some((v) => String(v || "").toLowerCase().includes(needle)));
  const toggle = (name) => setPicked((v) => (v.includes(name) ? v.filter((x) => x !== name) : [...v, name]));

  async function add() {
    setErr("");
    setBusy(true);
    const chosen = (people.data || []).filter((p) => picked.includes(p.name));
    const r = await addToOpenings(chosen, [opening.name], [opening]);
    setBusy(false);
    if (r.error) setErr(r.error);
    else onDone(r.text);
  }

  return (
    <Modal title={`Add Candidates · ${opening.job_title}`} onClose={onClose} wide>
      <div className="space-y-3 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <input autoFocus aria-label="Search Candidates" className={`${inputCls} min-w-[14rem] flex-1`} placeholder="Search name, email, phone, skills, company…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button type="button" variant="secondary" onClick={onNew}>New Candidate</Button>
        </div>
        {people.loading ? <p className="py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">Loading candidates…</p> : people.error ? <Notice>{errMsg(people.error, "Couldn't load candidates.")}</Notice> : rows.length === 0 ? (
          <p className="rounded-md border border-[var(--color-border)] px-3 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">{needle ? "No candidates match your search." : "No candidates yet."} Use New Candidate to add someone.</p>
        ) : (
          <div className="max-h-[24rem] overflow-y-auto rounded-md border border-[var(--color-border)]">
            {rows.map((p) => (
              <label key={p.name} className={`flex items-start gap-3 border-b border-[var(--color-border)] px-3 py-2.5 last:border-0 ${p.inHere ? "opacity-55" : "cursor-pointer hover:bg-[var(--color-surface-2)]"}`}>
                <input type="checkbox" className="mt-1" disabled={p.inHere} checked={p.inHere || picked.includes(p.name)} onChange={() => toggle(p.name)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><b className="font-medium text-[var(--color-text)]">{p.applicant_name}</b>{p.inHere && <span className="text-[11px] text-[var(--color-text-faint)]">Already in this opening</span>}</span>
                  <span className="block truncate text-[11.5px] text-[var(--color-text-muted)]">{[p.email_id, p.phone_number, p.custom_total_experience ? `${p.custom_total_experience} yrs` : null, p.custom_current_company, p.custom_location].filter(Boolean).join(" · ")}</span>
                  {p.custom_skills && <span className="block truncate text-[11px] text-[var(--color-text-faint)]">{p.custom_skills}</span>}
                  <span className="block text-[11px] text-[var(--color-text-faint)]">{p.openings.length ? `In: ${[...new Set(p.openings)].map((o) => titles.data?.[o] || o).join(", ")}` : "Talent pool"}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <p className="text-[12px] text-[var(--color-text-muted)]">Ticked candidates are added to {opening.job_title} as Shortlisted. Anyone already in another opening keeps that application and gets a separate one here.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" disabled={busy || !picked.length} onClick={add}>{busy ? "Adding…" : picked.length ? `Add ${picked.length} Candidate${picked.length === 1 ? "" : "s"}` : "Add Candidates"}</Button></div>
      </div>
    </Modal>
  );
}

/** Put candidates into one or more openings, as Shortlisted. */
export function AddToOpening({ openings, candidates, onClose, onDone }) {
  const open = openings.filter((o) => o.status === "Open");
  const single = candidates.length === 1 ? candidates[0] : null;
  const mine = useAsync(() => (single?.email_id ? findSamePerson({ email: single.email_id }).then((r) => r.map((x) => x.job_title).filter(Boolean)) : Promise.resolve([])), [single?.name]);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run() {
    setErr("");
    setBusy(true);
    const r = await addToOpenings(candidates, picked, openings);
    setBusy(false);
    if (r.error) setErr(r.error);
    else onDone(r.text);
  }

  return (
    <Modal title={single ? `Add ${single.applicant_name} to Openings` : `Add ${candidates.length} Candidates to Openings`} onClose={onClose}>
      <div className="space-y-3 text-[13px]">
        <OpeningPicker label="Openings (Tick One or More)" openings={open} value={picked} onChange={setPicked} disabled={mine.data || []} />
        <p className="text-[12px] text-[var(--color-text-muted)]">They're added as Shortlisted. Each opening gets its own application, so every pipeline keeps its own interviews, offer and history.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" disabled={busy || !picked.length} onClick={run}>{busy ? "Adding…" : picked.length > 1 ? `Add to ${picked.length} Openings` : "Add as Shortlisted"}</Button></div>
      </div>
    </Modal>
  );
}

/* ------------------------------ candidate loader ------------------------------ */

/** Loads the full candidate and their opening (list rows carry only some fields), then renders children({ applicant, opening }). */
export function WithApplicant({ name, onClose, children }) {
  const data = useAsync(async () => {
    const applicant = await frappe.getDoc("Job Applicant", name);
    const opening = applicant.job_title ? await frappe.getDoc("Job Opening", applicant.job_title).catch(() => null) : null;
    return { applicant, opening };
  }, [name]);
  if (data.data) return children(data.data);
  return <Modal title="Loading…" onClose={onClose}>{data.error ? <Notice>{errMsg(data.error, "Couldn't open this candidate.")}</Notice> : <p className="text-[13px] text-[var(--color-text-muted)]">Loading…</p>}</Modal>;
}

/* -------------------------------- stage move -------------------------------- */

/** Move to a stage, asking for a reason on exits and offering the regret email on rejection. */
export function MoveStageModal({ applicant, to, opening, onClose, onSaved }) {
  const needsReason = ["Rejected", "Withdrawn", "Hold"].includes(to);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [regret, setRegret] = useState(to === "Rejected");
  const [warn, setWarn] = useState("");
  const [draftOffer, setDraftOffer] = useState(to === "Selected");
  const [offering, setOffering] = useState(false);
  const { busy, err, run } = useSubmit();

  function submit(e) {
    e.preventDefault();
    run(async () => {
      await moveStage(applicant, to, { reason: needsReason ? reason.trim() : "", note: note.trim() });
      if (to === "Selected" && draftOffer) { setOffering(true); return; }
      if (to === "Rejected" && regret) {
        try {
          const m = regretEmail(applicant, opening);
          await emailDocument({ doctype: "Job Applicant", name: applicant.name, to: applicant.email_id, subject: m.subject, message: m.message, printFormat: false });
        } catch (x) {
          setWarn(`Rejected, but the email couldn't be sent: ${errMsg(x, "check the outgoing email settings")}`);
          return;
        }
      }
      onSaved();
    }, "Couldn't move the candidate.");
  }

  if (offering) {
    return <WithApplicant name={applicant.name} onClose={onSaved}>{(d) => <OfferModal applicant={d.applicant} opening={d.opening || opening} onClose={onSaved} onSaved={onSaved} />}</WithApplicant>;
  }

  return (
    <Modal title={`Move ${applicant.applicant_name} to ${stageLabel(to)}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px] text-[var(--color-text-muted)]">{ALL_STAGES.find((s) => s.id === to)?.hint}</p>
        {needsReason && <Field label={to === "Hold" ? "Why on hold?" : "Reason"}><textarea required rows={2} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        <Field label="Note for the Timeline (Optional)"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {to === "Rejected" && <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={regret} onChange={(e) => setRegret(e.target.checked)} /> Email a polite regret note to {applicant.email_id}</label>}
        {to === "Selected" && <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={draftOffer} onChange={(e) => setDraftOffer(e.target.checked)} /> Draft the job offer now</label>}
        {["Rejected", "Withdrawn", "Hold"].includes(to) && <p className="text-[11px] text-[var(--color-text-faint)]">The candidate's data will be kept for 12 months, then it can be anonymised from Recruitment › Setup.</p>}
        {warn ? <><Notice tone="info">{warn}</Notice><div className="flex justify-end"><Button type="button" onClick={onSaved}>Close</Button></div></> : <>{err && <Notice>{err}</Notice>}<Buttons onClose={onClose} busy={busy} label={`Move to ${stageLabel(to)}`} /></>}
      </form>
    </Modal>
  );
}

/* -------------------------------- interviews -------------------------------- */


/** Schedule (or reschedule) an interview: round, panel, time slot, with a clash check on the panel. */
export function ScheduleModal({ applicant, opening, interview, onClose, onSaved }) {
  const rounds = useAsync(listRounds, []);
  const users = useAsync(listUsers, []);
  const existingPanel = useAsync(() => (interview ? interviewersOf([interview.name]).then((m) => m[interview.name] || []) : Promise.resolve(null)), [interview?.name]);
  const configured = roundsOf(opening);
  const [f, setF] = useState({ round: interview?.interview_round || "", date: interview?.scheduled_on || nextWorkday(isoPlus(1)), from: fmtTime(interview?.from_time) || "11:00", to: fmtTime(interview?.to_time) || "12:00", mode: interview?.custom_mode || "Video call", link: interview?.custom_meeting_link || "", panel: [] });
  const [clashes, setClashes] = useState([]);
  const [problems, setProblems] = useState(null);
  const { busy, err, setErr, run } = useSubmit();

  useEffect(() => { if (existingPanel.data) setF((v) => ({ ...v, panel: existingPanel.data })); }, [existingPanel.data]);

  // The opening's configured rounds first, then rounds for this designation, then every other round (never hidden).
  const roundList = useMemo(() => {
    const all = rounds.data || [];
    const fits = (r) => !r.designation || !applicant.designation || r.designation === applicant.designation;
    // Rounds already on the opening always show; other rounds that repeat a standard one don't.
    const rest = all.filter((r) => !configured.includes(r.name) && !isDuplicateRound(r.round_name));
    return [...configured.map((n) => all.find((r) => r.name === n)).filter(Boolean), ...rest.filter(fits), ...rest.filter((r) => !fits(r))];
  }, [rounds.data, configured, applicant.designation]);

  // No rounds yet: add them right here instead of leaving an empty list.
  const [newRound, setNewRound] = useState("");
  const [addingRounds, setAddingRounds] = useState(false);
  async function addRounds(names) {
    setAddingRounds(true);
    setErr("");
    try {
      const have = new Set((rounds.data || []).map((r) => r.round_name.toLowerCase()));
      for (const round_name of names) {
        if (!have.has(round_name.toLowerCase())) await saveRound(null, { round_name, designation: null, interview_type: null, expected: 0, skills: [], interviewers: [] });
      }
      rounds.reload();
      setF((v) => ({ ...v, round: v.round || names[0] }));
      setNewRound("");
    } catch (x) {
      setErr(errMsg(x, "Couldn't add the round."));
    }
    setAddingRounds(false);
  }

  function pickRound(name) {
    const r = (rounds.data || []).find((x) => x.name === name);
    setF((v) => ({ ...v, round: name, panel: v.panel.length ? v.panel : r?.interviewers || [] }));
  }
  const togglePanel = (u) => setF((v) => ({ ...v, panel: v.panel.includes(u) ? v.panel.filter((x) => x !== u) : [...v.panel, u] }));

  useEffect(() => {
    let off = false;
    interviewClashes({ date: f.date, from: f.from, to: f.to, interviewers: f.panel, exclude: interview?.name }).then((c) => !off && setClashes(c)).catch(() => {});
    return () => { off = true; };
  }, [f.date, f.from, f.to, f.panel, interview?.name]);

  function submit(e) {
    e.preventDefault();
    if (!f.panel.length) return setErr("Pick at least one interviewer.");
    if (isWeekendDay(f.date)) return setErr(weekendMsg("An interview"));
    if (f.to <= f.from) return setErr("The end time must be after the start time.");
    run(async () => {
      const saved = await scheduleInterview({ applicant, round: f.round, date: f.date, from: f.from, to: f.to, interviewers: f.panel, mode: f.mode, link: f.link, existing: interview });
      if (interview && (interview.scheduled_on !== f.date || fmtTime(interview.from_time) !== f.from)) {
        try { await addComment("Job Applicant", applicant.name, `${f.round} rescheduled from ${dmy(interview.scheduled_on)} ${fmtTime(interview.from_time)} to ${dmy(f.date)} ${f.from}`); } catch { /* optional */ }
      }
      const p = await prepareInterviewers(f.panel, applicant.name);
      // Everyone hears about it: the panel, and the candidate with every round they are going through.
      try { p.push(...(await notifyInterview(applicant.name, saved?.name || interview?.name))); } catch (x) { p.push(`Emails weren't sent: ${errMsg(x, "the server refused them")}`); }
      if (p.length) setProblems(p);
      else onSaved();
    }, "Couldn't schedule the interview.");
  }

  if (problems) {
    return (
      <Modal title="Interview Scheduled" onClose={onSaved}>
        <Notice tone="info">The interview is saved, but some interviewers may not be able to open it yet:</Notice>
        <ul className="my-3 list-disc pl-5 text-[12px] text-[var(--color-text-muted)]">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        <div className="flex justify-end"><Button onClick={onSaved}>OK</Button></div>
      </Modal>
    );
  }

  return (
    <Modal title={`${interview ? "Reschedule" : "Schedule"} Interview · ${applicant.applicant_name}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Round" hint={configured.length ? `This opening's rounds: ${configured.join(" → ")}` : "No rounds configured for this opening - any round can be used."}>
          <select required className={inputCls} value={f.round} onChange={(e) => pickRound(e.target.value)} disabled={Boolean(interview)}>
            <option value="">Select…</option>
            {roundList.map((r) => <option key={r.name} value={r.name}>{r.round_name}{r.designation ? ` · ${r.designation}` : ""}</option>)}
          </select>
        </Field>
        {!interview && rounds.error && <Notice>Couldn't load interview rounds: {errMsg(rounds.error, "unknown error")}. If this mentions a missing module, the Administrator's next sign-in sets the interview records up.</Notice>}
        {!interview && !rounds.loading && !rounds.error && (
          <div className="space-y-2 rounded-md border border-[var(--color-border)] p-3 text-[12px] text-[var(--color-text-muted)]">
            <p>{roundList.length ? "Need another round? Add it here, or set up scorecards under Interviews › Rounds & Scorecards." : "No interview rounds yet. Add the standard rounds, or name your own:"}</p>
            <div className="flex flex-wrap items-center gap-2">
              {!roundList.length && <Button type="button" variant="secondary" disabled={addingRounds} onClick={() => addRounds(STANDARD_ROUNDS)}>Add Standard Rounds</Button>}
              <input className={`${inputCls} !w-56`} value={newRound} onChange={(e) => setNewRound(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (newRound.trim()) addRounds([newRound.trim()]); } }} placeholder="e.g. 2nd Round - Technical" />
              <Button type="button" variant="ghost" disabled={addingRounds || !newRound.trim()} onClick={() => addRounds([newRound.trim()])}>{addingRounds ? "Adding…" : "Add Round"}</Button>
            </div>
            {!roundList.length && <p className="text-[11px] text-[var(--color-text-faint)]">Standard rounds: {STANDARD_ROUNDS.join(", ")}.</p>}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <DateField label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} required />
          <Field label="From"><input type="time" required className={inputCls} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="To"><input type="time" required className={inputCls} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        </div>
        <Row>
          <Field label="Mode"><select className={inputCls} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{["Video call", "In person", "Phone"].map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label={f.mode === "In person" ? "Location" : "Meeting Link"}><input className={inputCls} value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder={f.mode === "In person" ? "Office, room" : "Teams / Meet link"} /></Field>
        </Row>
        <Field label="Panel" hint="Interviewers get access to this candidate's profile.">
          <div className="max-h-40 overflow-y-auto rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] p-2">
            {(users.data || []).map((u) => (
              <label key={u.name} className="flex items-center gap-2 py-0.5 text-[12.5px] text-[var(--color-text)]">
                <input type="checkbox" checked={f.panel.includes(u.name)} onChange={() => togglePanel(u.name)} /> {u.full_name || u.name} <span className="text-[11px] text-[var(--color-text-faint)]">{u.name}</span>
              </label>
            ))}
            {users.loading && <p className="text-[12px] text-[var(--color-text-muted)]">Loading people…</p>}
          </div>
        </Field>
        {clashes.length > 0 && <Notice tone="info"><AlertTriangle size={12} className="mr-1 inline" />Clash: {clashes.map((c) => `${c.user} is in ${c.interview.interview_round} (${fmtTime(c.interview.from_time)}–${fmtTime(c.interview.to_time)})`).join("; ")}</Notice>}
        {err && <Notice>{err}</Notice>}
        <Buttons onClose={onClose} busy={busy} label={interview ? "Save new time" : "Schedule"} />
      </form>
    </Modal>
  );
}

export function icsFor(interview, applicantName) {
  downloadIcs({
    uid: interview.name,
    title: `Interview: ${applicantName || interview.job_applicant} – ${interview.interview_round}`,
    description: `${interview.interview_round} interview with ${applicantName || interview.job_applicant}.${interview.custom_meeting_link ? `\n${interview.custom_meeting_link}` : ""}\nGive feedback in HRMS 360 › My Interviews.`,
    date: interview.scheduled_on,
    from: fmtTime(interview.from_time),
    to: fmtTime(interview.to_time),
    location: interview.custom_meeting_link,
  });
}

export function IcsButton({ interview, applicantName }) {
  return <button type="button" title="Download calendar invite (.ics) for Outlook" onClick={() => icsFor(interview, applicantName)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><CalendarPlus size={14} /></button>;
}

/** Interviewers' scorecards side by side: one column per interviewer, one row per skill. */
export function FeedbackMatrix({ items }) {
  if (!items?.length) return <p className="text-[12px] text-[var(--color-text-muted)]">No feedback submitted yet.</p>;
  const skills = [...new Set(items.flatMap((f) => f.skills.map((s) => s.skill)))];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[12px]">
        <thead>
          <tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
            <th className="px-2 py-1.5 font-medium">Skill</th>
            {items.map((f) => <th key={f.name} className="px-2 py-1.5 font-medium">{f.interviewer}</th>)}
          </tr>
        </thead>
        <tbody>
          {skills.map((s) => (
            <tr key={s} className="border-b border-[var(--color-border)]">
              <td className="px-2 py-1.5 text-[var(--color-text)]">{s}</td>
              {items.map((f) => { const r = f.skills.find((x) => x.skill === s); return <td key={f.name} className="px-2 py-1.5">{r ? <Rating fraction={r.rating} /> : "—"}</td>; })}
            </tr>
          ))}
          <tr className="border-b border-[var(--color-border)]">
            <td className="px-2 py-1.5 font-medium text-[var(--color-text)]">Recommendation</td>
            {items.map((f) => <td key={f.name} className="px-2 py-1.5"><span className={f.result === "Cleared" ? "text-[var(--color-green)]" : "text-[var(--color-red-hover)]"}>{f.result}</span> · <Rating fraction={f.average_rating} /></td>)}
          </tr>
          <tr>
            <td className="px-2 py-1.5 align-top font-medium text-[var(--color-text)]">Comments</td>
            {items.map((f) => <td key={f.name} className="max-w-xs whitespace-pre-wrap px-2 py-1.5 align-top text-[var(--color-text-muted)]">{f.feedback || "—"}</td>)}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** Close an interview as Cleared / Rejected after reading the panel's feedback. */
export function DecideModal({ interview, applicant, onClose, onSaved }) {
  const fb = useAsync(() => feedbackFor([interview.name]).then((m) => m[interview.name] || []), [interview.name]);
  const panel = useAsync(() => interviewersOf([interview.name]).then((m) => m[interview.name] || []), [interview.name]);
  const [result, setResult] = useState("");
  const [summary, setSummary] = useState("");
  const [alsoReject, setAlsoReject] = useState(true);
  // After a cleared round: with no other rounds left for the opening, the candidate is selected and the offer drafted.
  const left = useAsync(async () => {
    if (!applicant) return [];
    const opening = applicant.job_title ? await frappe.getDoc("Job Opening", applicant.job_title).catch(() => null) : null;
    const st = await roundsStatus(applicant, opening);
    return st.missing.filter((r) => r !== interview.interview_round);
  }, [applicant?.name, interview.name]);
  const [select, setSelect] = useState(null); // null = follow the default (no rounds left)
  const lastRound = left.data ? left.data.length === 0 : false;
  const doSelect = select ?? lastRound;
  const [offerAfter, setOfferAfter] = useState(true);
  const [offering, setOffering] = useState(false);
  const { busy, err, run } = useSubmit();
  const pending = (panel.data || []).filter((u) => !(fb.data || []).some((f) => f.interviewer === u));
  const canSelect = applicant && result === "Cleared" && !["Selected", "Offer", "Hired"].includes(stageOf(applicant));

  function submit(e) {
    e.preventDefault();
    run(async () => {
      await decideInterview(interview, result, summary.trim());
      if (result === "Rejected" && alsoReject && applicant && !["Rejected", "Withdrawn"].includes(stageOf(applicant))) {
        await moveStage(applicant, "Rejected", { reason: `${interview.interview_round} not cleared${summary ? `: ${summary.trim()}` : ""}` });
      }
      if (canSelect && doSelect) {
        await moveStage(applicant, "Selected", { note: `${interview.interview_round} cleared` });
        if (offerAfter) { setOffering(true); return; }
      }
      onSaved();
    }, "Couldn't record the decision.");
  }

  if (offering) {
    return <WithApplicant name={applicant.name} onClose={onSaved}>{(d) => <OfferModal applicant={d.applicant} opening={d.opening} onClose={onSaved} onSaved={onSaved} />}</WithApplicant>;
  }


  return (
    <Modal title={`${interview.interview_round} · Decision`} onClose={onClose} wide="xl">
      <form onSubmit={submit} className="space-y-4">
        <FeedbackMatrix items={fb.data} />
        {pending.length > 0 && <Notice tone="info">Still waiting for feedback from: {pending.join(", ")}</Notice>}
        <div className="flex flex-wrap gap-2">
          {[["Cleared", "Cleared"], ["Rejected", "Rejected"], ["No Show", "Did Not Attend"]].map(([r, label]) => <button key={r} type="button" onClick={() => setResult(r)} className={`rounded-md border px-3 py-1.5 text-[12px] ${result === r ? "border-[var(--color-red)] bg-[var(--color-red-wash)] text-[var(--color-text)]" : "border-[var(--color-border)] text-[var(--color-text-muted)]"}`}>{label}</button>)}
        </div>
        <Field label="Summary"><textarea rows={2} className={inputCls} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
        {result === "Rejected" && applicant && <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={alsoReject} onChange={(e) => setAlsoReject(e.target.checked)} /> Also move the candidate to Rejected</label>}
        {canSelect && (
          <div className="space-y-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2.5">
            {left.data?.length > 0 && <p className="text-[11.5px] text-[var(--color-text-muted)]">Rounds still to clear for this opening: {left.data.join(", ")}</p>}
            <label className="flex items-center gap-2 text-[12px] text-[var(--color-text)]"><input type="checkbox" checked={doSelect} onChange={(e) => setSelect(e.target.checked)} /> Move the candidate to Selected</label>
            {doSelect && <label className="flex items-center gap-2 pl-5 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={offerAfter} onChange={(e) => setOfferAfter(e.target.checked)} /> Then draft the job offer</label>}
          </div>
        )}
        <p className="text-[11px] text-[var(--color-text-faint)]">Recording the decision submits the interview; it can't be edited afterwards.</p>
        {err && <Notice>{err}</Notice>}
        <Buttons onClose={onClose} busy={busy} disabled={!result} label="Record Decision" />
      </form>
    </Modal>
  );
}

/* ---------------------------------- offers ---------------------------------- */

/**
 * Draft or edit an offer. Where the company uses Interview Rounds Before Offer (an approval step) the offer can be
 * drafted but is sent only once every round is cleared; otherwise rounds not cleared are noted on the offer.
 */
export function OfferModal({ applicant, opening, offer, amendFrom, onClose, onSaved }) {
  const rs = useAsync(() => roundsStatus(applicant, opening), [applicant.name, opening?.name]);
  const roundsFirst = useStep("interview_rounds");
  const o = offer || amendFrom || {};
  const [f, setF] = useState({
    offer_date: o.offer_date || isoDate(), designation: o.designation || applicant.designation || opening?.designation || "", company: o.company || opening?.company || "",
    ctc: o.custom_ctc ?? applicant.custom_expected_ctc ?? "", joining: o.custom_joining_date || nextWorkday(isoPlus(Math.max(30, Number(applicant.custom_notice_days) || 30))),
    valid_till: o.custom_valid_till || isoPlus(7), template: o.job_offer_term_template || "", terms: o.terms || "", override: o.custom_rounds_override || "",
    onboarding: o.custom_onboarding_template || "",
  });
  const { busy, err, setErr, run } = useSubmit();
  const missing = rs.data?.missing || [];
  // Extra files (policies, annexures, or a hand-made letter) go with the offer and are emailed when it's sent.
  const attached = useAsync(() => (offer?.name ? attachedFiles("Job Offer", offer.name) : Promise.resolve([])), [offer?.name]);
  const templates = useAsync(() => offerTemplates().catch(() => []), []);
  const [files, setFiles] = useState([]);
  const tooBig = (file) => file.size > 10 * 1024 * 1024;

  async function removeAttached(file) {
    try { await frappe.deleteDoc("File", file.name); attached.reload(); } catch (x) { setErr(errMsg(x, "Couldn't remove the file.")); }
  }

  function submit(e) {
    e.preventDefault();
    if (f.valid_till && f.valid_till < f.offer_date) return setErr("The offer can't expire before the offer date.");
    if (isWeekendDay(f.joining)) return setErr(weekendMsg("The joining date"));
    if (files.some(tooBig)) return setErr("Each attachment must be 10 MB or smaller.");
    run(async () => {
      const override = roundsFirst ? f.override.trim() : f.override.trim() || (missing.length ? `Offered without interview round(s): ${missing.join(", ")}` : "");
      const saved = await saveOffer(offer, { ...f, override, applicant: applicant.name, opening: opening?.name || applicant.job_title, amended_from: amendFrom?.name });
      const offerName = saved?.name || offer?.name;
      const up = await frappe.uploadFiles(files, { doctype: "Job Offer", docname: offerName, isPrivate: true });
      if (up.failed.length) throw up.failed[0].error;
      if (!["Offer", "Hired"].includes(stageOf(applicant))) { try { await moveStage(applicant, "Offer", { note: `Offer ${saved.name} drafted` }); } catch { /* keep the offer */ } }
      onSaved(saved);
    }, "Couldn't save the offer.");
  }

  return (
    <Modal title={`${offer ? "Edit" : amendFrom ? "Revise" : "Draft"} Offer · ${applicant.applicant_name}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        {rs.data && rs.data.required.length > 0 && (missing.length ? (roundsFirst ? null : <Notice tone="info">Interview rounds not cleared: <b>{missing.join(", ")}</b>. You can still release the offer - the offer notes which rounds were skipped.</Notice>) : <Notice tone="info">All {rs.data.required.length} interview round(s) cleared.</Notice>)}
        <Row>
          <LinkField label="Designation" linkDoctype="Designation" value={f.designation} onChange={(v) => setF({ ...f, designation: v })} required frappe={frappe} />
          <LinkField label="Company" linkDoctype="Company" value={f.company} onChange={(v) => setF({ ...f, company: v })} required frappe={frappe} />
        </Row>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field label="Offered CTC (₹/Yr)"><input type="number" min="0" required className={inputCls} value={f.ctc} onChange={(e) => setF({ ...f, ctc: e.target.value })} /></Field>
          <DateField label="Offer Date" value={f.offer_date} onChange={(v) => setF({ ...f, offer_date: v })} required />
          <DateField label="Joining Date" value={f.joining} onChange={(v) => setF({ ...f, joining: v })} required />
          <DateField label="Valid Till" value={f.valid_till} onChange={(v) => setF({ ...f, valid_till: v })} required />
        </div>
        {Boolean(applicant.custom_expected_ctc || applicant.custom_current_ctc) && <p className="text-[11px] text-[var(--color-text-faint)]">Candidate: current {applicant.custom_current_ctc || "—"} · expected {applicant.custom_expected_ctc || "—"}</p>}
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
          <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-text)]"><Paperclip size={13} /> Other Attachments (Optional)</p>
          {(templates.data || []).length > 0 && (
            <p className="text-[11.5px] text-[var(--color-text-muted)]">Company templates: {templates.data.map((t, i) => <span key={t.name}>{i ? ", " : ""}<a href={t.file_url} target="_blank" rel="noreferrer" className="text-[var(--color-red-hover)] hover:underline">{t.file_name}</a></span>)} - download one, fill it in, and attach it here.</p>
          )}
          {(attached.data || []).map((file) => (
            <p key={file.name} className="flex items-center justify-between gap-2 text-[12px]"><a href={file.file_url} target="_blank" rel="noreferrer" className="truncate text-[var(--color-text)] hover:underline">{file.file_name}</a><button type="button" onClick={() => removeAttached(file)} className="text-[11px] text-[var(--color-text-faint)] hover:text-[var(--color-red-hover)]">Remove</button></p>
          ))}
          <input type="file" multiple accept=".pdf,.doc,.docx" className={inputCls} onChange={(e) => setFiles([...e.target.files])} />
          <p className="text-[11px] text-[var(--color-text-faint)]">The offer letter itself is prepared from a company template after you save (Offers › Letter). Attach anything else to send with it - PDF or Word, up to 10 MB each.</p>
        </div>
        {missing.length > 0 && !roundsFirst && <Field label="Why Offer Without These Rounds? (Optional)"><input className={inputCls} value={f.override} onChange={(e) => setF({ ...f, override: e.target.value })} /></Field>}
        <p className="text-[11px] text-[var(--color-text-faint)]">The offer is saved as a draft. It then needs approval by an HR Manager other than you before it can be sent.</p>
        {err && <Notice>{err}</Notice>}
        <Buttons onClose={onClose} busy={busy} label={offer ? "Save Offer" : "Save Draft"} />
      </form>
    </Modal>
  );
}

/** Candidate's answer to a sent offer. Accepting can close the opening once all vacancies are filled. */
export function ResponseModal({ offer, onClose, onSaved }) {
  const [status, setStatus] = useState("Accepted");
  const [date, setDate] = useState(isoDate());
  const [reason, setReason] = useState("");
  const { busy, err, run } = useSubmit();
  function submit(e) {
    e.preventDefault();
    run(async () => {
      await recordResponse(offer, status, date);
      const app = await frappe.getDoc("Job Applicant", offer.job_applicant);
      if (status === "Rejected") await moveStage(app, "Withdrawn", { reason: reason || "Declined the offer" });
      else await addComment("Job Applicant", app.name, `Offer ${offer.name} accepted on ${dmy(date)}`).catch(() => {});
      onSaved(status);
    }, "Couldn't record the response.");
  }
  return (
    <Modal title={`Candidate's Response · ${offer.applicant_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex gap-2">{[["Accepted", "Accepted"], ["Rejected", "Declined"]].map(([v, l]) => <button key={v} type="button" onClick={() => setStatus(v)} className={`rounded-md border px-3 py-1.5 text-[12px] ${status === v ? "border-[var(--color-red)] bg-[var(--color-red-wash)] text-[var(--color-text)]" : "border-[var(--color-border)] text-[var(--color-text-muted)]"}`}>{l}</button>)}</div>
        <DateField label="Responded On" value={date} onChange={setDate} required />
        {status === "Rejected" && <Field label="Reason (If Known)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        {err && <Notice>{err}</Notice>}
        <Buttons onClose={onClose} busy={busy} label="Save" />
      </form>
    </Modal>
  );
}

/** Hire: optionally start ERPNext onboarding, then create the Employee (once - duplicates are blocked). */
export function HireModal({ offer, onClose, onSaved }) {
  const state = useAsync(async () => {
    const applicant = await frappe.getDoc("Job Applicant", offer.job_applicant);
    const [employee, onboarding, company, internal] = await Promise.all([employeeForApplicant(applicant.name), onboardingForApplicant(applicant.name).catch(() => null), frappe.getDoc("Company", offer.company).catch(() => null), employeeForEmail(applicant.email_id).catch(() => null)]);
    return { applicant, employee, onboarding, internal, holidayList: onboarding?.holiday_list || company?.default_holiday_list || "" };
  }, [offer.name]);
  const [f, setF] = useState({ joining: offer.custom_joining_date || nextWorkday(isoDate()), gender: "", dob: "", department: "", template: offer.custom_onboarding_template || "", holidayList: "", useOnboarding: false });
  const templateList = useAsync(() => onboardingTemplates().catch(() => []), []);
  useEffect(() => { if (state.data) setF((v) => ({ ...v, holidayList: v.holidayList || state.data.holidayList, useOnboarding: v.useOnboarding || state.data.onboarding?.docstatus === 0 || Boolean(offer.custom_onboarding_template), template: v.template || state.data.onboarding?.employee_onboarding_template || offer.custom_onboarding_template || "" })); }, [state.data]);
  // One template and none chosen yet: that's the one.
  useEffect(() => { if (!f.template && templateList.data?.length === 1) setF((v) => ({ ...v, template: templateList.data[0].name })); }, [templateList.data]);
  const { busy, err, run } = useSubmit();
  const d = state.data;

  function submit(e) {
    e.preventDefault();
    run(async () => {
      noWeekend(f.joining, "The joining date");
      let onboarding = d.onboarding;
      if (f.useOnboarding && (!onboarding || onboarding.docstatus === 0)) {
        onboarding = await startOnboarding({ offer, applicant: d.applicant, joining: f.joining, template: f.template, department: f.department, holidayList: f.holidayList, draft: onboarding });
        if (f.template) { onSaved({ onboarding }); return; } // template tasks may be required before the employee can be created
      }
      const emp = await createEmployee({ offer, applicant: d.applicant, onboarding: onboarding?.docstatus === 1 ? onboarding : null, joining: f.joining, gender: f.gender, dob: f.dob, department: f.department });
      await recordJoining(offer, "Joined");
      await moveStage(d.applicant, "Hired", { note: `Employee ${emp.name} created` });
      onSaved({ employee: emp });
    }, "Couldn't create the employee.");
  }

  // An employee who already works here: their record moves (promotion / transfer) instead of a second employee being created.
  function submitMove(e) {
    e.preventDefault();
    run(async () => {
      noWeekend(f.joining, "The effective date");
      const moved = await recordInternalMove({ employee: d.internal, offer, department: f.department, date: f.joining });
      await recordJoining(offer, "Joined");
      await moveStage(d.applicant, "Hired", { note: `Internal move on ${d.internal.name}: ${moved.length ? moved.join(" and ") : "no change to the record"}` });
      onSaved({ employee: d.internal });
    }, "Couldn't record the internal move.");
  }

  return (
    <Modal title={`Hire · ${offer.applicant_name}`} onClose={onClose} wide>
      {state.loading && <p className="text-[13px] text-[var(--color-text-muted)]">Checking…</p>}
      {d?.internal && !d.employee ? (
        <form onSubmit={submitMove} className="space-y-3">
          <Notice tone="info">
            <b>{d.internal.employee_name}</b> ({d.internal.name}) already works at ETHX as {d.internal.designation || "no title set"}{d.internal.department ? ` in ${d.internal.department}` : ""}. No new employee record is made. The hire is recorded on their own record: a promotion if the job title changes, and a transfer if the department changes.
          </Notice>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DateField label="Effective Date" value={f.joining} onChange={(v) => setF({ ...f, joining: v })} required />
            <LinkField label="New Department" linkDoctype="Department" value={f.department} onChange={(v) => setF({ ...f, department: v })} frappe={frappe} />
          </div>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record Internal Move"}</Button></div>
        </form>
      ) : d?.employee ? (
        <div className="space-y-3">
          <Notice tone="info">Already an employee: <b>{d.employee.employee_name}</b> ({d.employee.name}). Give them a portal login from HR › Employees.</Notice>
          <div className="flex justify-end gap-2"><Link to="/hr/employees"><Button variant="secondary">Open Employees</Button></Link><Button onClick={onClose}>Close</Button></div>
        </div>
      ) : d && (
        <form onSubmit={submit} className="space-y-3">
          {d.onboarding?.docstatus === 1 && <Notice tone="info">Onboarding {d.onboarding.name} is {d.onboarding.boarding_status || "in progress"}. Mandatory onboarding tasks must be completed before the employee can be created.</Notice>}
          {d.onboarding?.docstatus === 0 && <Notice tone="info">Onboarding {d.onboarding.name} was saved as a draft but not started - check the details below and try again.</Notice>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <DateField label="Joining Date" value={f.joining} onChange={(v) => setF({ ...f, joining: v })} required />
            <Field label="Gender"><select required className={inputCls} value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}><option value="">Select…</option>{["Male", "Female"].map((g) => <option key={g}>{g}</option>)}</select></Field>
            <DateField label="Date of Birth" value={f.dob} onChange={(v) => setF({ ...f, dob: v })} required />
          </div>
          <LinkField label="Department" linkDoctype="Department" value={f.department} onChange={(v) => setF({ ...f, department: v })} frappe={frappe} />
          {d.onboarding?.docstatus !== 1 && (
            <label className="flex items-start gap-2 text-[12px] text-[var(--color-text-muted)]">
              <input type="checkbox" className="mt-0.5" checked={f.useOnboarding} onChange={(e) => setF({ ...f, useOnboarding: e.target.checked })} />
              Start onboarding first (documents, laptop / email, buddy tasks from a template)
            </label>
          )}
          {f.useOnboarding && d.onboarding?.docstatus !== 1 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <LinkField label="Holiday List" linkDoctype="Holiday List" value={f.holidayList} onChange={(v) => setF({ ...f, holidayList: v })} required frappe={frappe} />
            </div>
          )}
          {f.useOnboarding && f.template && <p className="text-[11px] text-[var(--color-text-faint)]">With a template, the onboarding tasks are created now; come back here (or to HR › Onboarding) to create the employee once the mandatory tasks are done.</p>}
          {err && <Notice>{err}</Notice>}
          <Buttons onClose={onClose} busy={busy} label={f.useOnboarding && f.template && d.onboarding?.docstatus !== 1 ? "Start onboarding" : "Create employee"} />
        </form>
      )}
    </Modal>
  );
}

/** Mark a no-show / withdrawal after acceptance - the opening can be reopened. */
export function NoShowModal({ offer, opening, onClose, onSaved }) {
  const [kind, setKind] = useState("No-show");
  const [reason, setReason] = useState("");
  const [reopen, setReopen] = useState(opening?.status === "Closed");
  const { busy, err, run } = useSubmit();
  function submit(e) {
    e.preventDefault();
    run(async () => {
      await recordJoining(offer, kind);
      const app = await frappe.getDoc("Job Applicant", offer.job_applicant);
      await moveStage(app, "Withdrawn", { reason: `${kind}${reason ? `: ${reason}` : ""}` });
      if (reopen && opening) await frappe.updateDoc("Job Opening", opening.name, { status: "Open" });
      onSaved();
    }, "Couldn't update the offer.");
  }
  return (
    <Modal title={`Didn't Join · ${offer.applicant_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex gap-2">{["No-show", "Withdrawn"].map((v) => <button key={v} type="button" onClick={() => setKind(v)} className={`rounded-md border px-3 py-1.5 text-[12px] ${kind === v ? "border-[var(--color-red)] bg-[var(--color-red-wash)] text-[var(--color-text)]" : "border-[var(--color-border)] text-[var(--color-text-muted)]"}`}>{v}</button>)}</div>
        <Field label="Reason"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {opening && <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={reopen} onChange={(e) => setReopen(e.target.checked)} disabled={opening.status !== "Closed"} /> Reopen {opening.job_title}{opening.status !== "Closed" ? " (already open)" : ""}</label>}
        {err && <Notice>{err}</Notice>}
        <Buttons onClose={onClose} busy={busy} label="Save" />
      </form>
    </Modal>
  );
}
