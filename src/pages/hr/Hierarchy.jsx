// HR › Hierarchy (HR and the Administrator): the reporting tree (Employee.reports_to), who covers each manager's
// approvals today, and what needs fixing - people who left but still hold a team, approvals or projects, people
// reporting to someone who has left, and loops in the chain.
//
// Cover follows the same order as the server rules (lib/approvalSetup.js): the business unit / expense type approver,
// the approver on the Employee record, then the reporting manager and on up the chain - skipping anyone on approved
// leave today or no longer active.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, List, Minus, Network, Plus, Search, UserMinus, Users, UserX, Workflow } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { Button } from "../../components/ui/primitives";
import { Async, Empty, inputCls, Modal, Notice, PageHeader, Panel, Stat, Tabs } from "../../components/employee/EmployeeShell";
import { Building2 } from "lucide-react";
import { candidatesFor, COMPANY_TITLE, ETHX_STRUCTURE } from "../../lib/orgStructure";
import { dmy, errMsg, isoDate, listTry, useAsync } from "../../lib/employeePortal";
import { confirmDialog } from "../../components/ui/dialogs";
import { HandoverModal } from "../../components/Handover";
import { appZoom } from "../../lib/appZoom";

const EMP_FIELDS = ["name", "employee_name", "designation", "department", "reports_to", "status", "user_id", "leave_approver", "expense_approver", "image", "company"];
const EMP_BASIC = ["name", "employee_name", "designation", "department", "reports_to", "status", "user_id"];

async function loadHierarchy() {
  const today = isoDate();
  const [employees, leaves, projects] = await Promise.all([
    listTry("Employee", { fields: EMP_FIELDS, orderBy: "employee_name asc" }, EMP_BASIC),
    frappe.getList("Leave Application", { filters: [["status", "=", "Approved"], ["docstatus", "=", 1], ["from_date", "<=", today], ["to_date", ">=", today]], fields: ["employee", "to_date"], limit: 0 }).catch(() => []),
    listTry("Project", { filters: [["status", "=", "Open"]], fields: ["name", "project_name", "custom_project_manager"] }).catch(() => []),
  ]);
  const byId = Object.fromEntries(employees.map((e) => [e.name, e]));
  const byUser = Object.fromEntries(employees.filter((e) => e.user_id).map((e) => [e.user_id, e]));
  const away = Object.fromEntries(leaves.map((l) => [l.employee, l.to_date]));
  const kids = {};
  employees.forEach((e) => { if (e.reports_to && byId[e.reports_to]) (kids[e.reports_to] ||= []).push(e); });
  return { employees, byId, byUser, away, kids, projects };
}

const active = (e) => e && e.status === "Active";
const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/** The chain above someone, stopping at a loop. */
function chain(d, e) {
  const out = [];
  const seen = new Set([e.name]);
  let cur = d.byId[e.reports_to];
  while (cur && !seen.has(cur.name)) {
    out.push(cur);
    seen.add(cur.name);
    cur = d.byId[cur.reports_to];
  }
  return { up: out, loop: Boolean(cur) };
}

/**
 * Top-level people: active and without an active manager. Anyone not reachable from them (a reporting loop) is added
 * too, one per loop, so nobody is missing from the chart.
 */
function topOf(d) {
  const roots = d.employees.filter((e) => active(e) && !active(d.byId[e.reports_to]));
  const reached = new Set();
  const walk = (e) => { if (reached.has(e.name)) return; reached.add(e.name); (d.kids[e.name] || []).filter(active).forEach(walk); };
  roots.forEach(walk);
  for (const e of d.employees) if (active(e) && !reached.has(e.name)) { roots.push(e); walk(e); }
  return roots;
}

/** The first manager above someone who is active and not on leave today. */
const coverFor = (d, e) => chain(d, e).up.find((m) => active(m) && !d.away[m.name]) || null;

/** Everything that needs HR's attention. */
function findIssues(d) {
  const issues = [];
  const holds = (e) => {
    const reports = (d.kids[e.name] || []).filter(active);
    const approverOf = e.user_id ? d.employees.filter((x) => active(x) && (x.leave_approver === e.user_id || x.expense_approver === e.user_id)) : [];
    const projects = e.user_id ? d.projects.filter((p) => p.custom_project_manager === e.user_id) : [];
    return { reports, approverOf, projects };
  };
  for (const e of d.employees) {
    if (active(e)) continue;
    const h = holds(e);
    if (h.reports.length || h.approverOf.length || h.projects.length) issues.push({ key: `gone-${e.name}`, kind: "gone", emp: e, ...h });
  }
  const loops = new Set();
  for (const e of d.employees.filter(active)) {
    const c = chain(d, e);
    if (c.loop && !loops.has(e.name)) {
      const ring = [e, ...c.up];
      ring.forEach((x) => loops.add(x.name));
      issues.push({ key: `loop-${e.name}`, kind: "loop", emp: e, ring });
    }
    if (e.reports_to && !d.byId[e.reports_to]) issues.push({ key: `missing-${e.name}`, kind: "missing", emp: e });
  }
  return issues;
}

