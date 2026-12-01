// HR › Employee Retention: keeping valuable employees engaged, satisfied and committed. Retention and attrition for the
// last 12 months, who may be at risk of leaving and why, why people left, and the actions HR took to keep people
// (recognition, salary revision, career discussions, training, stay interviews). See lib/retention.js.
import { useMemo, useState } from "react";
import { Award, HeartHandshake, Plus, TrendingDown, UserCheck, Users } from "lucide-react";
import { Button, DateField } from "../../components/ui/primitives";
import { Async, chipCls, Empty, Field, Grid, inputCls, Modal, Notice, PageHeader, Panel, Stat, Tabs } from "../../components/employee/EmployeeShell";
import { dmy, errMsg, isoDate, useAsync } from "../../lib/employeePortal";
import { ACTION_TYPES, loadRetention, logAction, riskOf, summarise } from "../../lib/retention";

const LEVEL_TONE = { High: "var(--color-red-hover)", Medium: "var(--color-amber)", Low: "var(--color-green)" };
const Pill = ({ tone, children }) => <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}>{children}</span>;
const pct = (v) => (v == null ? "—" : `${v.toFixed(1)}%`);

export default function Retention() {
  const data = useAsync(loadRetention, []);
  const [tab, setTab] = useState("risk");
  const [logFor, setLogFor] = useState(null);
  const [msg, setMsg] = useState("");
  const d = data.data;
  const s = useMemo(() => (d ? summarise(d) : null), [d]);
  const risks = useMemo(() => (d ? d.employees.filter((e) => e.status === "Active" && !Number(e.custom_is_contractor)).map((e) => ({ e, ...riskOf(d, e) })).sort((a, b) => b.score - a.score) : []), [d]);
  const high = risks.filter((r) => r.level === "High").length;
  const medium = risks.filter((r) => r.level === "Medium").length;

  return (
    <div className="space-y-5">
      <PageHeader icon={HeartHandshake} title="Employee Retention" subtitle="Keep valuable people engaged and committed: who may be at risk of leaving, why people leave, and what HR is doing about it" actions={<Button onClick={() => setLogFor({})}><Plus size={14} /> Log Retention Action</Button>} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={UserCheck} label="Retention Rate" value={s ? pct(s.retentionRate) : null} sub="Of people here 12 months ago, still here" accent="var(--color-green)" />
        <Stat icon={TrendingDown} label="Attrition Rate" value={s ? pct(s.attritionRate) : null} sub={s ? `${s.leavers.length} left in the last 12 months` : ""} accent="var(--color-red-hover)" />
        <Stat icon={Users} label="New Joiner Retention" value={s ? pct(s.newHireRetention) : null} sub={s ? `${s.joiners} joined in the last 12 months` : ""} accent="#2563eb" />
        <Stat icon={Award} label="Average Tenure" value={s ? `${s.tenure.toFixed(1)} yrs` : null} sub={s ? `${s.active} active employees` : ""} accent="var(--color-amber)" />
      </div>
      {msg && <Notice tone="info">{msg}</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "risk", label: "At Risk", count: d ? high + medium : undefined }, { id: "exits", label: "Exits", count: s ? s.leavers.length : undefined }, { id: "actions", label: "Retention Actions", count: d ? d.actions.length : undefined }]} />
      <Async state={data}>
        {() => (
          <>
            {tab === "risk" && <AtRisk risks={risks} onLog={(e) => setLogFor({ employee: e })} />}
            {tab === "exits" && <Exits s={s} />}
            {tab === "actions" && <Actions d={d} onLog={() => setLogFor({})} />}
          </>
        )}
      </Async>
      {logFor && d && <ActionModal employees={d.employees.filter((e) => e.status === "Active")} preset={logFor.employee} onClose={() => setLogFor(null)} onSaved={(text) => { setLogFor(null); setMsg(text); data.reload(); }} />}
    </div>
  );
}

