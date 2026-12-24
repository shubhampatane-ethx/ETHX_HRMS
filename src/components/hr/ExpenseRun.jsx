// HR › Expense Claims › Monthly Expense Run. After the manager approves a claim: HR signs it off, Finance signs it off, the
// month's run is sent to payroll, and payment is marked done. Payroll and payment happen outside the system; these steps
// record the bookkeeping only. A claim approved on or before the company's cut-off day is due in that month's run; a later
// approval waits for the next run. The server decides who may sign off (see expenseRunSetup.js).
import { useState } from "react";
import { frappe } from "../../lib/api/frappeClient";
import { Button } from "../ui/primitives";
import { Async, Field, Grid, inputCls, Notice, Panel } from "../employee/EmployeeShell";
import { dmy, errMsg, isoDate, listTry, money, useAsync } from "../../lib/employeePortal";
import { alertDialog, confirmDialog } from "../ui/dialogs";
import { useAuth } from "../../context/AuthContext";

const DEFAULT_CUTOFF = 25;
const HR_ROLES = ["HR Manager", "HR User", "System Manager"];
const FIN_ROLES = ["Accounts Manager", "Accounts User", "System Manager"];
const CLAIM_FIELDS = ["name", "employee", "employee_name", "company", "currency", "posting_date", "total_claimed_amount", "total_sanctioned_amount", "approval_status", "custom_approved_on", "custom_hr_signoff_on", "custom_finance_signoff_on", "custom_payment_run", "custom_payroll_on", "custom_paid_on"];
const CLAIM_BASIC = ["name", "employee", "employee_name", "company", "currency", "posting_date", "total_claimed_amount", "total_sanctioned_amount", "approval_status"];

