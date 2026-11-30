// The KRA review sheet, laid out like ETHX's "Performance review sheet": KRAs grouped by KPI area with weightage,
// description, benchmark and target, the self appraisal, the manager's review, % achieved, rating and weighted rating,
// then the review sections. `mode` decides what can be typed in:
//   targets - manager sets target and specific KRA (Draft)      self   - employee's self appraisal
//   review  - manager's remarks, achieved and review sections   ack    - employee's comments on the result
//   hr      - everything                                         view   - nothing
import { Fragment } from "react";
import { byArea, RATING_SCALE, scaleOf, score } from "../lib/kra";
import { dmy } from "../lib/employeePortal";

const cellInput = "w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-1.5 py-1 text-[12px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]";
const th = "border-b border-r border-[var(--color-border)] px-2 py-2 text-left text-[10.5px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]";
const td = "border-b border-r border-[var(--color-border)] px-2 py-2 align-top text-[12px]";
const num = (v) => (v === "" || v == null ? "" : Number(v));

const EDIT = {
  targets: { item: ["target", "specific_kra"], fields: [] },
  self: { item: ["self_remarks", "self_achieved"], fields: ["org_contribution", "trainings", "certifications", "initiatives", "career_goals", "training_needs"] },
  review: { item: ["manager_remarks", "manager_achieved"], fields: ["strengths", "improvement_areas", "training_needs", "career_goals", "manager_comments", "pip_required", "pip_plan"] },
  ack: { item: [], fields: ["employee_comments"] },
  hr: { item: ["target", "specific_kra", "self_remarks", "self_achieved", "manager_remarks", "manager_achieved"], fields: ["org_contribution", "trainings", "certifications", "initiatives", "strengths", "improvement_areas", "training_needs", "career_goals", "manager_comments", "employee_comments", "pip_required", "pip_plan"] },
  view: { item: [], fields: [] },
};

// Sheet9's review sections, and who fills them.
const SECTIONS = [
  ["org_contribution", "Org-Level Contribution", "Projects, internal projects, etc."],
  ["trainings", "Trainings", "Trainings attended this period"],
  ["certifications", "Certifications", "Certifications earned"],
  ["initiatives", "Initiatives", "Initiatives taken or led"],
  ["strengths", "Strengths and Contributions", "Recognition of strengths and positive contributions"],
  ["improvement_areas", "Areas for Improvement", "Where improvement is needed, with constructive feedback"],
  ["training_needs", "Training and Development Needs", "Training or development that would build skills"],
  ["career_goals", "Career Development and Goals", "Career aspirations and growth opportunities"],
  ["manager_comments", "Manager's Comments", ""],
  ["employee_comments", "Employee's Comments", ""],
];

