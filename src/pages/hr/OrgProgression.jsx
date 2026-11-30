// Org Progression Chart: the grade-wise company hierarchy (grade, minimum experience and role maturity, and the role
// each function has at that grade), with how many current employees hold each role and grade.
import { Fragment, useMemo, useState } from "react";
import { ChevronRight, Layers, Search, Settings2 } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { useAuth } from "../../context/AuthContext";
import { hasPermission } from "../../permissions/roles";
import { errMsg, listTry, useAsync } from "../../lib/employeePortal";
import { Button } from "../../components/ui/primitives";
import { Notice, PageHeader } from "../../components/employee/EmployeeShell";
import { confirmDialog, notify } from "../../components/ui/dialogs";
import { allRoles, bandOf, GRADE_PROGRESSION, GRADE_SECTIONS, normRole, rolesIn } from "../../lib/gradeChart";

async function loadPeople() {
  const [emps, grades, designations] = await Promise.all([
    listTry("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "employee_name", "designation", "grade"] }, ["name", "employee_name", "designation"]).catch(() => []),
    frappe.getList("Employee Grade", { fields: ["name"], limit: 0 }).catch(() => null),
    frappe.getList("Designation", { fields: ["name"], limit: 0 }).catch(() => null),
  ]);
  return { emps, grades: grades && grades.map((g) => g.name), designations: designations && designations.map((d) => d.name) };
}

export default function OrgProgression() {
  const { user } = useAuth();
  const canSetUp = hasPermission(user, "dashboard.hr") || hasPermission(user, "dashboard.admin");
  const data = useAsync(loadPeople, []);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const needle = normRole(q);

  // Who holds each role (by designation) and each grade band.
  const { byRole, byBand } = useMemo(() => {
    const r = {};
    const b = {};
    for (const e of data.data?.emps || []) {
      if (e.designation) (r[normRole(e.designation)] ||= []).push(e.employee_name);
      if (e.grade) (b[bandOf(e.grade)] ||= []).push(e.employee_name);
    }
    return { byRole: r, byBand: b };
  }, [data.data]);

  const roles = useMemo(() => allRoles(), []);
  const haveGrades = new Set((data.data?.grades || []).map((g) => g.toUpperCase()));
  const missingGrades = GRADE_PROGRESSION.filter((g) => !haveGrades.has(g.toUpperCase()));
  const haveDesig = new Set((data.data?.designations || []).map(normRole));
  const missingDesig = roles.filter((r) => !haveDesig.has(normRole(r.role)));

  async function addGrades() {
    if (!(await confirmDialog({ title: "Add Employee Grades", message: `Add the ${missingGrades.length} missing grade(s) to HRMS?\n${missingGrades.join(", ")}`, confirmLabel: "Add Grades" }))) return;
    setBusy("grades");
    setMsg("");
    let added = 0;
    try {
      for (const g of missingGrades) { await frappe.createDoc("Employee Grade", { __newname: g, name: g }); added += 1; }
      setMsg(`${added} grade(s) added. Pick them on each employee's record (Employee Grade).`);
    } catch (e) {
      notify({ message: `${added ? `${added} grade(s) added, then: ` : ""}${errMsg(e, "Couldn't add the grades.")}` });
    }
    setBusy("");
    data.reload();
  }

  async function addDesignations() {
    if (!(await confirmDialog({ title: "Add Designations", message: `Add the ${missingDesig.length} role(s) from the chart that aren't designations yet?\n${missingDesig.map((r) => r.role).join(", ")}`, confirmLabel: "Add Designations" }))) return;
    setBusy("desig");
    setMsg("");
    let added = 0;
    try {
      for (const r of missingDesig) { await frappe.createDoc("Designation", { designation_name: r.role }); added += 1; }
      setMsg(`${added} designation(s) added.`);
    } catch (e) {
      notify({ message: `${added ? `${added} designation(s) added, then: ` : ""}${errMsg(e, "Couldn't add the designations.")}` });
    }
    setBusy("");
    data.reload();
  }

  return (
    <div className="space-y-5">
      <PageHeader icon={Layers} title="Org Progression Chart" subtitle="Grade-wise company hierarchy: experience and role maturity for each grade, and the role every function has at it" />

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Grade Progression · Highest to Lowest</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1">
          {GRADE_PROGRESSION.map((g, i) => (
            <Fragment key={g}>
              <span className={`rounded-md border px-2 py-0.5 text-[12px] font-medium tabular-nums ${g.includes(".") ? "border-[var(--color-border)] text-[var(--color-text-muted)]" : "border-[var(--color-border-strong)] bg-[var(--color-surface-2)] text-[var(--color-text)]"}`}>{g}</span>
              {i < GRADE_PROGRESSION.length - 1 && <ChevronRight size={12} className="text-[var(--color-text-faint)]" />}
            </Fragment>
          ))}
        </div>
        <p className="mt-2 text-[11.5px] text-[var(--color-text-faint)]">Sub-grades (for example C3.2, C3.1) mark progression within a grade. Grade hierarchy only; direct reporting lines are not specified.</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a role, e.g. Project Manager" className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] py-2 pl-9 pr-3 text-[13px] text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-red)]" />
        </div>
        {canSetUp && data.data && (
          <div className="flex flex-wrap items-center gap-2">
            {data.data.grades && (missingGrades.length
              ? <Button variant="secondary" disabled={Boolean(busy)} onClick={addGrades}><Settings2 size={14} /> {busy === "grades" ? "Adding…" : `Add ${missingGrades.length} Missing Grade${missingGrades.length === 1 ? "" : "s"}`}</Button>
              : <span className="text-[12px] text-[var(--color-text-muted)]">All {GRADE_PROGRESSION.length} grades are set up</span>)}
            {data.data.designations && missingDesig.length > 0 && <Button variant="secondary" disabled={Boolean(busy)} onClick={addDesignations}><Settings2 size={14} /> {busy === "desig" ? "Adding…" : `Add ${missingDesig.length} Missing Designation${missingDesig.length === 1 ? "" : "s"}`}</Button>}
          </div>
        )}
      </div>
      {msg && <Notice tone="info">{msg}</Notice>}

      {GRADE_SECTIONS.map((sec) => (
        <section key={sec.id} className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          <header className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
            <h2 className="text-[14px] font-semibold text-[var(--color-text)]">{sec.title}</h2>
            <span className="text-[11.5px] text-[var(--color-text-faint)]">{sec.columns.length} functions · {sec.rows.length} grades</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-[var(--color-surface-2)] text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="sticky left-0 z-10 w-20 border-b border-r border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2.5 text-left font-semibold">Grade</th>
                  <th className="min-w-[110px] border-b border-r border-[var(--color-border)] px-3 py-2.5 text-left font-semibold">Experience (Min)</th>
                  <th className="min-w-[110px] border-b border-r border-[var(--color-border)] px-3 py-2.5 text-left font-semibold">Role Maturity (Min)</th>
                  {sec.columns.map((c) => <th key={c} className="min-w-[170px] border-b border-r border-[var(--color-border)] px-3 py-2.5 text-left font-semibold last:border-r-0">{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {sec.rows.map((row) => {
                  const inBand = byBand[row.grade] || [];
                  return (
                    <tr key={row.grade} className="border-b border-[var(--color-border)] last:border-0">
                      <td className="sticky left-0 z-10 border-r border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 align-top">
                        <span className="text-[13px] font-semibold text-[var(--color-text)]">{row.grade}</span>
                        {inBand.length > 0 && <span className="block text-[11px] text-[var(--color-text-faint)]" title={inBand.join(", ")}>{inBand.length} {inBand.length === 1 ? "person" : "people"}</span>}
                      </td>
                      <td className="whitespace-nowrap border-r border-[var(--color-border)] px-3 py-2.5 align-top tabular-nums text-[var(--color-text-muted)]">{row.exp}</td>
                      <td className="whitespace-nowrap border-r border-[var(--color-border)] px-3 py-2.5 align-top tabular-nums text-[var(--color-text-muted)]">{row.maturity}</td>
                      {row.cells.map((cell, i) => {
                        const list = rolesIn(cell);
                        const span = cell && !Array.isArray(cell) && typeof cell === "object" ? cell.span : 1;
                        return (
                          <td key={i} colSpan={span} className={`border-r border-[var(--color-border)] px-3 py-2.5 align-top last:border-r-0 ${span > 1 ? "text-center" : ""}`}>
                            {list.length === 0 ? <span className="text-[var(--color-text-faint)]">—</span> : (
                              <div className="space-y-1">
                                {list.map((role) => {
                                  const people = byRole[normRole(role)] || [];
                                  const hit = needle && normRole(role).includes(needle);
                                  return (
                                    <div key={role} className={`flex items-start justify-between gap-2 rounded px-1 -mx-1 ${hit ? "bg-[var(--color-red-wash)] ring-1 ring-[color-mix(in_srgb,var(--color-red)_35%,transparent)]" : ""} ${needle && !hit ? "opacity-40" : ""}`}>
                                      <span className="text-[var(--color-text)]">{role}</span>
                                      {people.length > 0 && <span title={people.join(", ")} className="mt-px shrink-0 rounded-full bg-[var(--color-surface-2)] px-1.5 text-[10.5px] font-medium tabular-nums text-[var(--color-text-muted)]">{people.length}</span>}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <p className="text-[11.5px] text-[var(--color-text-faint)]">The small numbers count current employees with that designation (hover to see who). People per grade come from each employee's Employee Grade.</p>
    </div>
  );
}