export default function Hierarchy() {
  const data = useAsync(loadHierarchy, []);
  const [tab, setTab] = useState("chart");
  const [handover, setHandover] = useState(null);
  const [msg, setMsg] = useState(null);
  const [applying, setApplying] = useState(false);
  const d = data.data;
  const issues = useMemo(() => (d ? findIssues(d) : []), [d]);
  const managers = d ? Object.keys(d.kids).filter((id) => active(d.byId[id]) && d.kids[id].some(active)) : [];
  const managersAway = d ? managers.filter((id) => d.away[id]) : [];

  return (
    <div className="space-y-5">
      <PageHeader icon={Network} title="Hierarchy" subtitle="Who reports to whom, and who takes over approvals and assignments when someone is away or leaves" actions={d ? <Button variant="secondary" onClick={() => setApplying(true)}><Building2 size={14} /> Apply ETHX Structure</Button> : null} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Users} label="Active Employees" value={d ? d.employees.filter(active).length : null} sub="In the hierarchy" />
        <Stat icon={Workflow} label="Managers" value={d ? managers.length : null} sub="With at least one direct report" accent="#2563eb" />
        <Stat icon={UserMinus} label="Managers Away Today" value={d ? managersAway.length : null} sub="Their approvals go one level up" accent="var(--color-amber)" />
        <Stat icon={AlertTriangle} label="Needs Attention" value={d ? issues.length : null} sub="Gaps left by people who left" accent="var(--color-red-hover)" />
      </div>
      {msg && <Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "chart", label: "Org Chart" }, { id: "attention", label: "Needs Attention", count: d ? issues.length : undefined }, { id: "away", label: "Away Today", count: d ? managersAway.length : undefined }, { id: "rules", label: "How Cover Works" }]} />
      <Async state={data}>
        {(v) => (
          <>
            {tab === "chart" && <OrgChart d={v} onHandover={setHandover} onApply={() => setApplying(true)} />}
            {tab === "attention" && <Attention d={v} issues={issues} onHandover={setHandover} onFixed={(text) => { setMsg({ ok: true, text }); data.reload(); }} onError={(text) => setMsg({ ok: false, text })} />}
            {tab === "away" && <AwayToday d={v} ids={managersAway} />}
            {tab === "rules" && <Rules />}
          </>
        )}
      </Async>
      {applying && d && <StructureModal d={d} onClose={() => setApplying(false)} onDone={(text, ok) => { setApplying(false); setMsg({ ok, text }); data.reload(); }} />}
      {handover && d && <HandoverModal emp={handover} people={d.employees} onClose={() => setHandover(null)} onDone={(text, ok) => { setHandover(null); setMsg({ ok, text }); data.reload(); }} />}
    </div>
  );
}

/* --------------------------------- org chart --------------------------------- */

