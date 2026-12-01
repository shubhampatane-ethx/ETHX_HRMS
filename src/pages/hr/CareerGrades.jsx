// Employees › Grades & Roles: every employee's career track, grade and title against the career progression chart,
// with the next grade and the next title milestone. HR sets or corrects a track / grade / title, or promotes someone.
// The progression chart only drives this; it isn't shown.
import { useMemo, useState } from "react";
import { ArrowUpRight, Eraser, Pencil, Search, Sparkles } from "lucide-react";
import { Button } from "../../components/ui/primitives";
import { Async, chipCls, Field, Grid, inputCls, Modal, Notice } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, isoDate, isWeekendDay, money, nextWorkday, useAsync, weekendMsg } from "../../lib/employeePortal";
import { GRADE_SEQUENCE, normGrade, normRole, rowOf, TRACKS, titlesFor } from "../../lib/gradeChart";
import { defaultTitle, deleteDesignations, loadCareer, promote, setCareer, standing, unusedExtraDesignations } from "../../lib/careerProgress";
import { MIN_ANNUAL_CTC } from "../../lib/peopleSetup";
import { confirmDialog, notify } from "../../components/ui/dialogs";

const FILTERS = [
  ["all", "Everyone", () => true],
  ["due", "Due for Promotion", (e) => e.due],
  ["notrack", "No Track", (e) => !e.track],
  ["nograde", "No Grade", (e) => !e.onLadder],
  ["differs", "Title Differs From Standard", (e) => e.onLadder && (e.track || e.suggestedTrack) && !e.matches],
];
const tag = "inline-flex rounded px-1.5 py-px text-[10.5px] font-semibold";
const amber = `${tag} bg-[color-mix(in_srgb,var(--color-amber)_15%,transparent)] text-[var(--color-amber)]`;
const iconBtn = "inline-flex h-7 items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]";

