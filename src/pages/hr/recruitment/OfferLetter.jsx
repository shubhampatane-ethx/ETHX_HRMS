// Offer letters: prepare an offer's letter from a company template (details filled in automatically, any of them
// and the wording editable), preview it as it will print, and manage the templates (letterhead, wording, email).
import { useEffect, useMemo, useRef, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, Bold, Copy, ExternalLink, FileText, ImagePlus, Italic, List, ListOrdered, Lock, Pencil, Plus, RotateCcw, Star, Trash2, Underline, X } from "lucide-react";
import { frappe } from "../../../lib/api/frappeClient";
import { Button, LinkField } from "../../../components/ui/primitives";
import { Async, Field, inputCls, Modal, Notice, Tabs } from "../../../components/employee/EmployeeShell";
import { addDays, errMsg, isoDate, useAsync } from "../../../lib/employeePortal";
import { confirmDialog, notify } from "../../../components/ui/dialogs";
import {
  cleanHtml, computedValues, DEFAULT_TEMPLATES, fill, LETTER_TEMPLATE, letterDocument, letterEmail, letterValues, listLetterTemplates, loadLetterContext, MAX_LOGO_KB, missingIn,
  openPreviewTab, parseOverrides, PLACEHOLDERS, placeholderLabel, placeholdersIn, previewDocument, readLogo, saveLetterTemplate, saveOfferLetter, templateCompany, templatesReady,
} from "../../../lib/offerLetter";

/* --------------------------------- editor --------------------------------- */

const TOOLS = [
  { cmd: "bold", icon: Bold, title: "Bold" },
  { cmd: "italic", icon: Italic, title: "Italic" },
  { cmd: "underline", icon: Underline, title: "Underline" },
  { cmd: "insertUnorderedList", icon: List, title: "Bulleted List" },
  { cmd: "insertOrderedList", icon: ListOrdered, title: "Numbered List" },
  { cmd: "justifyLeft", icon: AlignLeft, title: "Align Left" },
  { cmd: "justifyCenter", icon: AlignCenter, title: "Centre" },
  { cmd: "justifyRight", icon: AlignRight, title: "Align Right" },
];
const PAPER = "bg-white text-[#1f2328] [&_a]:underline [&_hr]:my-3 [&_hr]:border-dashed [&_hr]:border-[#9aa0a6] [&_li]:mb-1 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-2 [&_table]:w-full [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-6";

/** A small word-processor box: bold / italic / underline, lists, alignment, and inserting {{fields}}. */
export function RichEditor({ value, onChange, minHeight = 280, fields = [], label }) {
  const ref = useRef(null);
  const range = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== (value || "")) ref.current.innerHTML = value || "";
  }, [value]);
  const keep = () => {
    const sel = window.getSelection();
    if (sel?.rangeCount && ref.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    ref.current?.focus();
    if (range.current) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range.current); }
  };
  const run = (cmd, arg) => {
    restore();
    document.execCommand(cmd, false, arg);
    onChange(ref.current.innerHTML);
    keep();
  };
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--color-border-strong)]">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-1.5 py-1">
        {label && <span className="mr-2 px-1 text-[11.5px] font-medium text-[var(--color-text-muted)]">{label}</span>}
        {TOOLS.map((t) => (
          <button key={t.cmd} type="button" title={t.title} aria-label={t.title} onMouseDown={(e) => e.preventDefault()} onClick={() => run(t.cmd)} className="flex h-7 w-7 items-center justify-center rounded text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"><t.icon size={14} /></button>
        ))}
        {fields.length > 0 && (
          <select aria-label="Insert Field" className="ml-auto h-7 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-1.5 text-[12px] text-[var(--color-text)]" value="" onChange={(e) => e.target.value && run("insertText", `{{${e.target.value}}}`)}>
            <option value="">Insert Field…</option>
            {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        )}
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label || "Letter Wording"}
        onInput={() => onChange(ref.current.innerHTML)}
        onKeyUp={keep}
        onMouseUp={keep}
        onBlur={keep}
        onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); onChange(ref.current.innerHTML); }}
        className={`${PAPER} max-h-[60vh] overflow-y-auto px-5 py-4 text-[13px] leading-relaxed outline-none`}
        style={{ minHeight, fontFamily: "Arial, Helvetica, sans-serif" }}
      />
    </div>
  );
}