function AtRisk({ risks, onLog }) {
  const [show, setShow] = useState("watch");
  const tests = { watch: (r) => r.level !== "Low", High: (r) => r.level === "High", Medium: (r) => r.level === "Medium", all: () => true };
  const rows = risks.filter(tests[show]);
  return (
    <Panel title="Who May Be at Risk of Leaving" hint="Signals from their records: a resignation, no promotion for 2+ years, a low KRA rating, extended probation, time on the bench, or no training in a year. A retention action in the last 90 days lowers the score.">
      <div className="mb-4 flex flex-wrap gap-1.5">{[["watch", "High & Medium"], ["High", "High"], ["Medium", "Medium"], ["all", "Everyone"]].map(([id, l]) => <button key={id} type="button" onClick={() => setShow(id)} className={chipCls(show === id)}>{l}<span className="ml-1.5 text-[var(--color-text-faint)]">{risks.filter(tests[id]).length}</span></button>)}</div>
      <Grid rows={rows} rowKey={(r) => r.e.name} empty="No one shows warning signs right now." columns={[
        { key: "e", label: "Employee", render: (r) => <span><b className="font-medium">{r.e.employee_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[r.e.designation, r.e.department].filter(Boolean).join(" · ")}</span></span> },
        { key: "tenure", label: "Tenure", render: (r) => <span>{dmy(r.e.date_of_joining) || "—"}<span className="block text-[11px] text-[var(--color-text-faint)]">{r.lastPromo ? `Last promoted ${dmy(r.lastPromo)}` : "Never promoted"}</span></span> },
        { key: "level", label: "Risk", render: (r) => <span><Pill tone={LEVEL_TONE[r.level]}>{r.level}</Pill><span className="ml-1.5 text-[11px] text-[var(--color-text-faint)]">{r.score}</span></span> },
        { key: "why", label: "Why", render: (r) => (r.signals.length ? <ul className="space-y-0.5 text-[12px]">{r.signals.map((x) => <li key={x.text}>{x.text}</li>)}</ul> : <span className="text-[var(--color-text-faint)]">No warning signs</span>) },
        { key: "done", label: "Recent Actions", render: (r) => (r.recent.length ? <span className="text-[12px] text-[var(--color-green)]">{r.recent.map((a) => a.type).join(", ")}</span> : <span className="text-[12px] text-[var(--color-text-faint)]">None in 90 days</span>) },
        { key: "_a", label: "", render: (r) => <Button variant="secondary" className="!px-2.5 !py-1 text-[12px]" onClick={() => onLog(r.e)}><Plus size={13} /> Log Action</Button> },
      ]} />
    </Panel>
  );
}

function Bars({ rows, total }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return rows.length === 0 ? <p className="text-[12px] text-[var(--color-text-muted)]">No one left in the last 12 months.</p> : (
    <ul className="space-y-2">{rows.slice(0, 8).map(([k, n]) => (
      <li key={k} className="text-[12px]">
        <div className="mb-0.5 flex justify-between gap-3"><span className="truncate text-[var(--color-text)]">{k}</span><span className="tabular-nums text-[var(--color-text-muted)]">{n}{total ? ` · ${Math.round((n / total) * 100)}%` : ""}</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-2)]"><div className="h-full rounded-full bg-[var(--color-red)]" style={{ width: `${(n / max) * 100}%` }} /></div>
      </li>
    ))}</ul>
  );
}

function Exits({ s }) {
  const max = Math.max(1, ...s.months.map((m) => m.n));
  return (
    <div className="space-y-5">
      <Panel title="Leavers by Month" hint="The last 12 months">
        <div className="flex h-36 items-end gap-2">
          {s.months.map((m) => (
            <div key={m.key} className="flex flex-1 flex-col items-center gap-1" title={`${m.n} left in ${m.label}`}>
              <span className="text-[11px] tabular-nums text-[var(--color-text-muted)]">{m.n || ""}</span>
              <div className="w-full max-w-[32px] rounded-t bg-[var(--color-red)]" style={{ height: `${(m.n / max) * 96}px`, minHeight: m.n ? 4 : 1, opacity: m.n ? 1 : 0.25 }} />
              <span className="text-[10.5px] text-[var(--color-text-faint)]">{m.label}</span>
            </div>
          ))}
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Why People Left" hint="Reason for Leaving on the employee record"><Bars rows={s.byReason} total={s.leavers.length} /></Panel>
        <Panel title="Leavers by Department"><Bars rows={s.byDept} total={s.leavers.length} /></Panel>
      </div>
      <Panel title="Who Left" hint="The last 12 months">
        <Grid rows={[...s.leavers].sort((a, b) => b.relieving_date.localeCompare(a.relieving_date))} empty="No one left in the last 12 months." columns={[
          { key: "employee_name", label: "Employee", render: (e) => <span><b className="font-medium">{e.employee_name}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{[e.designation, e.department].filter(Boolean).join(" · ")}</span></span> },
          { key: "date_of_joining", label: "Joined", render: (e) => dmy(e.date_of_joining) || "—" },
          { key: "relieving_date", label: "Left", render: (e) => dmy(e.relieving_date) },
          { key: "reason_for_leaving", label: "Reason", render: (e) => e.reason_for_leaving || <span className="text-[var(--color-text-faint)]">Not recorded</span> },
        ]} />
      </Panel>
    </div>
  );
}

