// Family & dependants, education and previous employers on an employee's profile: shown to HR (Employees › details)
// and to the employee (My Profile), each list with Add, Edit and Remove. The caller decides how a list is saved -
// HR writes the Employee record, the employee goes through the ethx_my_records server rule.
import { useState } from "react";
import { Briefcase, GraduationCap, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button, DateField } from "../ui/primitives";
import { Field, inputCls, Modal, Notice } from "./EmployeeShell";
import { confirmDialog, notify } from "../ui/dialogs";
import { dmy, errMsg } from "../../lib/employeePortal";
import { EDUCATION_LEVELS, RELATIONSHIPS } from "../../lib/profileSetup";

const today = () => new Date().toISOString().slice(0, 10);
const ageOf = (iso) => {
  if (!iso) return null;
  const b = new Date(iso), n = new Date();
  return n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};
const monthsBetween = (a, b) => Math.max(0, (new Date(b) - new Date(a)) / (1000 * 60 * 60 * 24 * 30.4375));
const duration = (months) => {
  const m = Math.round(months);
  const y = Math.floor(m / 12), r = m % 12;
  return [y && `${y} yr${y === 1 ? "" : "s"}`, r && `${r} mo${r === 1 ? "" : "s"}`].filter(Boolean).join(" ") || "Less than a month";
};

/** Total prior experience from dated employers, counting overlapping periods once; and which rows overlap. */
function experienceOf(rows) {
  const dated = rows.map((r, i) => ({ i, a: r.custom_from_date, b: r.custom_to_date })).filter((r) => r.a && r.b && r.a <= r.b).sort((x, y) => (x.a < y.a ? -1 : 1));
  const overlaps = new Set();
  let months = 0, curA = null, curB = null, curI = null;
  for (const r of dated) {
    if (curB && r.a <= curB) {
      overlaps.add(r.i); overlaps.add(curI);
      if (r.b > curB) { curB = r.b; curI = r.i; }
    } else {
      if (curA) months += monthsBetween(curA, curB);
      curA = r.a; curB = r.b; curI = r.i;
    }
  }
  if (curA) months += monthsBetween(curA, curB);
  return { months, overlaps, dated: dated.length };
}