/** The letter as an A4 page. */
export function LetterPreview({ html, height = "68vh" }) {
  return <iframe title="Offer Letter Preview" sandbox="" srcDoc={previewDocument(html)} className="block w-full rounded-lg border border-[var(--color-border)] bg-[#e9ebef]" style={{ height }} />;
}

/* --------------------------- an offer's letter --------------------------- */

// Details that come from the offer itself: change them on the offer, so the approved offer and its letter agree.
const FROM_OFFER = new Set(["Candidate_Name", "Candidate_Email", "Designation", "Company", "CTC", "CTC_In_Words", "Monthly_CTC", "Joining_Date", "Offer_Date", "Acceptance_Deadline", "Reference_No"]);
const GROUPS = ["Candidate", "Role", "Offer", "Terms"];

/** Prepare or update an offer's letter. */
export function LetterModal({ offerName, notice, onClose, onSaved }) {
  const ctx = useAsync(async () => ({ ...(await loadLetterContext(offerName)), ready: await templatesReady() }), [offerName]);
  if (!ctx.data) {
    return <Modal title="Offer Letter" onClose={onClose}>{ctx.error ? <Notice>{errMsg(ctx.error, "Couldn't open this offer.")}</Notice> : <p className="text-[13px] text-[var(--color-text-muted)]">Loading…</p>}</Modal>;
  }
  if (!ctx.data.templates.length) {
    return (
      <Modal title="Offer Letter" onClose={onClose}>
        <Notice tone="info">{ctx.data.ready ? "There are no offer letter templates for this company yet. Add one under Offers › Offer Letter Templates." : "Offer letters are added to the site the next time the Administrator signs in to HRMS 360. Until then, attach a letter to the offer instead."}</Notice>
        <div className="mt-4 flex justify-end"><Button variant="ghost" onClick={onClose}>Close</Button></div>
      </Modal>
    );
  }
  return <LetterEditor ctx={ctx.data} notice={notice} onClose={onClose} onSaved={onSaved} />;
}