function Actions({ d, onLog }) {
  const byId = Object.fromEntries(d.employees.map((e) => [e.name, e]));
  const counts = ACTION_TYPES.map((t) => [t, d.actions.filter((a) => a.type === t).length]).filter(([, n]) => n);
  return (
    <Panel title="Retention Actions" hint="What HR has done to keep people: recognition, salary revisions, career discussions, training plans and stay interviews. Each is kept on the employee's record." action={<Button variant="secondary" onClick={onLog}><Plus size={14} /> Log Action</Button>}>
      {counts.length > 0 && <div className="mb-4 flex flex-wrap gap-2">{counts.map(([t, n]) => <span key={t} className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[12px] text-[var(--color-text-muted)]">{t} <b className="text-[var(--color-text)]">{n}</b></span>)}</div>}
      {d.actions.length === 0 ? <Empty icon={HeartHandshake} text="No retention actions logged yet." /> : (
        <Grid rows={d.actions} columns={[
          { key: "date", label: "Date", render: (a) => dmy(a.date) },
          { key: "employee", label: "Employee", render: (a) => byId[a.employee]?.employee_name || a.employee },
          { key: "type", label: "Action", render: (a) => <b className="font-medium">{a.type}</b> },
          { key: "note", label: "Details", render: (a) => <span className="text-[12px] text-[var(--color-text-muted)]">{a.note}</span> },
          { key: "by", label: "By", render: (a) => <span className="text-[12px]">{a.by}</span> },
        ]} />
      )}
    </Panel>
  );
}

function ActionModal({ employees, preset, onClose, onSaved }) {
  const [f, setF] = useState({ employee: preset?.name || "", type: ACTION_TYPES[0], date: isoDate(), note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!f.employee) return setErr("Choose the employee.");
    if (!f.note.trim()) return setErr("Describe what was done.");
    setBusy(true);
    setErr("");
    try {
      await logAction(f.employee, f.type, f.note.trim(), f.date);
      onSaved(`${f.type} logged for ${employees.find((x) => x.name === f.employee)?.employee_name || f.employee}.`);
    } catch (x) {
      setErr(errMsg(x, "Couldn't log the action."));
      setBusy(false);
    }
  }
  return (
    <Modal title="Log a Retention Action" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Employee">
          <select required className={inputCls} value={f.employee} onChange={(e) => setF({ ...f, employee: e.target.value })} disabled={Boolean(preset)}>
            <option value="">Select…</option>
            {employees.map((x) => <option key={x.name} value={x.name}>{x.employee_name} ({x.name})</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Action"><select className={inputCls} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{ACTION_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <DateField label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v })} required />
        </div>
        <Field label="Details"><textarea rows={3} className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={{ Recognition: "e.g. Employee of the Month for the Apollo go-live", "Salary Revision": "e.g. Market correction, 12% from 1 January", "Promotion / Career Discussion": "e.g. Agreed a path to Tech Lead by Q3", "Training Plan": "e.g. Oracle Cloud certification sponsored", "Stay Interview": "e.g. Wants more client-facing work" }[f.type] || ""} /></Field>
        <p className="text-[11.5px] text-[var(--color-text-faint)]">Saved on the employee's record. An action in the last 90 days lowers their risk score.</p>
        {err && <Notice>{err}</Notice>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Log Action"}</Button></div>
      </form>
    </Modal>
  );
}