const pad = (n) => String(n).padStart(2, "0");
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
/** The cut-off date (YYYY-MM-DD) of month ym ("YYYY-MM"): the cut-off day, or the month's last day when the month is shorter. */
function cutoffOf(ym, day) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${y}-${pad(m)}-${pad(Math.min(day, last))}`;
}
const monthName = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
};
const amountOf = (c) => Number(c.total_sanctioned_amount || c.total_claimed_amount || 0);

async function loadRunData() {
  const [claims, companies] = await Promise.all([
    listTry("Expense Claim", { filters: [["approval_status", "=", "Approved"], ["docstatus", "=", 1]], fields: CLAIM_FIELDS, orderBy: "posting_date asc, creation asc" }, CLAIM_BASIC),
    frappe.getList("Company", { fields: ["name", "custom_expense_cutoff_day"], limit: 0 }).catch(() => []),
  ]);
  return {
    claims,
    // false until Admin › ERPNext Setup › Apply Again has added the run fields to the site
    ready: !claims.length || "custom_payroll_on" in claims[0],
    companies,
    cutoffByCompany: Object.fromEntries(companies.map((c) => [c.name, Number(c.custom_expense_cutoff_day) || DEFAULT_CUTOFF])),
  };
}

/** Sort the approved claims for the run of month ym: due now, waiting for the next run, or sent to payroll and not yet paid. */
function sortForRun(d, ym) {
  const out = { due: [], waiting: [], sent: [] };
  for (const c of d.claims) {
    if (c.custom_paid_on) continue; // closed
    if (c.custom_payment_run) {
      out.sent.push(c);
      continue;
    }
    const approvedOn = c.custom_approved_on || c.posting_date;
    const day = d.cutoffByCompany[c.company] || DEFAULT_CUTOFF;
    out[approvedOn <= cutoffOf(ym, day) ? "due" : "waiting"].push({ ...c, approvedOn });
  }
  return out;
}

/** Totals per currency, as text: "₹1,200 · $40". */
function totalsText(rows) {
  const byCurrency = {};
  for (const c of rows) byCurrency[c.currency || ""] = (byCurrency[c.currency || ""] || 0) + amountOf(c);
  const parts = Object.entries(byCurrency).map(([cur, sum]) => money(sum, cur || undefined));
  return parts.length ? parts.join(" · ") : money(0);
}

/** One server call for the whole list: the server checks each step's role and order (HR, then Finance, then payroll, then paid). */
async function updateAll(list, step) {
  if (!list.length) return { done: 0, failed: [] };
  try {
    const r = await frappe.callMethod("ethx_expense_run", { ...step, names: JSON.stringify(list.map((c) => c.name)) });
    return { done: (r?.done || []).length, failed: (r?.failed || []).map((f) => `${f.name}: ${f.error}`) };
  } catch (e) {
    return { done: 0, failed: [`${plural(list.length, "claim")}: ${errMsg(e, "not updated")}`] };
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function RunBody({ d, canHr, canFin, onDone }) {
  const companies = d.companies;
  const [ym, setYm] = useState(thisMonth);
  const [co, setCo] = useState(companies[0]?.name || "");
  const [draft, setDraft] = useState(String(d.cutoffByCompany[companies[0]?.name] || DEFAULT_CUTOFF));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const { due, waiting, sent } = sortForRun(d, ym);
  const label = monthName(ym);
  const hrPending = due.filter((c) => !c.custom_hr_signoff_on);
  const finPending = due.filter((c) => !c.custom_finance_signoff_on);
  const payrollReady = due.filter((c) => c.custom_hr_signoff_on && c.custom_finance_signoff_on);
  const currentCutoff = d.cutoffByCompany[co] || DEFAULT_CUTOFF;

  async function apply(list, step, { title, message, confirmLabel, doneText }) {
    if (!list.length) return;
    if (!(await confirmDialog({ title, message, confirmLabel }))) return;
    setBusy(true);
    setErr("");
    const { done, failed } = await updateAll(list, step);
    setBusy(false);
    if (failed.length) setErr(`${done} ${doneText}. ${plural(failed.length, "claim")} couldn't be updated: ${failed.join("; ")}`);
    else alertDialog({ tone: "success", title, message: `${plural(done, "claim")} ${doneText}.` });
    onDone?.();
  }

  const signOffHr = (list) => apply(list, { action: "signoff", stage: "hr" }, { title: "HR Sign-off", message: `Sign off ${plural(list.length, "claim")} for HR? This records that HR has checked them.`, confirmLabel: "HR Sign Off", doneText: "signed off by HR" });
  const signOffFinance = (list) => apply(list, { action: "signoff", stage: "finance" }, { title: "Finance Sign-off", message: `Sign off ${plural(list.length, "claim")} for Finance (${totalsText(list)})? This records that Finance has checked them.`, confirmLabel: "Finance Sign Off", doneText: "signed off by Finance" });
  const sendToPayroll = (list) => apply(list, { action: "payroll", payment_run: ym }, { title: `Send the ${label} Run to Payroll`, message: `${plural(list.length, "claim")} (${totalsText(list)}) go to the ${label} payroll run. Payroll itself is done outside the system.`, confirmLabel: "Send to Payroll", doneText: "sent to payroll" });
  const markPaid = (list) => apply(list, { action: "paid" }, { title: "Mark as Paid", message: `Record ${plural(list.length, "claim")} (${totalsText(list)}) as paid? The payment is made outside the system; this records today's date and closes the claim.`, confirmLabel: "Mark as Paid", doneText: "marked paid" });

  async function saveCutoff() {
    const n = Math.round(Number(draft));
    if (!co) return;
    if (!(n >= 1 && n <= 28)) return alertDialog({ tone: "error", title: "Cut-off Day", message: "Enter a day from 1 to 28." });
    setBusy(true);
    try {
      await frappe.updateDoc("Company", co, { custom_expense_cutoff_day: n });
      alertDialog({ tone: "success", title: "Cut-off Saved", message: `${co}: claims approved on or before day ${n} of the month are paid in that month's run.` });
    } catch (e) {
      alertDialog({ tone: "error", title: "Cut-off Not Saved", message: errMsg(e, "The cut-off day couldn't be saved.") });
    }
    setBusy(false);
    onDone?.();
  }

  const who = (c) => (
    <span>
      {c.employee_name || c.employee}
      <span className="block text-[11px] text-[var(--color-text-faint)]">{c.name}</span>
    </span>
  );
  const signedCell = (on, action, canDo) => {
    if (on) return <span className="text-[12.5px] text-[var(--color-green)]">Signed {dmy(on)}</span>;
    if (canDo) return <Button variant="ghost" size="sm" disabled={busy} onClick={action}>Sign off</Button>;
    return <span className="text-[12px] text-[var(--color-text-faint)]">Pending</span>;
  };

  return (
    <div className="space-y-4">
      {!d.ready && <Notice tone="info">The expense run fields aren't on the site yet. Run Admin › ERPNext Setup › Apply Again, then this page works.</Notice>}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Run Month">
          <input type="month" className={inputCls} value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} />
        </Field>
        {companies.length > 1 && (
          <Field label="Company">
            <select className={inputCls} value={co} onChange={(e) => { setCo(e.target.value); setDraft(String(d.cutoffByCompany[e.target.value] || DEFAULT_CUTOFF)); }}>
              {companies.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
        )}
        {co && (
          <>
            <Field label="Cut-off Day">
              <input type="number" min={1} max={28} className={inputCls} value={draft} disabled={!canFin} onChange={(e) => setDraft(e.target.value)} />
            </Field>
            {canFin && <Button variant="secondary" disabled={busy || Number(draft) === currentCutoff} onClick={saveCutoff}>Save Cut-off</Button>}
          </>
        )}
      </div>
      <p className="text-[13px] text-[var(--color-text-muted)]">
        <b className="text-[var(--color-text)]">{label}:</b> {plural(due.length, "claim")} due ({totalsText(due)}) · {waiting.length} waiting for the next run · {plural(sent.length, "claim")} sent to payroll, awaiting payment
      </p>
      {err && <p className="text-[12.5px] text-[var(--color-red-hover)]">{err}</p>}

      <div className="flex flex-wrap gap-2">
        {canHr && <Button variant="secondary" disabled={busy || !hrPending.length} onClick={() => signOffHr(hrPending)}>HR Sign Off All ({hrPending.length})</Button>}
        {canFin && <Button variant="secondary" disabled={busy || !finPending.length} onClick={() => signOffFinance(finPending)}>Finance Sign Off All ({finPending.length})</Button>}
        {canFin && <Button disabled={busy || !payrollReady.length} onClick={() => sendToPayroll(payrollReady)}>Send Ready Claims to Payroll ({payrollReady.length})</Button>}
      </div>
      <Grid rows={due} rowKey={(c) => c.name} empty={`Nothing is due in the ${label} run.`} columns={[
        { key: "employee_name", label: "Employee", render: who },
        { key: "approvedOn", label: "Approved On", render: (c) => dmy(c.approvedOn) },
        { key: "amount", label: "Amount", render: (c) => money(amountOf(c), c.currency || undefined) },
        { key: "hr", label: "HR", render: (c) => signedCell(c.custom_hr_signoff_on, () => signOffHr([c]), canHr) },
        { key: "fin", label: "Finance", render: (c) => signedCell(c.custom_finance_signoff_on, () => signOffFinance([c]), canFin) },
        { key: "ready", label: "Next Step", render: (c) => (c.custom_hr_signoff_on && c.custom_finance_signoff_on ? "Ready for payroll" : "Waiting for sign-off") },
      ]} />

      <div className="space-y-2">
        <p className="text-[12.5px] font-semibold text-[var(--color-text)]">Sent to payroll, awaiting payment ({sent.length})</p>
        {canFin && <Button variant="secondary" disabled={busy || !sent.length} onClick={() => markPaid(sent)}>Mark All Sent as Paid ({sent.length})</Button>}
        <Grid rows={sent} rowKey={(c) => c.name} empty="No claims are waiting for payment." columns={[
          { key: "employee_name", label: "Employee", render: who },
          { key: "custom_payment_run", label: "Run", render: (c) => c.custom_payment_run },
          { key: "custom_payroll_on", label: "Sent to Payroll", render: (c) => dmy(c.custom_payroll_on) },
          { key: "amount", label: "Amount", render: (c) => money(amountOf(c), c.currency || undefined) },
          { key: "paid", label: "", render: (c) => (canFin ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => markPaid([c])}>Mark paid</Button> : null) },
        ]} />
      </div>
      {waiting.length > 0 && (
        <p className="text-[12px] text-[var(--color-text-muted)]">
          Waiting for the next run (approved after the cut-off): {waiting.map((c) => `${c.employee_name || c.employee} (${c.name})`).join(", ")}
        </p>
      )}
    </div>
  );
}

export default function ExpenseRun({ onDone }) {
  const { user } = useAuth();
  const roles = user?.erpRoles || [];
  const canHr = roles.some((r) => HR_ROLES.includes(r));
  const canFin = roles.some((r) => FIN_ROLES.includes(r));
  const data = useAsync(loadRunData, []);
  return (
    <Panel title="Monthly Expense Run" hint="HR signs off each claim, Finance signs it off, the month's run goes to payroll, and payment is then marked done. Claims approved on or before the cut-off day are due in that month's run.">
      <Async state={data}>
        {(d) => <RunBody d={d} canHr={canHr} canFin={canFin} onDone={onDone} />}
      </Async>
    </Panel>
  );
}
