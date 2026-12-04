// Bulk CV upload (REP-01 to REP-04): drop many PDF / Word CVs, read each one in the browser, suggest the profile
// fields for review, flag duplicates (same file, same email or phone) and import the rest as candidates with the
// original CV attached. One bad file never stops the others; failed files can be retried on their own.
import { useMemo, useRef, useState } from "react";
import { FileText, RotateCcw, Trash2, Upload } from "lucide-react";
import { Button } from "../../../components/ui/primitives";
import { chipCls, Field, inputCls, Notice } from "../../../components/employee/EmployeeShell";
import { errMsg, nowStamp } from "../../../lib/employeePortal";
import { frappe } from "../../../lib/api/frappeClient";
import { addComment, listApplicants } from "../../../lib/recruitment";
import { SOURCES } from "../../../lib/recruitmentSetup";
import { CvError, readDocument } from "../../../lib/cvText";
import { looksLikeCv, parseCv } from "../../../lib/talent";

// What each row's state means, in plain words, and its colour.
const STATUS = {
  queued: { label: "Waiting", tone: "var(--color-text-faint)" },
  processing: { label: "Reading…", tone: "var(--color-text-muted)" },
  ready: { label: "Ready", tone: "var(--color-green)" },
  missing: { label: "Details Missing", tone: "var(--color-red-hover)" },
  notcv: { label: "Not a CV?", tone: "var(--color-amber)" },
  duplicate: { label: "Already Added", tone: "var(--color-amber)" },
  failed: { label: "Couldn't Read", tone: "var(--color-red-hover)" },
  imported: { label: "Imported", tone: "var(--color-green)" },
};
const Pill = ({ v }) => <span className="inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${STATUS[v]?.tone} 14%, transparent)`, color: STATUS[v]?.tone }}>{STATUS[v]?.label}</span>;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digits = (p) => String(p || "").replace(/\D/g, "").slice(-10);
const MAX_TEXT = 120000; // CV text kept for search (Long Text)

let seq = 0;