export default function CareerGrades() {
  const data = useAsync(loadCareer, []);
  const [q, setQ] = useState("");
  const [track, setTrack] = useState("");
  const [filter, setFilter] = useState("all");
  const [modal, setModal] = useState(null);
  // Designations that aren't ETHX's own (e.g. ERPNext's built-in defaults) and that nobody uses.
  const extra = useAsync(() => unusedExtraDesignations().catch(() => []), []);

  async function cleanDesignations() {
    const names = extra.data || [];
    if (!(await confirmDialog({ title: "Delete Unused Designations", message: `These ${names.length} designation(s) aren't ETHX's own and no employee or job opening uses them. Delete them permanently? This can't be undone.\n\n${names.join(", ")}`, confirmLabel: "Delete", tone: "danger" }))) return;
    setBusy(true);
    const r = await deleteDesignations(names);
    setBusy(false);
    notify({ tone: r.failed.length ? "warning" : "success", title: `${r.deleted.length} designation(s) deleted`, message: r.failed.length ? `Kept: ${r.failed.map((x) => `${x.name} (${x.why})`).join(", ")}` : undefined });
    extra.reload();
  }
  const [busy, setBusy] = useState(false);

  const list = data.data || [];
  const needle = q.trim().toLowerCase();
  const test = FILTERS.find(([id]) => id === filter)[2];
  const rows = list
    .filter(test)
    .filter((e) => !track || (e.track || e.suggestedTrack) === track)
    .filter((e) => !needle || [e.employee_name, e.name, e.designation, e.department, e.grade].some((v) => String(v || "").toLowerCase().includes(needle)));
  const suggested = useMemo(() => list.filter((e) => !e.track && e.suggestedTrack), [list]);

  async function applySuggested() {
    if (!(await confirmDialog({ title: "Set Suggested Career Tracks", message: `Set the career track for ${suggested.length} employee(s) from their current title?\n\n${suggested.slice(0, 12).map((e) => `${e.employee_name}: ${e.suggestedTrack}`).join("\n")}${suggested.length > 12 ? "\n…" : ""}`, confirmLabel: "Set Tracks" }))) return;
    setBusy(true);
    let done = 0;
    const failed = [];
    for (const e of suggested) {
      try { await setCareer(e, { track: e.suggestedTrack }); done += 1; } catch (x) { failed.push(`${e.employee_name}: ${errMsg(x, "refused")}`); }
    }
    setBusy(false);
    notify({ tone: failed.length ? "warning" : "success", title: `${done} career track(s) set`, message: failed.length ? failed.join("; ") : undefined });
    data.reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4">
        <div>
          <h3 className="text-[15px] font-semibold text-[var(--color-text)]">Grades &amp; Roles</h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">Each employee's career track, grade and title, with their next grade and target position. HR sets, corrects or promotes.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(extra.data || []).length > 0 && <Button variant="secondary" disabled={busy} onClick={cleanDesignations} title={`Not ETHX designations and unused: ${extra.data.join(", ")}`}><Eraser size={14} /> Remove {extra.data.length} Unused Designation{extra.data.length === 1 ? "" : "s"}</Button>}
          {suggested.length > 0 && <Button variant="secondary" disabled={busy} onClick={applySuggested}><Sparkles size={14} /> {busy ? "Setting…" : `Set ${suggested.length} Suggested Track${suggested.length === 1 ? "" : "s"}`}</Button>}
        </div>
      </div>

      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(220px,1fr)_220px]">
          <div className="relative"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" /><input className={`${inputCls} pl-8`} placeholder="Search name, title, department, grade…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className={inputCls} value={track} onChange={(e) => setTrack(e.target.value)} aria-label="Career track"><option value="">All Tracks</option>{TRACKS.map((t) => <option key={t}>{t}</option>)}</select>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">{FILTERS.map(([id, label, t]) => <button key={id} type="button" onClick={() => setFilter(id)} className={chipCls(filter === id)}>{label}<span className="ml-1.5 text-[var(--color-text-faint)]">{list.filter(t).length}</span></button>)}</div>
        <Async state={data}>
          {() => <Grid rows={rows} empty={list.length ? "No one matches." : "No active employees."} columns={[
            { key: "employee_name", label: "Employee", render: (e) => <span><b className="font-medium text-[var(--color-text)]">{e.employee_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[e.name, e.department].filter(Boolean).join(" · ")}</span></span> },
            { key: "track", label: "Career Track", render: (e) => e.track || (e.suggestedTrack ? <span title="Not set yet - suggested from their title"><span className="text-[var(--color-text-muted)]">{e.suggestedTrack}</span> <span className={amber}>Suggested</span></span> : <span className="text-[var(--color-text-faint)]">Not set</span>) },
            { key: "grade", label: "Grade", render: (e) => e.onLadder ? <span><b className="font-semibold tabular-nums">{e.grade}</b>{e.band && <span className="block text-[11px] text-[var(--color-text-faint)]">{e.band.exp} yrs</span>}</span> : e.grade ? <span className={amber} title="Not a grade on the ladder">{e.grade}</span> : <span className="text-[var(--color-text-faint)]">Not set</span> },
            { key: "designation", label: "Current Title", render: (e) => <span>{e.designation || <span className="text-[var(--color-text-faint)]">Not set</span>}{!e.matches && e.chartTitles.length > 0 && <span className="mt-0.5 block text-[11px] text-[var(--color-amber)]">Standard: {e.chartTitles.join(" / ")}</span>}</span> },
            { key: "next", label: "Next Grade", render: (e) => (e.next ? <span>{e.next}{e.due ? <span className={`${tag} ml-1.5 bg-[color-mix(in_srgb,var(--color-green)_15%,transparent)] text-[var(--color-green)]`}>Due</span> : e.dueFrom ? <span className="block text-[11px] text-[var(--color-text-faint)]">from {dmy(e.dueFrom)}</span> : null}</span> : "—") },
            { key: "target", label: "Target Position", render: (e) => e.target ? <span><span className="text-[var(--color-text)]">{e.target.titles.join(" / ")}</span><span className="block text-[11px] text-[var(--color-text-faint)]">at {e.target.grade}</span></span> : <span className="text-[var(--color-text-faint)]">{e.onLadder && (e.track || e.suggestedTrack) ? "Top of track" : "—"}</span> },
            { key: "lastPromotion", label: "Last Promotion", render: (e) => (e.lastPromotion ? dmy(e.lastPromotion) : <span className="text-[var(--color-text-faint)]">None</span>) },
            { key: "_a", label: "", render: (e) => (
              <div className="flex justify-end gap-1.5 whitespace-nowrap">
                <button type="button" className={iconBtn} title="Set or correct track, grade and title" onClick={() => setModal({ mode: "edit", emp: e })}><Pencil size={13} /> Edit</button>
                {e.onLadder && e.next && <button type="button" className={iconBtn} title="Promote to a higher grade" onClick={() => setModal({ mode: "promote", emp: e })}><ArrowUpRight size={13} /> Promote</button>}
              </div>
            ) },
          ]} />}
        </Async>
        <p className="mt-3 text-[11px] text-[var(--color-text-faint)]">Due for promotion: time in the current grade (since the last promotion or joining) has reached the grade's minimum role maturity. Decimal grades (B1.1, B1.2…) are steps that keep the grade's title; the target position is the next title on the track. Experience bands are references for HR review.</p>
      </div>

      {modal && <CareerModal mode={modal.mode} emp={modal.emp} onClose={() => setModal(null)} onSaved={(msg) => { setModal(null); notify({ tone: "success", title: msg }); data.reload(); }} />}
    </div>
  );
}