function OrgChart({ d, onHandover, onApply }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const [all, setAll] = useState(true);
  const roots = useMemo(() => topOf(d), [d]);
  const needle = q.trim().toLowerCase();
  const hit = (e) => needle && [e.employee_name, e.name, e.designation, e.department].some((x) => String(x || "").toLowerCase().includes(needle));
  // When searching, open the path to every match.
  const forced = useMemo(() => {
    const s = new Set();
    if (!needle) return s;
    d.employees.filter((e) => active(e) && hit(e)).forEach((e) => chain(d, e).up.forEach((m) => s.add(m.name)));
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle, d]);
  const isOpen = (id) => forced.has(id) || (all ? !open.has(id) : open.has(id));
  const toggle = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const matches = needle ? d.employees.filter((e) => active(e) && hit(e)).length : null;
  const [view, setView] = useState(() => { try { return localStorage.getItem("ethx.hierarchy.view") || "chart"; } catch { return "chart"; } });
  const pickView = (v) => { setView(v); try { localStorage.setItem("ethx.hierarchy.view", v); } catch { /* not critical */ } };
  const viewBtn = (v, Icon, label) => (
    <button type="button" onClick={() => pickView(v)} className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors ${view === v ? "bg-[var(--color-surface)] text-[var(--color-text)] shadow-sm" : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"}`}><Icon size={13} /> {label}</button>
  );

  return (
    <Panel title="Reporting Structure" hint="Who reports to whom, from each employee's Reports To. Badges show who is away today and who covers for them." action={
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-0.5">{viewBtn("chart", Network, "Chart")}{viewBtn("list", List, "List")}</div>
        <div className="relative"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" /><input className={`${inputCls} w-56 pl-8`} placeholder="Find a person…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Button variant="secondary" onClick={() => { setAll(!all); setOpen(new Set()); }}>{all ? <><ChevronsDownUp size={14} /> Collapse All</> : <><ChevronsUpDown size={14} /> Expand All</>}</Button>
      </div>
    }>
      {matches != null && <p className="mb-3 text-[12px] text-[var(--color-text-muted)]">{matches} match{matches === 1 ? "" : "es"}</p>}
      {roots.length === 0 ? <Empty icon={Network} text="No reporting lines set up yet. Set Reports To on each employee." /> : view === "chart" ? (
        <ChartView d={d} roots={roots} isOpen={isOpen} toggle={toggle} hit={hit} needle={needle} onHandover={onHandover} onApply={onApply} />
      ) : (
        <ul className="space-y-1">
          {roots.map((e) => <Node key={e.name} d={d} e={e} depth={0} isOpen={isOpen} toggle={toggle} hit={hit} onHandover={onHandover} seen={new Set()} />)}
        </ul>
      )}
    </Panel>
  );
}

/* ---------------------------- chart (top-down tree) ---------------------------- */

// Connector lines between a manager and their team: each card hangs from a horizontal rail, rounded at the ends.
const TREE_CSS = `
.ot { --line: var(--color-border-strong); }
.ot ul { display: flex; justify-content: center; position: relative; padding: 22px 0 0; margin: 0; }
.ot > ul { padding-top: 0; }
.ot li { list-style: none; position: relative; display: flex; flex-direction: column; align-items: center; padding: 22px 10px 0; }
.ot > ul > li { padding-top: 0; }
.ot li::before, .ot li::after { content: ""; position: absolute; top: 0; right: 50%; width: 50%; height: 22px; border-top: 1.5px solid var(--line); }
.ot li::after { right: auto; left: 50%; border-left: 1.5px solid var(--line); }
.ot li:only-child::before, .ot li:only-child::after { display: none; }
.ot li:only-child { padding-top: 0; }
.ot li:first-child::before, .ot li:last-child::after { border: 0 none; }
.ot li:last-child::before { border-right: 1.5px solid var(--line); border-radius: 0 10px 0 0; }
.ot li:first-child::after { border-radius: 10px 0 0 0; }
.ot ul ul::before { content: ""; position: absolute; top: 0; left: 50%; height: 22px; border-left: 1.5px solid var(--line); }
.ot > ul > li::before, .ot > ul > li::after { display: none; }
.ot .stack { position: relative; display: flex; flex-direction: column; gap: 10px; padding-left: 22px; }
.ot .stack::before { content: ""; position: absolute; left: 0; top: -1px; bottom: 34px; border-left: 1.5px solid var(--line); }
.ot .stack::after { content: ""; position: absolute; left: 0; top: -1px; width: 50%; border-top: 1.5px solid var(--line); border-top-left-radius: 10px; }
.ot .stack > div { position: relative; }
.ot .stack > div::before { content: ""; position: absolute; left: -22px; top: 34px; width: 22px; border-top: 1.5px solid var(--line); }
`;

// Muted accent per department, so teams read apart without being loud.
const ACCENTS = ["#2563eb", "#0d9488", "#7c3aed", "#c2410c", "#be185d", "#4d7c0f", "#0369a1", "#b45309", "#475569"];
const accentOf = (dept) => { let h = 0; for (const c of String(dept || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return dept ? ACCENTS[h % ACCENTS.length] : "var(--color-border-strong)"; };

function ChartView({ d, roots, isOpen, toggle, hit, needle, onHandover, onApply }) {
  const [zoom, setZoom] = useState(1);
  const box = useRef(null);
  const tree = useRef(null);
  // Fit the whole chart to the width (never below 60%) and centre it.
  const fit = () => {
    const outer = box.current;
    const inner = tree.current;
    if (!outer || !inner) return;
    const natural = inner.getBoundingClientRect().width / zoom / appZoom(); // on-screen width, back to the page's own pixels
    const room = outer.clientWidth - 48;
    const z = natural > room ? Math.max(0.6, Math.floor((room / natural) * 10) / 10) : 1;
    setZoom(z);
    requestAnimationFrame(() => { outer.scrollLeft = (outer.scrollWidth - outer.clientWidth) / 2; });
  };
  const teamOf = (e) => (d.kids[e.name] || []).filter(active);
  // People with nobody above and nobody below aren't part of any line: they go in a strip below the chart.
  // The top of the company sits under the company even with no team: the chart's top people, and leadership titles.
  const tops = new Set(ETHX_STRUCTURE.filter((p) => !p.reportsTo).map((p) => candidatesFor(p.name, d.employees.filter(active))[0]?.name).filter(Boolean));
  const isTop = (e) => tops.has(e.name) || /\b(director|head|president|founder|owner|ceo|cto|coo|chairman)\b/i.test(e.designation || "");
  const trees = roots.filter((e) => teamOf(e).length > 0 || (e.reports_to && d.byId[e.reports_to]) || isTop(e));
  const loose = roots.filter((e) => !trees.includes(e));

  useEffect(() => { fit(); }, [trees.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bring the first search match into view.
  useEffect(() => {
    if (!needle) return;
    const t = setTimeout(() => box.current?.querySelector("[data-hit='1']")?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }), 150);
    return () => clearTimeout(t);
  }, [needle]);

  const zoomBtn = "flex h-7 w-7 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] disabled:opacity-40";
  return (
    <div className="space-y-4">
      <style>{TREE_CSS}</style>
      {trees.length > 0 && (
        <div className="relative rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)]">
          <div className="absolute right-3 top-3 z-10 flex items-center gap-1">
            <button type="button" className={zoomBtn} disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))} title="Zoom out"><Minus size={13} /></button>
            <button type="button" className="h-7 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[11px] tabular-nums text-[var(--color-text-muted)] hover:text-[var(--color-text)]" onClick={() => setZoom(1)} title="Reset zoom">{Math.round(zoom * 100)}%</button>
            <button type="button" className={zoomBtn} disabled={zoom >= 1.5} onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(1)))} title="Zoom in"><Plus size={13} /></button>
            <button type="button" className="h-7 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[11px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)]" onClick={fit} title="Fit the chart to the width">Fit</button>
          </div>
          <div ref={box} className="max-h-[75vh] overflow-auto px-6 pb-8 pt-12">
            <div ref={tree} className="ot mx-auto w-max" style={{ zoom }}>
              <ul><li>
                <CompanyCard name={companyOf(d)} people={d.employees.filter(active).length} />
                <ul>{trees.map((e) => <ChartNode key={e.name} d={d} e={e} isOpen={isOpen} toggle={toggle} hit={hit} onHandover={onHandover} seen={new Set()} />)}</ul>
              </li></ul>
            </div>
          </div>
        </div>
      )}
      {loose.length > 0 && (
        <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[12.5px] font-semibold text-[var(--color-text)]">No Manager Set <span className="font-normal text-[var(--color-text-muted)]">· {loose.length} {loose.length === 1 ? "person" : "people"}</span></p>
              <p className="text-[11.5px] text-[var(--color-text-muted)]">They don't report to anyone and nobody reports to them. Apply the company chart to place everyone on it, or set Reports To on their employee record.</p>
            </div>
            {onApply && <Button variant="secondary" onClick={onApply}><Building2 size={14} /> Apply ETHX Structure</Button>}
          </div>
          <div className="flex flex-wrap gap-2.5">{loose.map((e) => <PersonCard key={e.name} d={d} e={e} hit={hit} onHandover={onHandover} compact />)}</div>
        </div>
      )}
    </div>
  );
}