export function CvImport({ openings, onDone }) {
  const fileRef = useRef(null);
  const [items, setItems] = useState([]);
  const [opening, setOpening] = useState("");
  const [source, setSource] = useState("");
  const [consent, setConsent] = useState(false);
  const [running, setRunning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState("");
  const open = useMemo(() => (openings || []).filter((o) => o.status === "Open"), [openings]);

  const patch = (id, p) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));
  const setField = (id, k, v) => setItems((list) => list.map((it) => (it.id === id ? { ...it, fields: { ...it.fields, [k]: v }, edited: true } : it)));

  // A row is ready to import when it is a CV with a name and a valid email (ERPNext needs the email).
  const verdict = (it) => {
    if (["queued", "processing", "failed", "imported"].includes(it.status)) return it.status;
    if (it.dupKind === "file") return "duplicate";
    if (it.dupOf && it.action === "skip") return "duplicate";
    if (it.notCv && !it.keep) return "notcv";
    if (it.action === "update") return "ready";
    if (!it.fields.name.trim() || !EMAIL.test(it.fields.email.trim())) return "missing";
    return "ready";
  };

  // The one thing to do on a row, in plain words.
  const todo = (it, v) => {
    if (v === "missing") {
      const needs = [];
      if (!it.fields.name.trim()) needs.push("the candidate's name");
      if (!it.fields.email.trim()) needs.push(`the email${it.noContact ? " (this CV has no email or phone in it)" : " (not found in the CV)"}`);
      else if (!EMAIL.test(it.fields.email.trim())) needs.push("a valid email - the one read from the CV doesn't look right");
      return `Type ${needs.join(" and ")}, or remove this row.`;
    }
    if (v === "notcv") return "This doesn't look like a CV (for example a payslip, letter or document). Remove it, or mark it as a CV to import it.";
    if (v === "duplicate") return it.dupKind === "file" ? `This exact CV is already in the system (${it.dupOf?.applicant_name || "earlier upload"}) - it will be skipped.` : `${it.dupOf?.applicant_name} (${it.dupOf?.name}) has the same email or phone. Choose what to do with this CV.`;
    if (v === "ready") {
      if (it.action === "update") return `This CV will be added to ${it.dupOf?.applicant_name}'s existing profile.`;
      if (it.dupOf) return `Will be added as a separate candidate, although ${it.dupOf.applicant_name} has the same email or phone.`;
      const guessed = ["title", "experience", "location"].filter((k) => it.confidence?.[k] === "low" && it.fields[k] !== "" && !it.edited);
      return it.quality === "low" ? "Ready - but the CV was hard to read, so check the details against it." : guessed.length ? `Ready. Check the outlined field${guessed.length > 1 ? "s" : ""} - read from the CV with less certainty.` : "Ready to import.";
    }
    if (v === "processing" || v === "queued") return "Reading the CV…";
    return it.reason;
  };

  async function process(list) {
    setRunning(true);
    setErr("");
    let existing = [];
    try { existing = await listApplicants(); } catch (e) { setErr(errMsg(e, "Couldn't load existing candidates for the duplicate check - duplicates won't be flagged.")); }
    const byHash = new Map(existing.filter((a) => a.custom_cv_hash).map((a) => [a.custom_cv_hash, a]));
    const seenHash = new Map();
    for (const it of list) {
      patch(it.id, { status: "processing", reason: "" });
      try {
        const doc = await readDocument(it.file);
        const p = parseCv(doc.text, it.file.name);
        const fields = { name: p.name, email: p.email, phone: p.phone, experience: p.experience ?? "", title: p.title, company: p.company, location: p.location, notice: p.notice ?? "", skills: p.skills.join(", ") };
        let dupOf = null;
        let dupKind = "";
        if (byHash.has(doc.hash)) { dupOf = byHash.get(doc.hash); dupKind = "file"; } else if (seenHash.has(doc.hash)) { dupOf = { applicant_name: seenHash.get(doc.hash), name: "" }; dupKind = "file"; } else {
          dupOf = existing.find((a) => (p.email && String(a.email_id || "").toLowerCase() === p.email) || (digits(p.phone).length === 10 && digits(a.phone_number) === digits(p.phone))) || null;
          if (dupOf) dupKind = "contact";
        }
        seenHash.set(doc.hash, it.file.name);
        const reason = doc.quality === "low" ? (doc.text.length < 50 ? "Little or no text could be read (scanned or image PDF?). Fill in the details from the CV." : "Read with low confidence - check the details.") : "";
        patch(it.id, { status: "parsed", text: doc.text, hash: doc.hash, quality: doc.quality, fields, confidence: p.confidence, dupOf, dupKind, action: dupOf ? "skip" : "import", reason, notCv: !looksLikeCv(doc.text), noContact: !p.email && !p.phone });
      } catch (e) {
        patch(it.id, { status: "failed", reason: e instanceof CvError ? e.message : `Couldn't read the file: ${e?.message || e}` });
      }
    }
    setRunning(false);
  }

  function addFiles(fileList) {
    const files = [...(fileList || [])].filter((f) => f.size >= 0);
    if (!files.length) return;
    const fresh = files.map((file) => ({ id: (seq += 1), file, status: "queued", reason: "", fields: { name: "", email: "", phone: "", experience: "", title: "", company: "", location: "", notice: "", skills: "" }, confidence: {}, action: "import" }));
    setItems((list) => [...list, ...fresh]);
    process(fresh);
  }

  async function importAll() {
    setErr("");
    if (!consent) return setErr("Confirm that these candidates agreed to their data being processed.");
    const todo = items.filter((it) => verdict(it) === "ready");
    if (!todo.length) return setErr("No CVs are ready yet - fill in the missing details, or remove those rows.");
    setImporting(true);
    const job = (openings || []).find((o) => o.name === opening);
    for (const it of todo) {
      const f = it.fields;
      patch(it.id, { status: "processing" });
      try {
        if (it.action === "update" && it.dupOf?.name) {
          // New CV version for an existing profile: keep the recruiter's fields, flag what the new CV says differently.
          const a = it.dupOf;
          const up = await frappe.uploadFile(it.file, { doctype: "Job Applicant", docname: a.name, isPrivate: true, allowDuplicate: true });
          const diffs = [["Phone", a.phone_number, f.phone], ["Experience", a.custom_total_experience, f.experience], ["Location", a.custom_location, f.location], ["Title", a.custom_current_title, f.title]]
            .filter(([, was, now]) => now !== "" && now != null && String(was ?? "").trim() && String(was).trim().toLowerCase() !== String(now).trim().toLowerCase());
          await frappe.updateDoc("Job Applicant", a.name, { resume_attachment: up.file_url, custom_cv_text: it.text.slice(0, MAX_TEXT), custom_cv_hash: it.hash, custom_cv_updated_on: nowStamp(), ...(diffs.length ? { custom_needs_review: 1 } : {}) });
          await addComment("Job Applicant", a.name, `New CV uploaded (${it.file.name}).${diffs.length ? ` It differs from the profile: ${diffs.map(([k, was, now]) => `${k} ${was} → ${now}`).join("; ")}.` : ""}`).catch(() => {});
          patch(it.id, { status: "imported", reason: `CV added to ${a.applicant_name} (${a.name})${diffs.length ? " - differences flagged for review" : ""}` });
          continue;
        }
        const doc = await frappe.createDoc("Job Applicant", {
          applicant_name: f.name.trim(), email_id: f.email.trim().toLowerCase(), phone_number: f.phone.trim() || null,
          job_title: job?.name || null, designation: job?.designation || null, source: source || null,
          custom_total_experience: f.experience === "" ? null : Number(f.experience), custom_current_title: f.title || null, custom_current_company: f.company || null,
          custom_location: f.location || null, custom_notice_days: f.notice === "" ? null : Number(f.notice), custom_skills: f.skills || null,
          custom_cv_text: it.text.slice(0, MAX_TEXT), custom_cv_hash: it.hash, custom_cv_updated_on: nowStamp(), custom_needs_review: it.quality === "low" ? 1 : 0,
          status: "Open", custom_ethx_stage: "Applied", custom_stage_since: nowStamp(), custom_consent: 1, custom_consent_on: nowStamp(),
        });
        let note = "";
        try {
          const up = await frappe.uploadFile(it.file, { doctype: "Job Applicant", docname: doc.name, isPrivate: true });
          await frappe.updateDoc("Job Applicant", doc.name, { resume_attachment: up.file_url });
        } catch (e) { note = ` (profile saved, but the CV file didn't upload: ${errMsg(e, "refused")})`; }
        patch(it.id, { status: "imported", reason: `Added ${doc.name}${note}` });
      } catch (e) {
        patch(it.id, { status: "failed", reason: errMsg(e, "ERPNext refused this candidate."), retryImport: true });
      }
    }
    setImporting(false);
  }

  const shown = items.map((it) => ({ ...it, v: verdict(it) }));
  const count = (s) => shown.filter((it) => it.v === s).length;
  const toImport = count("ready");
  const notReady = shown.filter((it) => ["missing", "notcv", "duplicate", "failed"].includes(it.v));
  const failed = shown.filter((it) => it.v === "failed");
  const done = count("imported");
  const removeRow = (id) => setItems((l) => l.filter((x) => x.id !== id));
  // Outline: red when a required field is empty or wrong, amber when the value was read with less certainty.
  const outline = (it, k) => {
    if (k === "name" && !it.fields.name.trim()) return "!border-[var(--color-red-hover)]";
    if (k === "email" && !EMAIL.test(it.fields.email.trim())) return "!border-[var(--color-red-hover)]";
    return it.confidence?.[k] === "low" && it.fields[k] !== "" && !it.edited ? "!border-[var(--color-amber)]" : "";
  };
  const cell = `${inputCls} !px-2 !py-1.5 !text-[12.5px]`;
  // A plain function (not a component), so inputs keep focus while typing.
  const fieldBox = (it, k, label, { required, type = "text", wide, placeholder } = {}) => (
    <label key={k} className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-[11px] text-[var(--color-text-muted)]">{label}{required && <span className="text-[var(--color-red-hover)]"> *</span>}</span>
      <input type={type} step={type === "number" ? "0.1" : undefined} min={type === "number" ? "0" : undefined} className={`${cell} ${outline(it, k)}`} value={it.fields[k]} placeholder={placeholder} onChange={(e) => setField(it.id, k, e.target.value)} />
    </label>
  );

  return (
    <div className="space-y-4 text-[13px]">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
        className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center ${drag ? "border-[var(--color-red-hover)] bg-[var(--color-surface-2)]" : "border-[var(--color-border-strong)]"}`}>
        <FileText size={22} className="text-[var(--color-text-faint)]" />
        <p className="text-[var(--color-text)]">Drop CVs here, or choose them - PDF or Word, as many as you like</p>
        <p className="text-[11.5px] text-[var(--color-text-faint)]">Each CV is read in your browser and the details are filled in for you to check. Up to 10 MB per file.</p>
        <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()}><Upload size={14} /> Choose CVs</Button>
        <input ref={fileRef} type="file" multiple accept=".pdf,.docx,.doc" className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      </div>

      {items.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {["ready", "missing", "notcv", "duplicate", "failed", "imported", "processing", "queued"].filter((s) => count(s)).map((s) => <span key={s} className="inline-flex items-center gap-1.5 text-[12px] text-[var(--color-text-muted)]"><Pill v={s} /> {count(s)}</span>)}
            <span className="flex-1" />
            {failed.length > 0 && !running && !importing && <Button type="button" variant="ghost" onClick={() => { const retry = items.filter((it) => it.status === "failed" && !it.retryImport); if (retry.length) process(retry); setItems((l) => l.map((it) => (it.retryImport && it.status === "failed" ? { ...it, status: "parsed", retryImport: false } : it))); }}><RotateCcw size={13} /> Retry Failed</Button>}
            {notReady.length > 0 && !running && !importing && <Button type="button" variant="secondary" onClick={() => setItems((l) => l.filter((x) => !notReady.some((n) => n.id === x.id)))}><Trash2 size={13} /> Remove {notReady.length} Not Ready</Button>}
          </div>
          <div className="max-h-[30rem] space-y-2 overflow-y-auto pr-1">
            {shown.map((it) => {
              const editable = ["ready", "missing"].includes(it.v) && it.action !== "update";
              return (
                <div key={it.id} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3" style={{ borderLeft: `3px solid ${STATUS[it.v]?.tone}` }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--color-text)]" title={it.file.name}>{it.file.name}</p>
                      <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{todo(it, it.v)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Pill v={it.v} />
                      {it.v !== "imported" && !importing && <button type="button" title="Remove This CV from the List" onClick={() => removeRow(it.id)} className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2 py-1 text-[11.5px] text-[var(--color-text-muted)] hover:border-[var(--color-red-hover)] hover:text-[var(--color-red-hover)]"><Trash2 size={12} /> Remove</button>}
                    </div>
                  </div>
                  {it.v === "notcv" && <div className="mt-2"><Button type="button" variant="ghost" className="!px-2 !py-1 !text-[12px]" onClick={() => patch(it.id, { keep: true })}>It Is a CV - Import It</Button></div>}
                  {it.dupKind === "contact" && it.v !== "imported" && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {[["skip", "Skip It"], ["update", "Add as a New CV Version"], ["import", "Import as a Separate Candidate"]].map(([a, l]) => (
                        <button key={a} type="button" onClick={() => patch(it.id, { action: a })} className={chipCls(it.action === a)}>{l}</button>
                      ))}
                    </div>
                  )}
                  {editable && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {fieldBox(it, "name", "Name", { required: true })}
                      {fieldBox(it, "email", "Email", { required: true, type: "email", placeholder: it.noContact ? "Not in the CV - type it" : "" })}
                      {fieldBox(it, "phone", "Phone", { placeholder: it.noContact ? "Not in the CV" : "" })}
                      {fieldBox(it, "experience", "Experience (Years)", { type: "number" })}
                      {fieldBox(it, "title", "Current Title")}
                      {fieldBox(it, "location", "Location")}
                      {fieldBox(it, "skills", "Skills", { wide: true })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--color-text-faint)]"><span className="text-[var(--color-red-hover)]">*</span> Required. A red outline means a required detail is missing; amber means it was read from the CV with less certainty - worth a quick check.</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Opening (Optional)">
              <select className={inputCls} value={opening} onChange={(e) => setOpening(e.target.value)}>
                <option value="">Talent pool (no opening)</option>
                {open.map((o) => <option key={o.name} value={o.name}>{o.job_title || o.name}</option>)}
              </select>
            </Field>
            <Field label="Source">
              <select className={inputCls} value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Not set</option>
                {SOURCES.filter((s) => s !== "Employee Referral").map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> These candidates agreed to their data being processed for recruitment</label>
        </>
      )}
      {err && <Notice>{err}</Notice>}
      {done > 0 && !importing && !toImport && <Notice tone="info">{done} CV(s) imported.</Notice>}
      <div className="flex justify-end gap-2">
        {done > 0 && <Button type="button" variant="ghost" onClick={() => onDone(`${done} candidate(s) imported from CVs.`)}>Done</Button>}
        {toImport > 0 && notReady.length > 0 && !importing && <span className="self-center text-[11.5px] text-[var(--color-text-muted)]">{notReady.length} not ready - they stay here</span>}
        <Button type="button" disabled={running || importing || !toImport} onClick={importAll}>{importing ? "Importing…" : running ? "Reading CVs…" : `Import ${toImport} Ready CV${toImport === 1 ? "" : "s"}`}</Button>
      </div>
    </div>
  );
}
