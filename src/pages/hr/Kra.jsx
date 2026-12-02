// HR › Performance › KRA Reviews and KRA Templates: the ETHX KRA process (lib/kra.js, lib/kraSetup.js).
// HR starts a cycle (each employee gets their grade's template and their reporting manager as reviewer), follows every
// review through its stages, and can open and correct any sheet.
import { useMemo, useState } from "react";
import { Copy, FileSpreadsheet, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button, DateField } from "../../components/ui/primitives";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice, Panel, Stat } from "../../components/employee/EmployeeShell";
import { errMsg, listTry, useAsync } from "../../lib/employeePortal";
import { createReviews, getReview, hrSaveReview, KRA_AREAS, KRA_STAGES, listReviews, listTemplates, nextStep, saveTemplate, scaleOf, templateForGrade } from "../../lib/kra";
import { KraSheet } from "../../components/KraSheet";
import { RowMenu } from "../../components/ui/RowMenu";

const SetupNote = () => <Notice tone="info">The KRA process is set up on the server the next time the Administrator signs in (KRA templates, reviews and scoring). Until then this tab has nothing to show.</Notice>;
const STAGE_TONE = { Draft: "var(--color-text-muted)", "Self Appraisal": "var(--color-amber)", "Manager Review": "#2563eb", Completed: "var(--color-green)", Acknowledged: "var(--color-green)" };
export const StagePill = ({ stage }) => <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${STAGE_TONE[stage] || "var(--color-text-muted)"} 14%, transparent)`, color: STAGE_TONE[stage] || "var(--color-text-muted)" }}>{stage}</span>;
export const RatingCell = ({ r }) => { const s = Number(r.final_score) ? scaleOf(r.final_score) : null; return s ? <span><b className="tabular-nums" style={{ color: s.tone }}>{Number(r.final_score).toFixed(2)}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{r.rating_label || s.label}</span></span> : <span className="text-[var(--color-text-faint)]">—</span>; };

/** ETHX's appraisal year runs April to March. */
function currentCycle() {
  const d = new Date();
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return { name: `FY ${y}-${String(y + 1).slice(2)}`, start: `${y}-04-01`, end: `${y + 1}-03-31` };
}

/* --------------------------------- reviews --------------------------------- */

export function KraReviews() {
  const all = useAsync(() => listReviews().then((r) => ({ ok: true, rows: r })).catch(() => ({ ok: false, rows: [] })), []);
  const [cycle, setCycle] = useState("");
  const [stage, setStage] = useState("all");
  const [open, setOpen] = useState(null);
  const [starting, setStarting] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <Async state={all}>
      {({ ok, rows }) => {
        if (!ok) return <SetupNote />;
        const cycles = [...new Set(rows.map((r) => r.cycle_name))].sort().reverse();
        const cur = cycle || cycles[0] || "";
        const inCycle = rows.filter((r) => r.cycle_name === cur);
        const shown = inCycle.filter((r) => stage === "all" || r.status === stage);
        const done = inCycle.filter((r) => ["Completed", "Acknowledged"].includes(r.status) && Number(r.final_score));
        const avg = done.length ? done.reduce((n, r) => n + Number(r.final_score), 0) / done.length : 0;
        return (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex items-end gap-3">
                <Field label="Cycle"><select className={`${inputCls} !w-48`} value={cur} onChange={(e) => setCycle(e.target.value)}>{cycles.length === 0 && <option value="">No cycles yet</option>}{cycles.map((c) => <option key={c}>{c}</option>)}</select></Field>
              </div>
              <Button onClick={() => setStarting(true)}><Plus size={14} /> Start a Cycle</Button>
            </div>
            {msg && <Notice tone="info">{msg}</Notice>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat icon={Users} label="Reviews" value={inCycle.length} sub={cur || "Start a cycle to begin"} />
              <Stat icon={FileSpreadsheet} label="Waiting for Employees" value={inCycle.filter((r) => ["Self Appraisal", "Completed"].includes(r.status)).length} sub="Self appraisal or acknowledgement" accent="var(--color-amber)" />
              <Stat icon={FileSpreadsheet} label="Waiting for Managers" value={inCycle.filter((r) => ["Draft", "Manager Review"].includes(r.status)).length} sub="Targets or review" accent="#2563eb" />
              <Stat icon={FileSpreadsheet} label="Average Rating" value={done.length ? avg.toFixed(2) : "—"} sub={`${done.length} rated · ${inCycle.filter((r) => Number(r.pip_required)).length} on improvement plan`} accent="var(--color-green)" />
            </div>
            <Panel title="KRA Reviews" hint="Each review moves Draft → Self Appraisal → Manager Review → Completed → Acknowledged. Managers and employees work on theirs from My KRA.">
              <div className="mb-4 flex flex-wrap gap-1.5">{["all", ...KRA_STAGES].map((s) => <button key={s} type="button" onClick={() => setStage(s)} className={chipCls(stage === s)}>{s === "all" ? "All" : s}<span className="ml-1.5 text-[var(--color-text-faint)]">{s === "all" ? inCycle.length : inCycle.filter((r) => r.status === s).length}</span></button>)}</div>
              <Grid rows={shown} empty={cur ? "No reviews at this stage." : "No KRA cycle yet. Start one to create reviews."} columns={[
                { key: "employee_name", label: "Employee", render: (r) => <button type="button" onClick={() => setOpen(r)} className="text-left hover:underline"><b className="font-medium">{r.employee_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[r.employee, r.designation].filter(Boolean).join(" · ")}</span></button> },
                { key: "grade", label: "Grade", render: (r) => r.grade || "—" },
                { key: "manager", label: "People Manager", render: (r) => r.manager_user || <span className="text-[var(--color-amber)]">Not set</span> },
                { key: "status", label: "Stage", render: (r) => <span><StagePill stage={r.status} /><span className="block text-[11px] text-[var(--color-text-faint)]">{nextStep(r)}</span></span> },
                { key: "final", label: "Final Rating", render: (r) => <RatingCell r={r} /> },
                { key: "_a", label: "", render: (r) => <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => setOpen(r)}>Open</Button> },
              ]} />
            </Panel>
            {open && <HrReviewModal row={open} onClose={() => setOpen(null)} onSaved={(text) => { setOpen(null); setMsg(text); all.reload(); }} />}
            {starting && <StartCycleModal onClose={() => setStarting(false)} onDone={(text, name) => { setStarting(false); setMsg(text); setCycle(name); all.reload(); }} />}
          </div>
        );
      }}
    </Async>
  );
}

function HrReviewModal({ row, onClose, onSaved }) {
  const doc = useAsync(() => getReview(row.name), [row.name]);
  const [value, setValue] = useState(null);
  const [status, setStatus] = useState(row.status);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const v = value || doc.data;
  async function save() {
    setBusy(true);
    setErr("");
    try {
      const patch = { status, items: v.items };
      for (const k of ["org_contribution", "trainings", "certifications", "initiatives", "strengths", "improvement_areas", "training_needs", "career_goals", "manager_comments", "employee_comments", "pip_required", "pip_plan"]) patch[k] = v[k] ?? null;
      await hrSaveReview(row, patch);
      onSaved(`${row.employee_name}'s review saved (${status}).`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the review."));
      setBusy(false);
    }
  }
  return (
    <Modal title={`KRA Review · ${row.employee_name} · ${row.cycle_name}`} onClose={onClose} wide="xl">
      {doc.error && <Notice>{errMsg(doc.error, "Couldn't open the review.")}</Notice>}
      {!v ? <p className="py-8 text-center text-[13px] text-[var(--color-text-muted)]">Loading…</p> : (
        <div className="space-y-4">
          <KraSheet review={v} value={v} onChange={setValue} mode="hr" />
          {err && <Notice>{err}</Notice>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]">Stage <select className={`${inputCls} !w-auto`} value={status} onChange={(e) => setStatus(e.target.value)}>{KRA_STAGES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
            <Button type="button" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Review"}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function StartCycleModal({ onClose, onDone }) {
  const def = currentCycle();
  const data = useAsync(async () => {
    const [templates, employees] = await Promise.all([
      listTemplates(),
      listTry("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name", "designation", "department", "grade", "reports_to", "custom_is_contractor"], orderBy: "employee_name asc" }, ["name", "employee_name", "designation", "department", "grade", "reports_to"]),
    ]);
    return { templates, employees: employees.filter((e) => !Number(e.custom_is_contractor)) };
  }, []);
  const [f, setF] = useState({ cycle: def.name, start: def.start, end: def.end, dept: "", fallback: "" });
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState(null);
  const d = data.data;
  const people = useMemo(() => (d ? d.employees.filter((e) => !f.dept || e.department === f.dept) : []), [d, f.dept]);
  const chosen = picked ?? new Set(people.map((e) => e.name));
  const toggle = (id) => { const n = new Set(chosen); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  async function submit(e) {
    e.preventDefault();
    if (!f.cycle.trim()) return setErr("Name the cycle.");
    if (!chosen.size) return setErr("Choose at least one employee.");
    setBusy(true);
    setErr("");
    try {
      const out = await createReviews({ cycle: f.cycle.trim(), start: f.start, end: f.end, employees: d.employees.filter((x) => chosen.has(x.name)), templates: d.templates, fallback: f.fallback });
      setResult(out);
    } catch (x) {
      setErr(errMsg(x, "Couldn't start the cycle."));
    }
    setBusy(false);
  }
  if (result) {
    return (
      <Modal title="Cycle Started" onClose={() => onDone(`${result.created} review(s) created for ${f.cycle}.`, f.cycle)}>
        <p className="text-[13px] text-[var(--color-text)]">{result.created} review(s) created. Each manager now sets targets for their reports from My KRA.</p>
        {result.skipped.length > 0 && <div className="mt-3"><p className="text-[12px] font-medium text-[var(--color-text)]">Skipped</p><ul className="mt-1 list-disc pl-5 text-[12px] text-[var(--color-text-muted)]">{result.skipped.map((s) => <li key={s}>{s}</li>)}</ul></div>}
        {result.failed.length > 0 && <div className="mt-3"><Notice>{`Not created: ${result.failed.join("; ")}`}</Notice></div>}
        <div className="mt-4 flex justify-end"><Button onClick={() => onDone(`${result.created} review(s) created for ${f.cycle}.`, f.cycle)}>Done</Button></div>
      </Modal>
    );
  }
  return (
    <Modal title="Start a KRA Cycle" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Cycle Name"><input required className={inputCls} value={f.cycle} onChange={(e) => setF({ ...f, cycle: e.target.value })} /></Field>
          <DateField label="Period From" value={f.start} onChange={(v) => setF({ ...f, start: v })} required />
          <DateField label="Period To" value={f.end} onChange={(v) => setF({ ...f, end: v })} required />
        </div>
        {!d ? <p className="text-[13px] text-[var(--color-text-muted)]">{data.error ? errMsg(data.error, "Couldn't load templates and employees.") : "Loading…"}</p> : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Department"><select className={inputCls} value={f.dept} onChange={(e) => { setF({ ...f, dept: e.target.value }); setPicked(null); }}><option value="">All departments</option>{[...new Set(d.employees.map((e) => e.department).filter(Boolean))].sort().map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Template When No Grade Matches"><select className={inputCls} value={f.fallback} onChange={(e) => setF({ ...f, fallback: e.target.value })}><option value="">None (skip them)</option>{d.templates.map((t) => <option key={t.name} value={t.name}>{t.template_name}</option>)}</select></Field>
            </div>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-[var(--color-border)]">
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-[var(--color-surface-2)] text-[10.5px] uppercase tracking-wide text-[var(--color-text-faint)]"><tr>
                  <th className="px-3 py-2 text-left"><input type="checkbox" checked={people.length > 0 && people.every((e) => chosen.has(e.name))} onChange={(e) => setPicked(e.target.checked ? new Set(people.map((x) => x.name)) : new Set())} /></th>
                  <th className="px-3 py-2 text-left font-semibold">Employee</th><th className="px-3 py-2 text-left font-semibold">Grade</th><th className="px-3 py-2 text-left font-semibold">Template</th><th className="px-3 py-2 text-left font-semibold">Manager</th>
                </tr></thead>
                <tbody>{people.map((e) => { const t = templateForGrade(d.templates, e.grade); return (
                  <tr key={e.name} className="border-t border-[var(--color-border)]">
                    <td className="px-3 py-1.5"><input type="checkbox" checked={chosen.has(e.name)} onChange={() => toggle(e.name)} /></td>
                    <td className="px-3 py-1.5">{e.employee_name}<span className="block text-[11px] text-[var(--color-text-faint)]">{e.designation}</span></td>
                    <td className="px-3 py-1.5">{e.grade || <span className="text-[var(--color-amber)]">Not set</span>}</td>
                    <td className="px-3 py-1.5">{t ? t.template_name : f.fallback ? <span className="text-[var(--color-text-muted)]">{d.templates.find((x) => x.name === f.fallback)?.template_name} (fallback)</span> : <span className="text-[var(--color-amber)]">None - skipped</span>}</td>
                    <td className="px-3 py-1.5">{e.reports_to ? d.employees.find((x) => x.name === e.reports_to)?.employee_name || e.reports_to : <span className="text-[var(--color-amber)]">Not set</span>}</td>
                  </tr>); })}</tbody>
              </table>
            </div>
            <p className="text-[11.5px] text-[var(--color-text-muted)]">{chosen.size} selected. Each gets the KRAs of their grade's template; their Reports To becomes the reviewing manager. Employees without a manager can still be reviewed by HR.</p>
          </>
        )}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !d}>{busy ? "Creating…" : "Create Reviews"}</Button></div>
      </form>
    </Modal>
  );
}