/** The company everyone belongs to: the most common company on the active employees. */
function companyOf(d) {
  const n = {};
  d.employees.filter(active).forEach((e) => { if (e.company) n[e.company] = (n[e.company] || 0) + 1; });
  const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0];
  return (top || COMPANY_TITLE).toUpperCase();
}

function CompanyCard({ name, people }) {
  return (
    <div className="w-[240px] rounded-xl bg-[var(--color-red)] px-4 py-3 text-center text-[var(--color-on-accent,#fff)] shadow-sm">
      <p className="text-[13px] font-semibold tracking-wide">{name}</p>
      <p className="mt-0.5 text-[11px] opacity-80">{people} active employees</p>
    </div>
  );
}

/**
 * Apply the company's hierarchy chart (lib/orgStructure.js): each chart person is matched to an active employee, and
 * their Reports To is set to the matched manager. Everything is shown first; nothing changes until HR applies it.
 */
function StructureModal({ d, onClose, onDone }) {
  const people = useMemo(() => d.employees.filter(active).sort((a, b) => String(a.employee_name).localeCompare(String(b.employee_name))), [d]);
  const [pick, setPick] = useState(() => Object.fromEntries(ETHX_STRUCTURE.map((p) => { const c = candidatesFor(p.name, people); return [p.name, c.length === 1 ? c[0].name : c[0]?.name || ""]; })));
  const [boss, setBoss] = useState(() => Object.fromEntries(ETHX_STRUCTURE.map((p) => [p.name, p.reportsTo])));
  // Designations as the chart titles them. "Jr HR" and "Jr. HR" are the same: compare without dots, spaces or case.
  const desigs = useAsync(() => frappe.getList("Designation", { fields: ["name"], limit: 0 }).then((r) => r.map((x) => x.name)).catch(() => []), []);
  const same = (a, b) => String(a || "").toLowerCase().replace(/[^a-z0-9]/g, "") === String(b || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const [setTitle, setSetTitle] = useState({});
  const [busy, setBusy] = useState(false);
  const rows = ETHX_STRUCTURE.map((p) => {
    const emp = d.byId[pick[p.name]];
    const mgrChart = boss[p.name];
    const mgr = mgrChart ? d.byId[pick[mgrChart]] : null;
    const now = emp?.reports_to || "";
    const next = mgr?.name || "";
    const many = candidatesFor(p.name, people).length > 1;
    const titleDiffers = Boolean(emp) && !same(emp.designation, p.designation);
    const wantTitle = titleDiffers && setTitle[p.name] !== false;
    const reportsChange = Boolean(emp) && (!mgrChart || mgr) && now !== next;
    return { p, emp, mgrChart, mgr, now, next, many, titleDiffers, wantTitle, reportsChange, change: reportsChange || wantTitle };
  });
  const changes = rows.filter((r) => r.change);
  const missing = rows.filter((r) => !r.emp);
  const used = Object.values(pick).filter(Boolean);
  const dupes = new Set(used.filter((v, i) => used.indexOf(v) !== i));

  async function apply() {
    if (dupes.size) return;
    setBusy(true);
    let ok = 0;
    const failed = [];
    // Each chart title as a designation: the existing one when it's the same, else created once.
    const have = [...(desigs.data || [])];
    const titleFor = async (t) => {
      const found = have.find((x) => same(x, t));
      if (found) return found;
      await frappe.createDoc("Designation", { designation_name: t });
      have.push(t);
      return t;
    };
    for (const r of changes) {
      try {
        const patch = {};
        if (r.reportsChange) patch.reports_to = r.next || null;
        if (r.wantTitle) patch.designation = await titleFor(r.p.designation);
        await frappe.updateDoc("Employee", r.emp.name, patch);
        ok += 1;
      } catch (x) { failed.push(`${r.emp.employee_name}: ${errMsg(x, "refused")}`); }
    }
    onDone(`Reporting lines and designations updated for ${ok} employee(s).${failed.length ? ` Not changed: ${failed.join("; ")}.` : ""}${missing.length ? ` Not found: ${missing.map((r) => r.p.name).join(", ")}.` : ""}`, failed.length === 0);
  }

  const sel = "w-full rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-1.5 py-1 text-[12px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]";
  return (
    <Modal title="Apply the ETHX Hierarchy" onClose={onClose} wide="xl">
      <div className="space-y-3">
        <p className="text-[12.5px] text-[var(--color-text-muted)]">Everyone on the company chart, matched to their employee record. Check the matches, then apply: Reports To is set as on the chart, and each designation becomes the chart's title (untick any you want to keep). Only what differs changes. The top of the company (Managing Director, Director, Technology Head) reports to no one.</p>
        <div className="max-h-[55vh] overflow-auto rounded-lg border border-[var(--color-border)]">
          <table className="w-full min-w-[860px] text-[12.5px]">
            <thead className="sticky top-0 bg-[var(--color-surface-2)] text-[10.5px] uppercase tracking-wide text-[var(--color-text-faint)]"><tr>
              {["On the Chart", "Employee Record", "Reports To (Chart)", "Reports To Now", "After", "Designation", ""].map((h) => <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.p.name} className={`border-t border-[var(--color-border)] align-top ${!r.emp ? "bg-[color-mix(in_srgb,var(--color-amber)_8%,transparent)]" : ""}`}>
                <td className="px-3 py-2"><b className="font-medium">{r.p.name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{r.p.title}</span></td>
                <td className="w-56 px-3 py-2">
                  <select className={sel} value={pick[r.p.name] || ""} onChange={(e) => setPick({ ...pick, [r.p.name]: e.target.value })}>
                    <option value="">Not found - choose…</option>
                    {people.map((e) => <option key={e.name} value={e.name}>{e.employee_name} ({e.name})</option>)}
                  </select>
                  {r.many && <span className="mt-0.5 block text-[11px] text-[var(--color-amber)]">More than one name fits: check it</span>}
                  {dupes.has(pick[r.p.name]) && <span className="mt-0.5 block text-[11px] font-medium text-[var(--color-red-hover)]">Chosen for two people</span>}
                </td>
                <td className="w-48 px-3 py-2">
                  <select className={sel} value={boss[r.p.name]} onChange={(e) => setBoss({ ...boss, [r.p.name]: e.target.value })}>
                    <option value="">No one (top)</option>
                    {ETHX_STRUCTURE.filter((x) => x.name !== r.p.name).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                  </select>
                  {r.p.name === "Priti Bagal" && <span className="mt-0.5 block text-[11px] text-[var(--color-text-faint)]">The chart also links her to Shruti Pawar</span>}
                </td>
                <td className="px-3 py-2 text-[var(--color-text-muted)]">{r.emp ? (r.now ? d.byId[r.now]?.employee_name || r.now : "No one") : "—"}</td>
                <td className="px-3 py-2">{r.emp ? (r.mgrChart && !r.mgr ? <span className="text-[var(--color-amber)]">{r.mgrChart} not matched</span> : r.next ? d.byId[r.next]?.employee_name : "No one") : "—"}</td>
                <td className="w-56 px-3 py-2">{!r.emp ? "—" : r.titleDiffers
                  ? <label className="flex items-start gap-1.5"><input type="checkbox" className="mt-0.5" checked={r.wantTitle} onChange={(e) => setSetTitle({ ...setTitle, [r.p.name]: e.target.checked })} /><span><span className="text-[var(--color-text-muted)] line-through decoration-[var(--color-text-faint)]">{r.emp.designation || "None"}</span> → <b className="font-medium">{r.p.designation}</b></span></label>
                  : <span className="text-[11px] text-[var(--color-text-faint)]">{r.emp.designation} (as on chart)</span>}</td>
                <td className="px-3 py-2">{r.change ? <span className="rounded-full bg-[color-mix(in_srgb,#2563eb_14%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[#2563eb]">Change</span> : r.emp ? <span className="text-[11px] text-[var(--color-text-faint)]">Already set</span> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="text-[12px] text-[var(--color-text-muted)]">{changes.length} change(s){missing.length ? ` · ${missing.length} not found (add them under Employees first, or choose their record)` : ""}.</p>
        {dupes.size > 0 && <Notice>The same employee is chosen for two chart people. Fix the highlighted rows first.</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" disabled={busy || !changes.length || dupes.size > 0} onClick={apply}>{busy ? "Applying…" : `Apply ${changes.length} Change(s)`}</Button></div>
      </div>
    </Modal>
  );
}

function ChartNode({ d, e, isOpen, toggle, hit, onHandover, seen }) {
  if (seen.has(e.name)) return null;
  const nextSeen = new Set(seen).add(e.name);
  const team = (d.kids[e.name] || []).filter(active);
  const open = team.length > 0 && isOpen(e.name);
  // A team where nobody has reports of their own is stacked in one column under the manager.
  const allLeaves = team.length > 1 && team.every((k) => !(d.kids[k.name] || []).some(active));
  return (
    <li>
      <PersonCard d={d} e={e} hit={hit} onHandover={onHandover} team={team.length} open={open} onToggle={() => toggle(e.name)} />
      {open && (allLeaves ? (
        <ul><li><div className="stack">{team.map((k) => <div key={k.name}><PersonCard d={d} e={k} hit={hit} onHandover={onHandover} /></div>)}</div></li></ul>
      ) : (
        <ul>{team.map((k) => <ChartNode key={k.name} d={d} e={k} isOpen={isOpen} toggle={toggle} hit={hit} onHandover={onHandover} seen={nextSeen} />)}</ul>
      ))}
    </li>
  );
}

function PersonCard({ d, e, hit, onHandover, team = 0, open, onToggle, compact }) {
  const awayTill = d.away[e.name];
  const cover = awayTill ? coverFor(d, e) : null;
  const bossLeft = e.reports_to && d.byId[e.reports_to] && !active(d.byId[e.reports_to]);
  const isHit = hit(e);
  return (
    <div data-hit={isHit ? "1" : undefined} className={`group relative w-[220px] rounded-xl border bg-[var(--color-surface)] text-left shadow-sm transition-shadow hover:shadow-md ${isHit ? "border-[var(--color-red)] ring-2 ring-[color-mix(in_srgb,var(--color-red)_30%,transparent)]" : "border-[var(--color-border)]"}`}>
      <div className="h-1 rounded-t-xl" style={{ background: accentOf(e.department) }} />
      <div className={`flex items-center gap-2.5 px-3 ${compact ? "py-2" : "py-2.5"}`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] text-[12px] font-semibold text-[var(--color-text-muted)]">{e.image ? <img src={e.image} alt="" className="h-full w-full object-cover" /> : initials(e.employee_name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-[var(--color-text)]" title={e.employee_name}>{e.employee_name}</p>
          <p className="truncate text-[11.5px] font-medium" style={{ color: e.department ? accentOf(e.department) : "var(--color-text-muted)" }} title={e.designation}>{e.designation || "No designation"}</p>
          <p className="truncate text-[10.5px] text-[var(--color-text-faint)]" title={e.department}>{e.department || "No department"}</p>
        </div>
      </div>
      {(awayTill || bossLeft) && (
        <div className="space-y-1 px-3 pb-2">
          {awayTill && <p className="rounded-md bg-[color-mix(in_srgb,var(--color-amber)_14%,transparent)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--color-amber)]" title={`On leave until ${dmy(awayTill)}`}>On leave · {cover ? `${cover.employee_name} covers` : "no cover available"}</p>}
          {bossLeft && <p className="rounded-md bg-[color-mix(in_srgb,var(--color-red-hover)_12%,transparent)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--color-red-hover)]">Manager {d.byId[e.reports_to].employee_name} has left</p>}
        </div>
      )}
      <button type="button" onClick={() => onHandover(e)} className="absolute right-1.5 top-2 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--color-text-muted)] opacity-0 transition-opacity hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] group-hover:opacity-100 focus:opacity-100">Hand Over</button>
      {team > 0 && (
        <button type="button" onClick={onToggle} title={open ? "Hide team" : "Show team"} className="absolute -bottom-3 left-1/2 z-[1] flex h-6 -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2 text-[10.5px] font-semibold text-[var(--color-text-muted)] shadow-sm hover:text-[var(--color-text)]">
          {team} {open ? <ChevronDown size={11} className="rotate-180" /> : <ChevronDown size={11} />}
        </button>
      )}
    </div>
  );
}

function Node({ d, e, depth, isOpen, toggle, hit, onHandover, seen }) {
  if (seen.has(e.name)) return null;
  const nextSeen = new Set(seen).add(e.name);
  const team = (d.kids[e.name] || []).filter(active);
  const open = team.length > 0 && isOpen(e.name);
  const awayTill = d.away[e.name];
  const cover = awayTill ? coverFor(d, e) : null;
  const approver = (email) => (email ? d.byUser[email]?.employee_name || email : "");
  const leaveBy = approver(e.leave_approver);
  const approverGone = [e.leave_approver, e.expense_approver].some((u) => u && d.byUser[u] && !active(d.byUser[u]));
  return (
    <li>
      <div className={`group flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors ${hit(e) ? "border-[var(--color-red)] bg-[var(--color-red-wash)]" : "border-transparent hover:border-[var(--color-border)] hover:bg-[var(--color-surface-2)]"}`} style={{ marginLeft: depth * 26 }}>
        <button type="button" onClick={() => team.length && toggle(e.name)} className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--color-text-muted)] ${team.length ? "hover:bg-[var(--color-border)]" : "invisible"}`} aria-label={open ? "Collapse" : "Expand"}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-red-wash)] text-[11px] font-semibold text-[var(--color-red-hover)]">{e.image ? <img src={e.image} alt="" className="h-full w-full object-cover" /> : initials(e.employee_name)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[13px] font-medium text-[var(--color-text)]">{e.employee_name}</span>
            <span className="text-[11.5px] text-[var(--color-text-muted)]">{[e.designation, e.department].filter(Boolean).join(" · ")}</span>
            {awayTill && <span className="rounded-full bg-[color-mix(in_srgb,var(--color-amber)_16%,transparent)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--color-amber)]">On Leave · covered by {cover?.employee_name || "no one available"}</span>}
            {e.reports_to && d.byId[e.reports_to] && !active(d.byId[e.reports_to]) && <span className="rounded-full bg-[color-mix(in_srgb,var(--color-red-hover)_14%,transparent)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--color-red-hover)]">Manager {d.byId[e.reports_to].employee_name} has left</span>}
            {approverGone && <span className="rounded-full bg-[color-mix(in_srgb,var(--color-red-hover)_14%,transparent)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--color-red-hover)]">Approver has left</span>}
          </div>
          {leaveBy && <div className="text-[11px] text-[var(--color-text-faint)]">Leave approved by {leaveBy}</div>}
        </div>
        {team.length > 0 && <span className="shrink-0 rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] text-[var(--color-text-muted)]" title="Direct reports">{team.length} report{team.length === 1 ? "" : "s"}</span>}
        <button type="button" onClick={() => onHandover(e)} className="shrink-0 rounded-md px-2 py-1 text-[11.5px] text-[var(--color-text-muted)] opacity-0 transition-opacity hover:bg-[var(--color-border)] hover:text-[var(--color-text)] group-hover:opacity-100 focus:opacity-100">Hand Over</button>
      </div>
      {open && (
        <ul className="mt-1 space-y-1 border-l border-dashed border-[var(--color-border)]" style={{ marginLeft: depth * 26 + 19 }}>
          {team.map((k) => <Node key={k.name} d={d} e={k} depth={0} isOpen={isOpen} toggle={toggle} hit={hit} onHandover={onHandover} seen={nextSeen} />)}
        </ul>
      )}
    </li>
  );
}

/* ------------------------------ needs attention ------------------------------ */

function Attention({ d, issues, onHandover, onFixed, onError }) {
  const [busy, setBusy] = useState("");
  async function moveUp(e) {
    const cover = coverFor(d, e);
    if (!(await confirmDialog({ title: "Fix Reporting Line", message: cover ? `${e.employee_name} will report to ${cover.employee_name}.` : `${e.employee_name}'s Reports To will be cleared.`, confirmLabel: "Fix" }))) return;
    setBusy(e.name);
    try {
      await frappe.updateDoc("Employee", e.name, { reports_to: cover?.name || null });
      onFixed(`${e.employee_name} now reports to ${cover?.employee_name || "no one"}.`);
    } catch (x) {
      onError(errMsg(x, "Couldn't change the reporting line."));
    }
    setBusy("");
  }
  if (!issues.length) return <Panel><Empty icon={Network} text="Nothing needs attention. Everyone's manager, approvers and projects are with active people." /></Panel>;
  return (
    <div className="space-y-3">
      {issues.map((it) => (
        <section key={it.key} className="flex flex-wrap items-start gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--color-red-hover)_12%,transparent)] text-[var(--color-red-hover)]">{it.kind === "gone" ? <UserX size={17} /> : <AlertTriangle size={17} />}</span>
          <div className="min-w-0 flex-1">
            {it.kind === "gone" && (
              <>
                <div className="text-[13px] font-semibold text-[var(--color-text)]">{it.emp.employee_name} {it.emp.status === "Left" ? "has left" : `is ${String(it.emp.status || "inactive").toLowerCase()}`} but still holds work</div>
                <ul className="mt-1.5 space-y-0.5 text-[12.5px] text-[var(--color-text-muted)]">
                  {it.reports.length > 0 && <li><b className="text-[var(--color-text)]">{it.reports.length}</b> direct report(s): {it.reports.map((r) => r.employee_name).join(", ")}</li>}
                  {it.approverOf.length > 0 && <li>Approver for <b className="text-[var(--color-text)]">{it.approverOf.length}</b> employee(s): {it.approverOf.map((r) => r.employee_name).join(", ")}</li>}
                  {it.projects.length > 0 && <li>Manages <b className="text-[var(--color-text)]">{it.projects.length}</b> open project(s): {it.projects.map((p) => p.project_name || p.name).join(", ")}</li>}
                </ul>
              </>
            )}
            {it.kind === "loop" && (
              <>
                <div className="text-[13px] font-semibold text-[var(--color-text)]">Reporting loop</div>
                <p className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">{it.ring.map((x) => x.employee_name).join(" → ")} → back to {it.ring[0].employee_name}. Approvals can't climb past this; change one person's Reports To in HR › Employees.</p>
              </>
            )}
            {it.kind === "missing" && (
              <>
                <div className="text-[13px] font-semibold text-[var(--color-text)]">{it.emp.employee_name} reports to a record that no longer exists</div>
                <p className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">Reports To is {it.emp.reports_to}.</p>
              </>
            )}
          </div>
          {it.kind === "gone" && <Button onClick={() => onHandover(it.emp)}>Hand Over Work</Button>}
          {it.kind === "missing" && <Button variant="secondary" disabled={busy === it.emp.name} onClick={() => moveUp(it.emp)}>Clear Reports To</Button>}
        </section>
      ))}
    </div>
  );
}

/* --------------------------------- away today --------------------------------- */

function AwayToday({ d, ids }) {
  if (!ids.length) return <Panel><Empty icon={Users} text="No managers are on leave today." /></Panel>;
  return (
    <Panel title="Managers on Leave Today" hint="Their team's new leave and expense requests, and any already waiting on them, go to the person covering">
      <div className="overflow-hidden rounded-lg border border-[var(--color-border)]">
        <table className="w-full text-left text-[12.5px]">
          <thead className="bg-[var(--color-surface-2)] text-[10.5px] uppercase tracking-wide text-[var(--color-text-faint)]"><tr><th className="px-3 py-2 font-medium">Manager</th><th className="px-3 py-2 font-medium">Back After</th><th className="px-3 py-2 font-medium">Team</th><th className="px-3 py-2 font-medium">Covered By</th></tr></thead>
          <tbody>
            {ids.map((id) => {
              const m = d.byId[id];
              const cover = coverFor(d, m);
              return (
                <tr key={id} className="border-t border-[var(--color-border)]">
                  <td className="px-3 py-2"><div className="font-medium text-[var(--color-text)]">{m.employee_name}</div><div className="text-[11px] text-[var(--color-text-faint)]">{m.designation}</div></td>
                  <td className="px-3 py-2">{dmy(d.away[id])}</td>
                  <td className="px-3 py-2">{(d.kids[id] || []).filter(active).length} people</td>
                  <td className="px-3 py-2">{cover ? <span className="font-medium text-[var(--color-text)]">{cover.employee_name}<span className="block text-[11px] font-normal text-[var(--color-text-faint)]">{cover.designation}</span></span> : <span className="text-[var(--color-red-hover)]">No one available above - set a business unit approver</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/* --------------------------------- rules --------------------------------- */

function Rules() {
  const steps = [
    ["Expense type approver", "For expense claims, the approver named on the expense type."],
    ["Business unit approvers", "The approvers set on the employee's department, then its parent departments (Admin › Organization)."],
    ["Approver on the employee record", "The Leave / Expense Approver set on the employee."],
    ["Reporting manager", "The person in Reports To."],
    ["Higher managers", "Their manager, and on up the hierarchy until someone is available."],
  ];
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Panel title="Who Approves" hint="The first person in this order who is active and not on leave today">
        <ol className="space-y-3">
          {steps.map(([t, s], i) => (
            <li key={t} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-red-wash)] text-[11px] font-semibold text-[var(--color-red-hover)]">{i + 1}</span><div><div className="text-[13px] font-medium text-[var(--color-text)]">{t}</div><div className="text-[12px] text-[var(--color-text-muted)]">{s}</div></div></li>
          ))}
        </ol>
      </Panel>
      <Panel title="When Someone Is Away or Leaves">
        <ul className="space-y-3 text-[12.5px] text-[var(--color-text-muted)]">
          <li><b className="text-[var(--color-text)]">On leave:</b> new requests skip them, and every day requests already waiting on them move to the next person in the order.</li>
          <li><b className="text-[var(--color-text)]">Left the company:</b> they're skipped the same way. HR uses <b className="text-[var(--color-text)]">Hand Over Work</b> (here, or on the exit in Lifecycle) to move their direct reports, approver roles, waiting requests and the projects they manage to a successor in one step.</li>
          <li><b className="text-[var(--color-text)]">Project managers:</b> their projects move with the handover; HR can also change a single project's manager on the project page. The new manager approves its timesheets from then on.</li>
          <li>Every move is noted on the request or project, so it's clear who it came from.</li>
        </ul>
      </Panel>
    </div>
  );
}
