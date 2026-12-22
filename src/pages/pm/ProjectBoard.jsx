// Projects page body: one row per project - name and code, billing, manager, schedule, budget hours, stage and status,
// and the actions for its approval and stage. Figures come from lib/projectInsights.js.
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Briefcase, CheckCircle2, Flag, Pencil, Plus, Send, Timer, Trash2, Undo2, Users } from "lucide-react";
import { Empty, Stat, StatusPill } from "../../components/employee/EmployeeShell";
import { dmy, useAsync } from "../../lib/employeePortal";
import { loadProjectInsights } from "../../lib/projectInsights";
import { managersOf } from "../../lib/projectRoles";
import { stageOf } from "../../lib/projectLifecycle";
import { StagePill } from "./ProjectDetail";
import { approvalOf, isLive } from "../../lib/projectFlow";

const APPROVAL_TONE = { Draft: "var(--color-text-muted)", "Pending Approval": "var(--color-amber)" };
function ApprovalPill({ value }) {
  const tone = APPROVAL_TONE[value] || "var(--color-green)";
  return <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>{value}</span>;
}

const label = (p) => (p.project_name && p.project_name !== p.name ? p.project_name : p.name);
const HEALTH = {
  "On Track": "var(--color-green)",
  "At Risk": "var(--color-amber)",
  Delayed: "var(--color-red-hover)",
  Overdue: "var(--color-red-hover)",
  Completed: "var(--color-text-muted)",
  Cancelled: "var(--color-text-muted)",
};
const hrs = (n) => `${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;

function Health({ value }) {
  const tone = HEALTH[value] || "var(--color-text-muted)";
  return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>{value}</span>;
}

/** Summary tiles + one table row per project. `list` is already filtered; `all` is every project (for the tiles). */
export function ProjectBoard({ all, list, assignments, employees, nameOf, isAdmin, approver, me, onFlow }) {
  const insights = useAsync(() => loadProjectInsights(all, assignments, employees), [all, assignments, employees]);
  const data = insights.data;
  const live = all.filter((p) => isLive(p) && !["Completed", "Cancelled"].includes(p.status));
  const totals = useMemo(() => {
    if (!data) return null;
    const people = new Set(live.flatMap((p) => (data[p.name]?.current || []).map((m) => m.email)));
    return {
      people: people.size,
      worked: live.reduce((s, p) => s + (data[p.name]?.worked || 0), 0),
      allocated: live.reduce((s, p) => s + (data[p.name]?.allocated || 0), 0),
      delayed: live.filter((p) => ["Delayed", "Overdue"].includes(data[p.name]?.health)).length,
    };
  }, [data, live]);

  const th = "px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--color-text-faint)] whitespace-nowrap";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Briefcase} label="Live Projects" value={live.length} sub={`${all.length} in total`} />
        <Stat icon={Users} label="People Assigned" value={totals?.people} sub="On live projects" accent="#2563eb" />
        <Stat icon={Timer} label="Hours Worked" value={totals ? hrs(totals.worked) : undefined} sub={totals ? `of ${hrs(totals.allocated)} allocated` : ""} accent="var(--color-green)" />
        <Stat icon={AlertTriangle} label="Delayed or Overdue" value={totals?.delayed} sub="Live projects needing attention" accent="var(--color-red-hover)" />
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[1040px] text-left text-[12.5px]">
          <thead className="bg-[var(--color-surface-2)]">
            <tr>{["Project", "Billing", "Manager", "Schedule", "Budget", "Status", "Actions"].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr><td colSpan={7}><Empty icon={Briefcase} text="No projects here." /></td></tr>
            ) : list.map((p) => (
              <ProjectRow key={p.name} p={p} info={data?.[p.name]} nameOf={nameOf} isAdmin={isAdmin} approver={approver} me={me} onFlow={onFlow} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ProjectRow({ p, info, nameOf, isAdmin, approver, me, onFlow }) {
  const ended = ["Completed", "Cancelled"].includes(p.status);
  const managers = managersOf(p);
  const approval = approvalOf(p);
  const isLiveProject = approval === "Active";
  // The project's own manager / creator (or Admin / HR) edits and submits a draft.
  const mine = isAdmin || managers.includes(me) || p.owner === me;
  const btn = "flex items-center justify-center gap-1 whitespace-nowrap rounded-md border border-[var(--color-border)] px-2 py-1 text-[11.5px] text-[var(--color-text)] hover:bg-[var(--color-surface-2)]";
  const primary = "flex items-center justify-center gap-1 whitespace-nowrap rounded-md bg-[var(--color-red)] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[var(--color-red-hover)]";
  const s = info?.schedule;
  const to = `/pm/projects/${encodeURIComponent(p.name)}`;
  const td = "border-t border-[var(--color-border)] px-3 py-3 align-top";
  const budget = Number(p.custom_budget_hours) || info?.allocated || 0;

  return (
    <tr className={ended ? "text-[var(--color-text-muted)]" : ""}>
      <td className={td}>
        <Link to={to} className="font-semibold text-[var(--color-text)] hover:text-[var(--color-red-hover)] hover:underline">{label(p)}</Link>
        <div className="mt-0.5 text-[11.5px] text-[var(--color-text-faint)]">{[p.custom_project_code || p.name, p.company].filter(Boolean).join(" · ")}</div>
      </td>
      <td className={`${td} whitespace-nowrap`}>{p.custom_billing_type || "—"}</td>
      <td className={td}>{managers.length ? managers.map(nameOf).join(", ") : <span className="text-[var(--color-text-muted)]">Not set</span>}</td>
      <td className={`${td} whitespace-nowrap`}>
        <div>{`${dmy(s?.start || p.expected_start_date) || "—"} → ${dmy(s?.end || p.expected_end_date) || "—"}`}</div>
        {s && <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">{ended ? "Ended" : s.daysLeft == null ? "No ETA set" : s.daysLeft < 0 ? `${-s.daysLeft} day(s) overdue` : s.daysLeft === 0 ? "Due today" : `${s.daysLeft} day(s) left`}</div>}
      </td>
      <td className={`${td} whitespace-nowrap`}>
        <div>{budget ? hrs(budget) : "—"}</div>
        {info && <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">{hrs(info.worked)} worked</div>}
      </td>
      <td className={td}>
        {isLiveProject ? (
          <div className="flex flex-col items-start gap-1.5">
            <StagePill stage={stageOf(p)} />
            <StatusPill status={p.status} />
            {info && <Health value={info.health} />}
          </div>
        ) : <ApprovalPill value={approval} />}
      </td>
      <td className={`${td} min-w-[168px]`}>
        <div className="flex flex-col items-stretch gap-1.5">
          {approval === "Draft" && mine && <>
            <button type="button" className={btn} onClick={() => onFlow?.(p, "edit")}><Pencil size={12} /> Edit</button>
            <button type="button" className={btn} onClick={() => onFlow?.(p, "delete")}><Trash2 size={12} /> Delete</button>
            <button type="button" onClick={() => onFlow?.(p, "submit")} className={primary}><Send size={12} /> Submit for Approval</button>
          </>}
          {approval === "Pending Approval" && (approver ? <>
            <button type="button" className={btn} onClick={() => onFlow?.(p, "return")}><Undo2 size={12} /> Return to Draft</button>
            <button type="button" onClick={() => onFlow?.(p, "approve")} className={primary}><CheckCircle2 size={12} /> Approve & Activate</button>
          </> : <span className="text-[11.5px] text-[var(--color-text-muted)]">Waiting for approval</span>)}
          {isLiveProject && !ended && <Link to={`${to}?assign=1`} className={btn}><Plus size={12} /> Assign</Link>}
          {isLiveProject && !ended && mine && <Link to={`${to}?review=1`} className={btn}><Flag size={12} /> Review & Close</Link>}
          {isLiveProject && <Link to={to} className={primary}>Details <ArrowRight size={12} /></Link>}
          {!isLiveProject && approval !== "Draft" && approval !== "Pending Approval" && <Link to={to} className={btn}>Details</Link>}
        </div>
      </td>
    </tr>
  );
}