export function RatingScale({ compact = false }) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${compact ? "" : "text-[11.5px]"}`}>
      {RATING_SCALE.map((s) => (
        <span key={s.rating} className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] px-2 py-1 text-[11px] text-[var(--color-text-muted)]">
          <b className="flex h-4 w-4 items-center justify-center rounded text-[10px] text-white" style={{ background: s.tone }}>{s.rating}</b>{s.achieved} · {s.label}
        </span>
      ))}
    </div>
  );
}

export function FinalRating({ value, label }) {
  const s = value ? scaleOf(value) : null;
  return (
    <div className="rounded-lg border border-[var(--color-border)] px-4 py-3 text-right">
      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)]">Final Rating</p>
      <p className="text-[22px] font-semibold tabular-nums" style={{ color: s?.tone || "var(--color-text-muted)" }}>{value ? Number(value).toFixed(2) : "—"}</p>
      <p className="text-[11.5px] text-[var(--color-text-muted)]">{value ? label || s?.label : "Rated after the manager's review"}</p>
    </div>
  );
}

/** `review` is the record; `value` the working copy ({ items, ...fields }); `onChange(next)` updates it. */
export function KraSheet({ review, value, onChange, mode = "view", showScores = true }) {
  const can = EDIT[mode] || EDIT.view;
  const scored = score(value.items || []);
  const items = showScores ? scored.rows : value.items || [];
  const setItem = (name, field, v) => onChange({ ...value, items: (value.items || []).map((r) => (r.name === name ? { ...r, [field]: v } : r)) });
  const set = (field, v) => onChange({ ...value, [field]: v });
  const groups = byArea(items);
  const editItem = (r, field, kind = "text") => {
    if (!can.item.includes(field) || Number(r.not_applicable)) {
      const v = r[field];
      return kind === "num" ? <span className="tabular-nums">{field === "target" ? v ?? "" : Number(v) ? v : ""}</span> : <span className="whitespace-pre-line">{v || ""}</span>;
    }
    return kind === "num"
      ? <input type="number" step="any" min="0" className={`${cellInput} w-20 tabular-nums`} value={r[field] ?? ""} onChange={(e) => setItem(r.name, field, num(e.target.value))} />
      : <textarea rows={2} className={`${cellInput} min-w-[180px]`} value={r[field] || ""} onChange={(e) => setItem(r.name, field, e.target.value)} />;
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto]">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-[var(--color-border)] p-3 text-[12.5px] sm:grid-cols-3">
          {[["Employee No", review.employee], ["Employee Name", review.employee_name], ["Designation", review.designation], ["Grade", review.grade], ["People Manager", review.manager_name || review.manager_user || review.manager], ["Cycle", `${review.cycle_name}${review.period_start ? ` (${dmy(review.period_start)} – ${dmy(review.period_end)})` : ""}`]].map(([k, v]) => (
            <div key={k}><dt className="text-[10.5px] uppercase tracking-wide text-[var(--color-text-faint)]">{k}</dt><dd className="font-medium text-[var(--color-text)]">{v || "—"}</dd></div>
          ))}
        </dl>
        {showScores && <FinalRating value={scored.final} label={review.rating_label} />}
      </div>
      <RatingScale />
      <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
        <table className="w-full min-w-[1250px] border-collapse">
          <thead className="bg-[var(--color-surface-2)]">
            <tr>
              <th className={th} rowSpan={2}>Sr.</th>
              <th className={th} rowSpan={2}>KRA</th>
              <th className={th} rowSpan={2}>Weightage</th>
              <th className={th} rowSpan={2}>Description of KRA</th>
              <th className={th} rowSpan={2}>Benchmark</th>
              <th className={th} rowSpan={2}>Target (By Mgr)</th>
              <th className={th} rowSpan={2}>Specific KRA (By Mgr)</th>
              <th className={`${th} text-center`} colSpan={2}>Self Appraisal</th>
              <th className={`${th} text-center`} colSpan={2}>Manager's Review</th>
              {showScores && <><th className={th} rowSpan={2}>% Achieved</th><th className={th} rowSpan={2}>Rating</th><th className={`${th} border-r-0`} rowSpan={2}>Weighted</th></>}
            </tr>
            <tr><th className={th}>Employee Remarks</th><th className={th}>Achieved</th><th className={th}>Manager Remarks</th><th className={th}>Achieved</th></tr>
          </thead>
          <tbody>
            {groups.map((g, gi) => (
              <Fragment key={g.area}>
                <tr className="bg-[color-mix(in_srgb,var(--color-surface-2)_70%,transparent)]">
                  <td className={`${td} font-semibold`}>{gi + 1}</td>
                  <td className={`${td} font-semibold text-[var(--color-text)]`} colSpan={1}>{g.area}</td>
                  <td className={`${td} font-semibold tabular-nums`}>{g.weight}%</td>
                  <td className={td} colSpan={showScores ? 11 : 8} />
                </tr>
                {g.rows.map((r, ri) => {
                  const na = Number(r.not_applicable);
                  return (
                    <tr key={r.name || `${g.area}-${ri}`} className={na ? "opacity-50" : ""}>
                      <td className={`${td} text-[var(--color-text-faint)]`}>{gi + 1}.{ri + 1}</td>
                      <td className={`${td} min-w-[150px] font-medium text-[var(--color-text)]`}>{r.kra}</td>
                      <td className={`${td} tabular-nums`}>{na ? "NA" : `${r.weight}%`}</td>
                      <td className={`${td} min-w-[220px] whitespace-pre-line text-[var(--color-text-muted)]`}>{r.description}</td>
                      <td className={`${td} tabular-nums`}>{r.benchmark}</td>
                      <td className={td}>{editItem(r, "target", "num")}</td>
                      <td className={td}>{editItem(r, "specific_kra")}</td>
                      <td className={td}>{editItem(r, "self_remarks")}</td>
                      <td className={td}>{editItem(r, "self_achieved", "num")}</td>
                      <td className={td}>{editItem(r, "manager_remarks")}</td>
                      <td className={td}>{editItem(r, "manager_achieved", "num")}</td>
                      {showScores && <>
                        <td className={`${td} tabular-nums`}>{na ? "" : `${r.pct_achieved}%`}</td>
                        <td className={td}>{na ? "" : <b className="inline-flex h-5 w-5 items-center justify-center rounded text-[11px] text-white" style={{ background: scaleOf(r.rating)?.tone }}>{r.rating}</b>}</td>
                        <td className={`${td} border-r-0 tabular-nums`}>{na ? "" : Number(r.weighted).toFixed(2)}</td>
                      </>}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
          {showScores && (
            <tfoot className="bg-[var(--color-surface-2)]">
              <tr><td className={td} /><td className={`${td} font-semibold`}>Final Score</td><td className={`${td} font-semibold tabular-nums`}>{groups.reduce((n, g) => n + g.weight, 0)}%</td><td className={td} colSpan={10}><span className="float-right font-semibold">Final Rating</span></td><td className={`${td} border-r-0 font-semibold tabular-nums`}>{scored.final ? scored.final.toFixed(2) : "—"}</td></tr>
            </tfoot>
          )}
        </table>
      </div>
      {items.length === 0 && <p className="text-[12px] text-[var(--color-text-muted)]">No KRAs on this review.</p>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {SECTIONS.filter(([f]) => can.fields.includes(f) || value[f]).map(([f, label, hint]) => (
          <label key={f} className="block">
            <span className="mb-1 block text-[12px] font-medium text-[var(--color-text)]">{label}{hint && <span className="ml-1.5 font-normal text-[var(--color-text-faint)]">{hint}</span>}</span>
            {can.fields.includes(f)
              ? <textarea rows={3} className={`${cellInput} !text-[12.5px]`} value={value[f] || ""} onChange={(e) => set(f, e.target.value)} />
              : <p className="min-h-[2.5rem] whitespace-pre-line rounded border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2 py-1.5 text-[12.5px] text-[var(--color-text-muted)]">{value[f]}</p>}
          </label>
        ))}
      </div>
      {(can.fields.includes("pip_required") || Number(value.pip_required)) ? (
        <div className="rounded-lg border border-[var(--color-border)] p-3">
          <label className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--color-text)]">
            <input type="checkbox" disabled={!can.fields.includes("pip_required")} checked={Boolean(Number(value.pip_required))} onChange={(e) => set("pip_required", e.target.checked ? 1 : 0)} /> Performance Improvement Plan Needed
            {showScores && scored.final > 0 && scored.final < 2 && !Number(value.pip_required) && <span className="text-[11.5px] font-normal text-[var(--color-amber)]">Suggested: the final rating is below 2</span>}
          </label>
          {Number(value.pip_required) ? (can.fields.includes("pip_plan")
            ? <textarea rows={3} className={`${cellInput} mt-2 !text-[12.5px]`} placeholder="Goals, support and review dates for the improvement plan" value={value.pip_plan || ""} onChange={(e) => set("pip_plan", e.target.value)} />
            : <p className="mt-2 whitespace-pre-line text-[12.5px] text-[var(--color-text-muted)]">{value.pip_plan}</p>) : null}
        </div>
      ) : null}
    </div>
  );
}