const Chip = ({ tone = "muted", children }) => (
  <span className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-px text-[10.5px] font-semibold ${tone === "red" ? "bg-[var(--color-red-wash)] text-[var(--color-red-hover)]" : tone === "amber" ? "bg-[color-mix(in_srgb,var(--color-amber)_15%,transparent)] text-[var(--color-amber)]" : tone === "green" ? "bg-[color-mix(in_srgb,var(--color-green)_14%,transparent)] text-[var(--color-green)]" : "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"}`}>{children}</span>
);

function Section({ icon: Icon, title, sub, count, onAdd, canEdit, addLabel, children }) {
  return (
    <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"><Icon size={15} /></span>
          <div>
            <h3 className="text-[13.5px] font-semibold text-[var(--color-text)]">{title}{count ? <span className="ml-1.5 text-[12px] font-normal text-[var(--color-text-faint)]">({count})</span> : null}</h3>
            {sub && <p className="text-[11.5px] text-[var(--color-text-muted)]">{sub}</p>}
          </div>
        </div>
        {canEdit && count > 0 && <Button variant="secondary" onClick={onAdd}><Plus size={14} /> {addLabel}</Button>}
      </div>
      {children}
    </section>
  );
}

function Empty({ text, canEdit, onAdd, addLabel }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
      <p className="text-[12.5px] text-[var(--color-text-muted)]">{text}</p>
      {canEdit && <Button variant="secondary" onClick={onAdd}><Plus size={14} /> {addLabel}</Button>}
    </div>
  );
}

function RowActions({ onEdit, onRemove }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <button type="button" onClick={onEdit} aria-label="Edit" className="rounded-md p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"><Pencil size={13} /></button>
      <button type="button" onClick={onRemove} aria-label="Remove" className="rounded-md p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-red-wash)] hover:text-[var(--color-red-hover)]"><Trash2 size={13} /></button>
    </span>
  );
}

const BLANK = {
  custom_family_members: { member_name: "", relationship: "", date_of_birth: "", phone: "", occupation: "", dependant: 0, emergency_contact: 0 },
  education: { qualification: "", level: "", school_univ: "", year_of_passing: "", class_per: "", maj_opt_subj: "" },
  external_work_history: { company_name: "", designation: "", custom_from_date: "", custom_to_date: "", address: "", contact: "", custom_reason_for_leaving: "" },
};
const NOUN = { custom_family_members: "Family Member", education: "Qualification", external_work_history: "Previous Employer" };

/** Checks a row before saving; returns the problem in plain words, or "". */
function problemOf(table, r) {
  if (table === "custom_family_members") {
    if (!r.member_name.trim()) return "Enter the family member's name.";
    if (!r.relationship) return "Choose the relationship.";
    if (r.date_of_birth && r.date_of_birth > today()) return "The date of birth can't be in the future.";
    if (r.phone && !/^[+\d][\d\s-]{6,}$/.test(r.phone.trim())) return "Enter a valid phone number.";
  } else if (table === "education") {
    if (!r.qualification.trim()) return "Enter the qualification, e.g. B.E. Computer Engineering.";
    if (!r.school_univ.trim()) return "Enter the school, college or university.";
    const y = Number(r.year_of_passing);
    if (r.year_of_passing && (!Number.isInteger(y) || y < 1950 || y > new Date().getFullYear() + 6)) return "Enter a valid year of passing.";
  } else {
    if (!r.company_name.trim()) return "Enter the company name.";
    if (r.custom_from_date && r.custom_to_date && r.custom_from_date > r.custom_to_date) return "The From date must be before the To date.";
    if (r.custom_to_date && r.custom_to_date > today()) return "The To date can't be in the future.";
  }
  return "";
}

function RowForm({ table, initial, onCancel, onSubmit }) {
  const [r, setR] = useState({ ...BLANK[table], ...Object.fromEntries(Object.entries(initial || {}).map(([k, v]) => [k, v ?? ""])) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setR((x) => ({ ...x, [k]: e?.target ? (e.target.type === "checkbox" ? (e.target.checked ? 1 : 0) : e.target.value) : e }));

  async function submit(e) {
    e.preventDefault();
    const p = problemOf(table, r);
    if (p) return setErr(p);
    setBusy(true); setErr("");
    try { await onSubmit(r); } catch (x) { setErr(errMsg(x, "Couldn't save. Try again.")); setBusy(false); }
  }

  return (
    <Modal title={`${initial ? "Edit" : "Add"} ${NOUN[table]}`} onClose={onCancel} wide>
      <form onSubmit={submit} className="space-y-3">
        {table === "custom_family_members" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Name *"><input className={inputCls} value={r.member_name} onChange={set("member_name")} required autoFocus /></Field>
            <Field label="Relationship *"><select className={inputCls} value={r.relationship} onChange={set("relationship")} required><option value="">Choose…</option>{RELATIONSHIPS.map((o) => <option key={o}>{o}</option>)}</select></Field>
            <DateField label="Date of Birth" value={r.date_of_birth} onChange={set("date_of_birth")} />
            <Field label="Phone"><input className={inputCls} type="tel" value={r.phone} onChange={set("phone")} placeholder="+91 98765 43210" /></Field>
            <Field label="Occupation"><input className={inputCls} value={r.occupation} onChange={set("occupation")} /></Field>
            <div className="flex flex-col justify-end gap-2 pb-1 text-[12.5px] text-[var(--color-text)]">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!Number(r.dependant)} onChange={set("dependant")} /> Dependant</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!Number(r.emergency_contact)} onChange={set("emergency_contact")} /> Emergency Contact</label>
            </div>
          </div>
        )}
        {table === "education" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Qualification *"><input className={inputCls} value={r.qualification} onChange={set("qualification")} required placeholder="e.g. B.E. Computer Engineering" autoFocus /></Field>
            <Field label="Level"><select className={inputCls} value={r.level} onChange={set("level")}><option value="">Choose…</option>{EDUCATION_LEVELS.map((o) => <option key={o}>{o}</option>)}</select></Field>
            <div className="sm:col-span-2"><Field label="School / College / University *"><input className={inputCls} value={r.school_univ} onChange={set("school_univ")} required /></Field></div>
            <Field label="Year of Passing"><input className={inputCls} inputMode="numeric" maxLength={4} value={r.year_of_passing} onChange={(e) => set("year_of_passing")(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 2019" /></Field>
            <Field label="Result (Grade / %)"><input className={inputCls} value={r.class_per} onChange={set("class_per")} placeholder="e.g. 8.2 CGPA or 76%" /></Field>
            <div className="sm:col-span-2"><Field label="Specialisation / Major Subjects"><input className={inputCls} value={r.maj_opt_subj} onChange={set("maj_opt_subj")} /></Field></div>
          </div>
        )}
        {table === "external_work_history" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Company *"><input className={inputCls} value={r.company_name} onChange={set("company_name")} required autoFocus /></Field>
            <Field label="Designation"><input className={inputCls} value={r.designation} onChange={set("designation")} /></Field>
            <DateField label="From Date" value={r.custom_from_date} onChange={set("custom_from_date")} />
            <DateField label="To Date" value={r.custom_to_date} onChange={set("custom_to_date")} />
            <Field label="Location"><input className={inputCls} value={r.address} onChange={set("address")} placeholder="City" /></Field>
            <Field label="Reference Contact"><input className={inputCls} value={r.contact} onChange={set("contact")} placeholder="Name and phone or email" /></Field>
            <div className="sm:col-span-2"><Field label="Reason for Leaving"><textarea rows={2} className={inputCls} value={r.custom_reason_for_leaving} onChange={set("custom_reason_for_leaving")} /></Field></div>
          </div>
        )}
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : initial ? "Save Changes" : `Add ${NOUN[table]}`}</Button></div>
      </form>
    </Modal>
  );
}

/**
 * records: { custom_family_members, education, external_work_history, available }; onSave(table, rows) saves one
 * whole list. hrView adds HR checks (overlapping employment). canEdit shows Add / Edit / Remove.
 */
/** `only` (a table name) shows just that section, as the HR profile does. */
export function ProfileRecords({ records, onSave, canEdit = true, hrView = false, who = "this employee", only }) {
  const showing = (t) => !only || only === t;
  const [editing, setEditing] = useState(null); // { table, index | null }
  const family = records?.custom_family_members || [];
  const education = records?.education || [];
  const work = records?.external_work_history || [];
  const exp = experienceOf(work);
  const ready = records?.available !== false;

  async function save(table, rows, msg) {
    await onSave(table, rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === "" ? null : v]))));
    notify({ tone: "success", title: msg });
  }
  async function remove(table, index, label) {
    if (!(await confirmDialog({ title: `Remove ${NOUN[table]}`, message: `Remove ${label}?`, confirmLabel: "Remove", danger: true }))) return;
    try { await save(table, (records[table] || []).filter((_, i) => i !== index), `${NOUN[table]} removed.`); }
    catch (x) { notify({ tone: "error", title: "Couldn't Remove", message: errMsg(x) }); }
  }
  const add = (table) => setEditing({ table, index: null });
  const edit = (table, index) => setEditing({ table, index });

  if (!ready) {
    return <p className="rounded-lg border border-[var(--color-border)] px-4 py-3 text-[12.5px] text-[var(--color-text-muted)]">Family, education and previous employer details are added automatically the next time the Administrator signs in.</p>;
  }

  return (
    <div className="space-y-4">
      {showing("custom_family_members") && <Section icon={Users} title="Family & Dependants" sub="Family members, dependants and who to call in an emergency" count={family.length} canEdit={canEdit} onAdd={() => add("custom_family_members")} addLabel="Add Member">
        {family.length === 0 ? <Empty text={`No family members recorded for ${who}.`} canEdit={canEdit} onAdd={() => add("custom_family_members")} addLabel="Add Family Member" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead><tr className="border-b border-[var(--color-border)] text-[10.5px] uppercase tracking-wide text-[var(--color-text-faint)]"><th className="px-4 py-2 font-medium">Name</th><th className="px-4 py-2 font-medium">Relationship</th><th className="px-4 py-2 font-medium">Date of Birth</th><th className="px-4 py-2 font-medium">Phone</th><th className="px-4 py-2 font-medium" />{canEdit && <th />}</tr></thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {family.map((m, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2.5"><span className="font-medium text-[var(--color-text)]">{m.member_name}</span>{m.occupation && <span className="block text-[11px] text-[var(--color-text-faint)]">{m.occupation}</span>}</td>
                    <td className="px-4 py-2.5 text-[var(--color-text)]">{m.relationship}</td>
                    <td className="px-4 py-2.5 text-[var(--color-text)]">{m.date_of_birth ? <>{dmy(m.date_of_birth)}<span className="ml-1 text-[var(--color-text-faint)]">({ageOf(m.date_of_birth)} yrs)</span></> : "—"}</td>
                    <td className="px-4 py-2.5 text-[var(--color-text)]">{m.phone || "—"}</td>
                    <td className="px-4 py-2.5"><span className="flex flex-wrap gap-1">{Number(m.emergency_contact) ? <Chip tone="red">Emergency Contact</Chip> : null}{Number(m.dependant) ? <Chip>Dependant</Chip> : null}</span></td>
                    {canEdit && <td className="px-2 py-2.5"><RowActions onEdit={() => edit("custom_family_members", i)} onRemove={() => remove("custom_family_members", i, m.member_name)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>}

      {showing("education") && <Section icon={GraduationCap} title="Education" sub="Qualifications, most recent first" count={education.length} canEdit={canEdit} onAdd={() => add("education")} addLabel="Add Qualification">
        {education.length === 0 ? <Empty text={`No qualifications recorded for ${who}.`} canEdit={canEdit} onAdd={() => add("education")} addLabel="Add Qualification" /> : (
          <ul className="divide-y divide-[var(--color-border)]">
            {education.map((q, i) => ({ q, i })).sort((x, y) => (Number(y.q.year_of_passing) || 0) - (Number(x.q.year_of_passing) || 0)).map(({ q, i }) => (
              <li key={i} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--color-text)]">{q.qualification}{q.level && <span className="ml-2 align-middle"><Chip>{q.level}</Chip></span>}</p>
                  <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{[q.school_univ, q.year_of_passing && `Passed ${q.year_of_passing}`, q.class_per].filter(Boolean).join(" · ")}</p>
                  {q.maj_opt_subj && <p className="mt-0.5 text-[11.5px] text-[var(--color-text-faint)]">{q.maj_opt_subj}</p>}
                </div>
                {canEdit && <RowActions onEdit={() => edit("education", i)} onRemove={() => remove("education", i, q.qualification)} />}
              </li>
            ))}
          </ul>
        )}
      </Section>}

      {showing("external_work_history") && <Section icon={Briefcase} title="Previous Employers" sub={exp.dated ? `Prior experience: ${duration(exp.months)}${exp.overlaps.size ? " (overlapping periods counted once)" : ""}` : "Work history before joining"} count={work.length} canEdit={canEdit} onAdd={() => add("external_work_history")} addLabel="Add Employer">
        {work.length === 0 ? <Empty text={`No previous employers recorded for ${who}.`} canEdit={canEdit} onAdd={() => add("external_work_history")} addLabel="Add Previous Employer" /> : (
          <ul className="divide-y divide-[var(--color-border)]">
            {work.map((w, i) => ({ w, i })).sort((x, y) => String(y.w.custom_from_date || "").localeCompare(String(x.w.custom_from_date || ""))).map(({ w, i }) => (
              <li key={i} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--color-text)]">{w.designation ? `${w.designation} · ` : ""}{w.company_name}{hrView && exp.overlaps.has(i) && <span className="ml-2 align-middle"><Chip tone="amber">Overlaps Another Period</Chip></span>}</p>
                  <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">{[w.custom_from_date || w.custom_to_date ? `${w.custom_from_date ? dmy(w.custom_from_date) : "?"} – ${w.custom_to_date ? dmy(w.custom_to_date) : "?"}` : w.total_experience && `${w.total_experience}`, w.custom_from_date && w.custom_to_date && w.custom_from_date <= w.custom_to_date && duration(monthsBetween(w.custom_from_date, w.custom_to_date)), w.address].filter(Boolean).join(" · ") || "Dates not given"}</p>
                  {w.custom_reason_for_leaving && <p className="mt-0.5 text-[11.5px] text-[var(--color-text-faint)]">Reason for leaving: {w.custom_reason_for_leaving}</p>}
                  {w.contact && <p className="mt-0.5 text-[11.5px] text-[var(--color-text-faint)]">Reference: {w.contact}</p>}
                </div>
                {canEdit && <RowActions onEdit={() => edit("external_work_history", i)} onRemove={() => remove("external_work_history", i, w.company_name)} />}
              </li>
            ))}
          </ul>
        )}
      </Section>}

      {editing && (
        <RowForm
          table={editing.table}
          initial={editing.index == null ? null : records[editing.table][editing.index]}
          onCancel={() => setEditing(null)}
          onSubmit={async (row) => {
            const rows = [...(records[editing.table] || [])];
            if (editing.index == null) rows.push(row); else rows[editing.index] = { ...rows[editing.index], ...row };
            await save(editing.table, rows, editing.index == null ? `${NOUN[editing.table]} added.` : "Changes saved.");
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