/** Set / correct an employee's track, grade and title, or promote them. */
export function CareerModal({ mode, emp, onClose, onSaved }) {
  const promoting = mode === "promote";
  const startTrack = emp.track || emp.suggestedTrack || "";
  const startGrade = promoting ? emp.next : emp.grade;
  const [f, setF] = useState({
    track: startTrack,
    grade: normGrade(startGrade) || "",
    title: startTrack && normGrade(startGrade) ? defaultTitle(startTrack, startGrade, emp.designation) : emp.designation || "",
    date: isWeekendDay(isoDate()) ? nextWorkday(isoDate()) : isoDate(),
    ctc: "",
  });
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const chartTitles = f.track && f.grade ? titlesFor(f.track, f.grade) : [];
  const row = rowOf(f.grade);
  const typed = custom || (f.title && chartTitles.length > 0 && !chartTitles.some((t) => normRole(t) === normRole(f.title)));
  const choose = (patch) => {
    const next = { ...f, ...patch };
    // A new track or grade brings the chart's title for it (unless HR is typing their own).
    if (("track" in patch || "grade" in patch) && !custom && next.track && next.grade) next.title = defaultTitle(next.track, next.grade, emp.designation);
    setF(next);
  };
  const grades = promoting ? GRADE_SEQUENCE.slice(GRADE_SEQUENCE.indexOf(emp.grade) + 1) : GRADE_SEQUENCE;

  async function submit(e) {
    e.preventDefault();
    if (!f.track) return setErr("Choose the career track.");
    if (!f.grade) return setErr("Choose the grade.");
    if (!f.title.trim()) return setErr("Choose or type the title.");
    if (promoting) {
      if (isWeekendDay(f.date)) return setErr(weekendMsg("The promotion date"));
      if (f.ctc && Number(f.ctc) < MIN_ANNUAL_CTC) return setErr(`Enter the revised CTC as a yearly amount (at least ${money(MIN_ANNUAL_CTC)}).`);
      if (!(await confirmDialog({ title: "Promote", message: `${emp.employee_name}: ${emp.grade} → ${f.grade}${f.title !== emp.designation ? `, ${emp.designation || "no title"} → ${f.title}` : ""}${f.ctc ? `, revised CTC ${money(f.ctc)}` : ""}, effective ${dmy(f.date)}.${f.date > isoDate() ? "\n\nThe date is in the future, so it is saved as a draft - submit it on the day from Lifecycle › Promotions." : ""}`, confirmLabel: "Promote" }))) return;
    }
    setBusy(true);
    setErr("");
    try {
      if (promoting) {
        const r = await promote(emp, { grade: f.grade, title: f.title.trim(), date: f.date, ctc: f.ctc ? Number(f.ctc) : 0, track: f.track });
        onSaved(r.submitted ? `${emp.employee_name} promoted to ${f.grade} (${r.name}).` : `Promotion ${r.name} saved as a draft - submit it on ${dmy(f.date)}.`);
      } else {
        await setCareer(emp, { track: f.track, grade: f.grade, title: f.title.trim() });
        onSaved(`${emp.employee_name}: ${f.track} · ${f.grade} · ${f.title.trim()}.`);
      }
    } catch (x) {
      setErr(x instanceof Error && !x.response ? x.message : errMsg(x, promoting ? "Couldn't save the promotion." : "Couldn't update the employee."));
      setBusy(false);
    }
  }

  const now = standing(emp);
  return (
    <Modal title={`${promoting ? "Promote" : "Grade & Role"} · ${emp.employee_name}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-[12px] sm:grid-cols-4">
          {[["Current Title", emp.designation || "—"], ["Current Grade", emp.grade || "—"], ["Career Track", emp.track || (emp.suggestedTrack ? `${emp.suggestedTrack} (suggested)` : "—")], ["Next Grade · Target", now.next ? `${now.next}${now.target ? ` · ${now.target.titles.join(" / ")}` : ""}` : "—"]].map(([k, v]) => (
            <div key={k}><span className="block text-[11px] text-[var(--color-text-muted)]">{k}</span><span className="text-[var(--color-text)]">{v}</span></div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Career Track"><select required className={inputCls} value={f.track} onChange={(e) => choose({ track: e.target.value })}><option value="">Choose…</option>{TRACKS.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label={promoting ? "New Grade" : "Grade"} hint={row ? `Reference: ${row.exp} yrs experience, ${row.maturity} yrs role maturity` : undefined}>
            <select required className={inputCls} value={f.grade} onChange={(e) => choose({ grade: e.target.value })}><option value="">Choose…</option>{grades.map((g) => <option key={g} value={g}>{g}{titlesFor(f.track, g).length && !g.includes(".") ? ` - ${titlesFor(f.track, g).join(" / ")}` : g.includes(".") ? " (step)" : ""}</option>)}</select>
          </Field>
        </div>
        <Field label={promoting ? "New Title" : "Title (Designation)"} hint={chartTitles.length ? `Standard title${chartTitles.length > 1 ? "s" : ""} for ${f.track} at ${f.grade}: ${chartTitles.join(" / ")}` : f.track && f.grade ? `There's no standard ${f.track} title at ${f.grade} - type the title HR agreed.` : undefined}>
          {chartTitles.length > 0 && !typed ? (
            <div className="flex gap-2">
              <select className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })}>{chartTitles.map((t) => <option key={t}>{t}</option>)}</select>
              <Button type="button" variant="ghost" className="shrink-0 !text-[12px]" onClick={() => setCustom(true)}>Type Another</Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input required className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Technical Consultant" />
              {chartTitles.length > 0 && <Button type="button" variant="ghost" className="shrink-0 !text-[12px]" onClick={() => { setCustom(false); setF({ ...f, title: chartTitles[0] }); }}>Use Standard Title</Button>}
            </div>
          )}
        </Field>
        {promoting && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Effective Date"><input type="date" required className={inputCls} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="Revised CTC (₹/Yr, Optional)"><input type="number" min="0" className={inputCls} value={f.ctc} onChange={(e) => setF({ ...f, ctc: e.target.value })} placeholder="Leave empty if pay doesn't change" /></Field>
          </div>
        )}
        <p className="text-[11px] text-[var(--color-text-faint)]">{promoting ? "Saved as an Employee Promotion. On or after its date it is submitted, which updates the employee's grade and title; the promotion stays in their history." : "Corrects the record directly (no promotion is recorded). Use Promote for a real move up."} A new grade or title is added to HRMS the first time it is used.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : promoting ? "Promote" : "Save"}</Button></div>
      </form>
    </Modal>
  );
}