function LetterEditor({ ctx, notice, onClose, onSaved }) {
  const { offer, templates } = ctx;
  const [tplName, setTplName] = useState(offer.custom_letter_template && templates.some((t) => t.name === offer.custom_letter_template) ? offer.custom_letter_template : templates[0].name);
  const template = templates.find((t) => t.name === tplName) || templates[0];
  const [body, setBody] = useState(offer.custom_letter_body || template.body || "");
  const [overrides, setOverrides] = useState(() => parseOverrides(offer.custom_letter_values));
  const [tab, setTab] = useState("preview");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const computed = useMemo(() => computedValues({ ...ctx, template }), [ctx, template]);
  const values = useMemo(() => letterValues(ctx, template, overrides), [ctx, template, overrides]);
  const keys = placeholdersIn(body, template.email_subject, template.email_body);
  const missing = missingIn(`${body} ${template.email_subject || ""} ${template.email_body || ""}`, values);
  const html = useMemo(() => letterDocument(template, fill(body, values)), [template, body, values]);
  const groups = [...GROUPS, "Other"].map((g) => ({ g, keys: keys.filter((k) => (PLACEHOLDERS.find((p) => p.key === k)?.group || "Other") === g) })).filter((x) => x.keys.length);

  async function pickTemplate(name) {
    const next = templates.find((t) => t.name === name);
    if (!next || name === tplName) return;
    if (body !== template.body && !(await confirmDialog({ title: "Use Another Template", message: `Replace the wording with "${next.template_name}"? Changes you made to the wording are lost; the details you typed are kept.`, confirmLabel: "Replace Wording" }))) return;
    setTplName(name);
    setBody(next.body || "");
  }

  function setValue(k, v) {
    setOverrides((o) => {
      const n = { ...o };
      if (v === computed[k] || v === "") delete n[k]; else n[k] = v;
      return n;
    });
  }

  async function save() {
    setErr("");
    if (missing.length) return setErr(`Fill in: ${missing.map(placeholderLabel).join(", ")}.`);
    const clean = cleanHtml(body);
    setBusy(true);
    try {
      await saveOfferLetter(offer, { template: template.name, body: clean, overrides, html: letterDocument(template, fill(clean, values)) });
      onSaved(offer.custom_approval_status === "Approved" && offer.custom_letter_html && offer.custom_letter_html !== letterDocument(template, fill(clean, values))
        ? "Letter saved. The letter changed, so the offer goes back to an HR Manager for approval."
        : `Letter saved for ${offer.applicant_name}.${offer.custom_approval_status === "Draft" || offer.custom_approval_status === "Rejected" ? " Send the offer for approval when it's ready." : ""}`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the letter."));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Offer Letter · ${offer.applicant_name}`} onClose={onClose} wide="xl">
      <div className="space-y-4">
        {notice && <Notice tone="info">{notice}</Notice>}
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Template">
            <select className={`${inputCls} !w-72 max-w-full`} value={tplName} onChange={(e) => pickTemplate(e.target.value)}>
              {templates.map((t) => <option key={t.name} value={t.name}>{t.template_name}{t.company ? ` · ${t.company}` : ""}{Number(t.is_default) ? " (Default)" : ""}</option>)}
            </select>
          </Field>
          <p className="min-w-[14rem] flex-1 pb-2 text-[12px] text-[var(--color-text-muted)]">Details are filled in from the offer, candidate and opening. Change any detail on the left, or the wording under Edit Wording. An HR Manager approves the offer together with this letter.</p>
          {body !== template.body && <Button variant="ghost" onClick={async () => (await confirmDialog({ title: "Reset Wording", message: "Go back to the template's wording? Your changes to the wording are lost.", confirmLabel: "Reset" })) && setBody(template.body || "")}><RotateCcw size={14} /> Reset Wording</Button>}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="space-y-4 lg:max-h-[68vh] lg:overflow-y-auto lg:pr-1">
            {groups.map(({ g, keys: ks }) => (
              <div key={g}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)]">{g === "Other" ? "Other Details" : g}</p>
                <div className="space-y-2.5">
                  {ks.map((k) => {
                    const locked = FROM_OFFER.has(k);
                    const changed = overrides[k] !== undefined;
                    const empty = missing.includes(k);
                    return (
                      <label key={k} className="block">
                        <span className="mb-1 flex items-center justify-between gap-2 text-[12px] text-[var(--color-text-muted)]">
                          <span className="flex items-center gap-1">{placeholderLabel(k)}{locked && <Lock size={11} className="text-[var(--color-text-faint)]" aria-label="From the offer" />}</span>
                          {changed && !locked && <button type="button" onClick={() => setValue(k, "")} className="text-[11px] text-[var(--color-red-hover)] hover:underline">Reset</button>}
                        </span>
                        <input
                          className={`${inputCls} ${empty ? "!border-[var(--color-amber)]" : ""}`}
                          value={locked ? computed[k] || "" : overrides[k] ?? computed[k] ?? ""}
                          readOnly={locked}
                          title={locked ? "From the offer - edit the offer to change it" : undefined}
                          placeholder={empty ? "Needed for the letter" : ""}
                          onChange={(e) => setValue(k, e.target.value)}
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <p className="text-[11px] text-[var(--color-text-faint)]"><Lock size={10} className="inline" /> comes from the offer: edit the offer to change it.</p>
          </div>

          <div className="min-w-0 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1"><Tabs tabs={[{ id: "preview", label: "Preview" }, { id: "edit", label: "Edit Wording" }]} value={tab} onChange={setTab} /></div>
              <Button variant="ghost" onClick={() => openPreviewTab(html)}><ExternalLink size={14} /> Open Full Page</Button>
            </div>
            {tab === "preview"
              ? <LetterPreview html={html} />
              : <RichEditor value={body} onChange={setBody} fields={PLACEHOLDERS} label="Letter Wording" minHeight={420} />}
            {tab === "edit" && <p className="text-[11px] text-[var(--color-text-faint)]">Words in {"{{double braces}}"} are filled in from the details. The letterhead (logo, header and footer) comes from the template.</p>}
          </div>
        </div>

        {missing.length > 0 && <Notice tone="warning">Still needed for the letter: {missing.map(placeholderLabel).join(", ")}.</Notice>}
        {err && <Notice>{err}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-3">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}><FileText size={14} /> {busy ? "Saving…" : "Save Letter"}</Button>
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------- templates -------------------------------- */

const today = isoDate();
const SAMPLE = (company) => ({
  offer: { name: "HR-OFF-2026-00001", applicant_name: "Priya Sharma", applicant_email: "priya.sharma@example.com", designation: "Software Engineer", company: company || "ETHX Softcon Pvt. Ltd.", custom_ctc: 1200000, offer_date: today, custom_joining_date: addDays(today, 30), custom_valid_till: addDays(today, 7) },
  applicant: { phone_number: "+91 98765 43210", custom_location: "Pune, Maharashtra" },
  opening: { department: "Engineering", employment_type: "Permanent", custom_work_mode: "Hybrid", location: "Pune" },
});
const BLANK = { template_name: "", company: "", is_default: 0, logo: "", header_text: "STRICTLY PRIVATE & CONFIDENTIAL", footer_text: "", probation_period: "6 months", notice_period: "60 days", signatory_name: "", signatory_designation: "HR Manager", body: DEFAULT_TEMPLATES[0].body, email_subject: DEFAULT_TEMPLATES[0].email_subject, email_body: DEFAULT_TEMPLATES[0].email_body };

/**
 * Offer letter templates for one company (its own and the all-company ones): the company given (super admin, Admin ›
 * Companies), else the client chosen in the sidebar, else the company an HR or admin account belongs to.
 * `uploaded` is the older uploaded Word / PDF formats, shown on a second tab.
 */
export function LetterTemplatesModal({ onClose, uploaded, company }) {
  const ready = useAsync(templatesReady, []);
  const list = useAsync(async () => {
    const co = await templateCompany(company);
    return { co, rows: await listLetterTemplates(co || undefined) };
  }, [company]);
  const co = list.data?.co || "";
  const [tab, setTab] = useState("templates");
  const [editing, setEditing] = useState(null); // { template } or { copy } or { new: true }

  async function remove(t) {
    if (!(await confirmDialog({ title: "Delete Template", message: `Delete "${t.template_name}"? Letters already prepared with it keep their wording.`, confirmLabel: "Delete", danger: true }))) return;
    try {
      await frappe.deleteDoc(LETTER_TEMPLATE, t.name);
      notify({ tone: "success", message: "Template deleted." });
      list.reload();
    } catch (x) {
      notify({ tone: "error", message: errMsg(x, "Couldn't delete the template.") });
    }
  }

  if (editing) {
    return <TemplateEditor existing={editing.template} start={editing.template || (editing.copy ? { ...editing.copy, template_name: `${editing.copy.template_name} (Copy)`, company: co || editing.copy.company, is_default: 0 } : { ...BLANK, company: co })} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />;
  }
  return (
    <Modal title={co ? `Offer Letter Templates · ${co}` : "Offer Letter Templates"} onClose={onClose} wide="xl">
      <div className="space-y-4">
        <Tabs tabs={[{ id: "templates", label: "Letter Templates", count: list.data?.rows.length }, ...(uploaded ? [{ id: "uploaded", label: "Uploaded Formats" }] : [])]} value={tab} onChange={setTab} />
        {tab === "uploaded" ? uploaded : ready.data === false ? (
          <Notice tone="info">Offer letter templates are added to the site the next time the Administrator signs in to HRMS 360.</Notice>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-2xl text-[12.5px] text-[var(--color-text-muted)]">Each template holds the letterhead, the letter wording with fields such as {"{{Candidate_Name}}"} and {"{{CTC}}"}, and the email that carries the letter. {co ? `Showing the templates for ${co} and those for all companies; ${co}'s default is picked first.` : "A template can be for one company or for all companies; the default is picked first."}</p>
              <Button onClick={() => setEditing({ new: true })}><Plus size={14} /> New Template</Button>
            </div>
            <Async state={list}>
              {({ rows }) => (rows.length === 0 ? <Notice tone="info">No templates yet. Use New Template to add {co || "your company"}'s offer letter.</Notice> : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {rows.map((t) => (
                    <div key={t.name} className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--color-text)]">{t.template_name}{Number(t.is_default) ? <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--color-text-muted)]"><Star size={10} /> Default</span> : null}</p>
                          <p className="text-[11.5px] text-[var(--color-text-faint)]">{t.company || "All companies"} · signed by {t.signatory_name || "HR Team"}{t.signatory_designation ? `, ${t.signatory_designation}` : ""}</p>
                        </div>
                        {t.logo ? <img src={t.logo} alt="" className="h-8 w-auto max-w-[110px] rounded bg-white object-contain p-0.5" /> : null}
                      </div>
                      <p className="line-clamp-2 text-[12px] text-[var(--color-text-muted)]">Email: {t.email_subject || "—"}</p>
                      <div className="mt-auto flex flex-wrap gap-2">
                        <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => setEditing({ template: t })}><Pencil size={13} /> Edit</Button>
                        <Button variant="ghost" className="!px-2.5 !py-1 text-[12px]" onClick={() => setEditing({ copy: t })}><Copy size={13} /> Duplicate</Button>
                        <Button variant="ghost" className="!px-2.5 !py-1 text-[12px]" onClick={() => openPreviewTab(letterDocument(t, fill(t.body, computedValues({ ...SAMPLE(t.company), template: t }))))}><ExternalLink size={13} /> Preview</Button>
                        <Button variant="ghost" className="ml-auto !px-2 !py-1 text-[12px] hover:!text-[var(--color-red-hover)]" onClick={() => remove(t)} aria-label={`Delete ${t.template_name}`}><Trash2 size={13} /></Button>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </Async>
          </>
        )}
      </div>
    </Modal>
  );
}

function TemplateEditor({ existing, start, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ ...BLANK, ...start, company: start.company || "", signatory_name: start.signatory_name || "" }));
  const [tab, setTab] = useState("letter");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const sample = useMemo(() => computedValues({ ...SAMPLE(f.company), template: f }), [f]);
  const unknown = placeholdersIn(f.body, f.email_subject, f.email_body).filter((k) => !PLACEHOLDERS.some((p) => p.key === k));
  const previewValues = { ...sample, ...Object.fromEntries(unknown.map((k) => [k, `[${placeholderLabel(k)}]`])) };
  const mail = letterEmail(f, previewValues);

  async function pickLogo(file) {
    if (!file) return;
    try { set("logo")(await readLogo(file)); } catch (x) { setErr(x.message); }
  }

  async function save() {
    setErr("");
    if (!f.template_name.trim()) return setErr("Give the template a name.");
    if (!cleanHtml(f.body).replace(/<[^>]+>/g, "").trim()) return setErr("Write the letter wording.");
    setBusy(true);
    try {
      await saveLetterTemplate(existing, { ...f, template_name: f.template_name.trim(), company: f.company || null });
      notify({ tone: "success", message: `Template "${f.template_name.trim()}" saved.` });
      onSaved();
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the template."));
      setBusy(false);
    }
  }

  return (
    <Modal title={existing ? `Edit Template · ${existing.template_name}` : "New Offer Letter Template"} onClose={onClose} wide="xl">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Template Name"><input className={inputCls} value={f.template_name} disabled={Boolean(existing)} onChange={(e) => set("template_name")(e.target.value)} placeholder="e.g. Offer Letter - Engineering" /></Field>
          <LinkField label="Company (Blank = All Companies)" linkDoctype="Company" value={f.company} onChange={set("company")} frappe={frappe} />
          <label className="flex items-center gap-2 self-end pb-2 text-[12.5px] text-[var(--color-text)]"><input type="checkbox" checked={Boolean(Number(f.is_default))} onChange={(e) => set("is_default")(e.target.checked ? 1 : 0)} /> Default template for {f.company || "all companies"}</label>
        </div>

        <Tabs tabs={[{ id: "letter", label: "Letter Wording" }, { id: "letterhead", label: "Letterhead & Terms" }, { id: "email", label: "Email" }, { id: "preview", label: "Preview" }]} value={tab} onChange={setTab} />

        {tab === "letter" && (
          <div className="space-y-2">
            <RichEditor value={f.body} onChange={set("body")} fields={PLACEHOLDERS} label="Letter Wording" minHeight={440} />
            <p className="text-[11.5px] text-[var(--color-text-faint)]">Use Insert Field to add details that are filled in for each offer. You can also type your own field, e.g. {"{{Shift_Timing}}"}; HR fills it in when preparing the letter.</p>
          </div>
        )}

        {tab === "letterhead" && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <Field label="Logo">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex h-16 w-44 items-center justify-center rounded-md border border-dashed border-[var(--color-border-strong)] bg-white p-1.5">{f.logo ? <img src={f.logo} alt="Logo" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-[#6b7280]">No logo</span>}</div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-[12.5px] text-[var(--color-text)] hover:border-[var(--color-red)]"><ImagePlus size={13} /> {f.logo ? "Change" : "Upload"}<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ""; }} /></label>
                  {f.logo && <button type="button" onClick={() => set("logo")("")} className="text-[12px] text-[var(--color-text-faint)] hover:text-[var(--color-red-hover)]"><X size={13} className="inline" /> Remove</button>}
                </div>
              </Field>
              <p className="text-[11px] text-[var(--color-text-faint)]">PNG or JPG, up to {MAX_LOGO_KB} KB. Shown at the top left of every page.</p>
              <Field label="Header Text (Top Right)"><input className={inputCls} value={f.header_text} onChange={(e) => set("header_text")(e.target.value)} placeholder="STRICTLY PRIVATE & CONFIDENTIAL" /></Field>
              <Field label="Footer Text"><textarea rows={2} className={inputCls} value={f.footer_text} onChange={(e) => set("footer_text")(e.target.value)} placeholder="Office address | hr@company.com" /></Field>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Probation Period"><input className={inputCls} value={f.probation_period} onChange={(e) => set("probation_period")(e.target.value)} placeholder="6 months" /></Field>
                <Field label="Notice Period"><input className={inputCls} value={f.notice_period} onChange={(e) => set("notice_period")(e.target.value)} placeholder="60 days" /></Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Signatory Name"><input className={inputCls} value={f.signatory_name} onChange={(e) => set("signatory_name")(e.target.value)} placeholder="HR Team" /></Field>
                <Field label="Signatory Designation"><input className={inputCls} value={f.signatory_designation} onChange={(e) => set("signatory_designation")(e.target.value)} placeholder="HR Manager" /></Field>
              </div>
              <p className="text-[11px] text-[var(--color-text-faint)]">These fill {"{{Probation_Period}}"}, {"{{Notice_Period}}"}, {"{{Signatory_Name}}"} and {"{{Signatory_Designation}}"}. HR can still change them for a single offer.</p>
            </div>
          </div>
        )}

        {tab === "email" && (
          <div className="space-y-3">
            <Field label="Email Subject"><input className={inputCls} value={f.email_subject} onChange={(e) => set("email_subject")(e.target.value)} /></Field>
            <RichEditor value={f.email_body} onChange={set("email_body")} fields={PLACEHOLDERS} label="Email Message" minHeight={300} />
            <p className="text-[11.5px] text-[var(--color-text-faint)]">The letter is attached to this email as a PDF. HR can still change the email before sending.</p>
          </div>
        )}

        {tab === "preview" && (
          <div className="space-y-3">
            <p className="text-[12px] text-[var(--color-text-muted)]">Shown with sample details for a made-up candidate.</p>
            <LetterPreview html={letterDocument(f, fill(f.body, previewValues))} height="60vh" />
            <div className="rounded-lg border border-[var(--color-border)] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)]">Email</p>
              <p className="mt-1 text-[13px] font-medium text-[var(--color-text)]">{mail.subject}</p>
              <div className={`${PAPER} mt-2 rounded-md p-4 text-[13px]`} style={{ fontFamily: "Arial, Helvetica, sans-serif" }} dangerouslySetInnerHTML={{ __html: cleanHtml(mail.message) }} />
            </div>
          </div>
        )}

        {err && <Notice>{err}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-3">
          <Button variant="ghost" onClick={onClose}>Back</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save Template"}</Button>
        </div>
      </div>
    </Modal>
  );
}