/* -------------------------------- templates -------------------------------- */

export function KraTemplates() {
  const list = useAsync(() => listTemplates().then((r) => ({ ok: true, rows: r })).catch(() => ({ ok: false, rows: [] })), []);
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState("");
  return (
    <Async state={list}>
      {({ ok, rows }) => {
        if (!ok) return <SetupNote />;
        return (
          <Panel title="KRA Templates" hint="The KRAs for each grade band, under ETHX's five KPI areas. Weightages must add up to 100%." action={<Button onClick={() => setEdit({ template: null })}><Plus size={14} /> New Template</Button>}>
            {msg && <div className="mb-3"><Notice tone="info">{msg}</Notice></div>}
            <Grid rows={rows} empty="No templates yet." columns={[
              { key: "template_name", label: "Template", render: (t) => <span><b className="font-medium">{t.template_name}</b>{t.notes && <span className="block text-[11px] text-[var(--color-text-faint)]">{t.notes}</span>}</span> },
              { key: "grades", label: "Grades", render: (t) => t.grades || <span className="text-[var(--color-amber)]">None</span> },
              { key: "areas", label: "KPI Areas", render: (t) => <span className="text-[11.5px]">{[...new Set(t.items.map((r) => r.area))].map((a) => { const w = t.items.filter((r) => r.area === a && !Number(r.not_applicable)).reduce((n, r) => n + Number(r.weight || 0), 0); return `${a} ${w}%`; }).join(" · ")}</span> },
              { key: "total", label: "Total", render: (t) => { const w = t.items.reduce((n, r) => n + (Number(r.not_applicable) ? 0 : Number(r.weight) || 0), 0); return <span className={Math.abs(w - 100) > 0.01 ? "font-medium text-[var(--color-red-hover)]" : "text-[var(--color-green)]"}>{Math.round(w * 100) / 100}%</span>; } },
              { key: "status", label: "", render: (t) => (Number(t.disabled) ? <span className="text-[11px] text-[var(--color-text-faint)]">Disabled</span> : null) },
              { key: "_a", label: "", render: (t) => <div className="flex justify-end gap-1.5"><Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => setEdit({ template: t })}><Pencil size={13} /> Edit</Button><RowMenu items={[{ label: "Copy as New Template", icon: Copy, onClick: () => setEdit({ template: null, copyOf: t }) }]} /></div> },
            ]} />
            {edit && <TemplateModal {...edit} onClose={() => setEdit(null)} onSaved={(text) => { setEdit(null); setMsg(text); list.reload(); }} />}
          </Panel>
        );
      }}
    </Async>
  );
}

const blankRow = () => ({ area: KRA_AREAS[0], kra: "", weight: 0, not_applicable: 0, description: "", benchmark: 100, target: 100 });

function TemplateModal({ template, copyOf, onClose, onSaved }) {
  const src = template || copyOf;
  const [f, setF] = useState({ template_name: template ? template.template_name : copyOf ? `${copyOf.template_name} (Copy)` : "", grades: template?.grades || "", notes: src?.notes || "", disabled: Number(template?.disabled) === 1, items: (src?.items || [blankRow()]).map((r, i) => ({ ...r, _k: i })) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const total = f.items.reduce((n, r) => n + (Number(r.not_applicable) ? 0 : Number(r.weight) || 0), 0);
  const setRow = (k, field, v) => setF({ ...f, items: f.items.map((r) => (r._k === k ? { ...r, [field]: v } : r)) });
  async function submit(e) {
    e.preventDefault();
    if (f.items.some((r) => !String(r.kra).trim())) return setErr("Every row needs a KRA name.");
    if (Math.abs(total - 100) > 0.01) return setErr(`The weightages add up to ${Math.round(total * 100) / 100}%. They must make 100%.`);
    setBusy(true);
    setErr("");
    try {
      await saveTemplate(template, f);
      onSaved(`Template ${f.template_name} saved.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't save the template."));
      setBusy(false);
    }
  }
  const ci = "w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-1.5 py-1 text-[12px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]";
  return (
    <Modal title={template ? `Edit ${template.template_name}` : "New KRA Template"} onClose={onClose} wide="xl">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Template Name"><input required disabled={Boolean(template)} className={inputCls} value={f.template_name} onChange={(e) => setF({ ...f, template_name: e.target.value })} placeholder="e.g. Grade B1, B2" /></Field>
          <Field label="Grades" hint="Comma separated, e.g. B1, B1.1, B1.2"><input className={inputCls} value={f.grades} onChange={(e) => setF({ ...f, grades: e.target.value })} /></Field>
          <Field label="Notes"><input className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </div>
        <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
          <table className="w-full min-w-[980px] text-[12px]">
            <thead className="bg-[var(--color-surface-2)] text-[10.5px] uppercase tracking-wide text-[var(--color-text-faint)]"><tr>
              {["KPI Area", "KRA", "Weightage %", "NA", "Description of KRA", "Benchmark", "Target", ""].map((h) => <th key={h} className="px-2 py-2 text-left font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>{f.items.map((r) => (
              <tr key={r._k} className="border-t border-[var(--color-border)] align-top">
                <td className="w-44 px-2 py-1.5"><select className={ci} value={r.area} onChange={(e) => setRow(r._k, "area", e.target.value)}>{[...new Set([...KRA_AREAS, r.area])].map((a) => <option key={a}>{a}</option>)}</select></td>
                <td className="w-48 px-2 py-1.5"><input className={ci} value={r.kra} onChange={(e) => setRow(r._k, "kra", e.target.value)} /></td>
                <td className="w-20 px-2 py-1.5"><input type="number" step="any" min="0" className={ci} value={r.weight} onChange={(e) => setRow(r._k, "weight", Number(e.target.value))} /></td>
                <td className="w-10 px-2 py-1.5"><input type="checkbox" checked={Boolean(Number(r.not_applicable))} onChange={(e) => setRow(r._k, "not_applicable", e.target.checked ? 1 : 0)} /></td>
                <td className="px-2 py-1.5"><textarea rows={2} className={ci} value={r.description || ""} onChange={(e) => setRow(r._k, "description", e.target.value)} /></td>
                <td className="w-20 px-2 py-1.5"><input type="number" step="any" className={ci} value={r.benchmark ?? ""} onChange={(e) => setRow(r._k, "benchmark", Number(e.target.value))} /></td>
                <td className="w-20 px-2 py-1.5"><input type="number" step="any" className={ci} value={r.target ?? ""} onChange={(e) => setRow(r._k, "target", Number(e.target.value))} /></td>
                <td className="w-8 px-2 py-1.5"><button type="button" title="Remove Row" onClick={() => setF({ ...f, items: f.items.filter((x) => x._k !== r._k) })} className="text-[var(--color-text-muted)] hover:text-[var(--color-red-hover)]"><Trash2 size={14} /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="secondary" onClick={() => setF({ ...f, items: [...f.items, { ...blankRow(), _k: Date.now() }] })}><Plus size={14} /> Add KRA</Button>
          <p className={`text-[12.5px] font-medium ${Math.abs(total - 100) > 0.01 ? "text-[var(--color-red-hover)]" : "text-[var(--color-green)]"}`}>Total weightage: {Math.round(total * 100) / 100}%</p>
        </div>
        {template && <label className="flex items-center gap-2 text-[12px] text-[var(--color-text-muted)]"><input type="checkbox" checked={f.disabled} onChange={(e) => setF({ ...f, disabled: e.target.checked })} /> Disabled (not used for new cycles)</label>}
        <p className="text-[11.5px] text-[var(--color-text-faint)]">Changing a template affects reviews created from now on; reviews already started keep their KRAs.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Template"}</Button></div>
      </form>
    </Modal>
  );
}

