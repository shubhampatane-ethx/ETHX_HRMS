// The notification bell in the top bar: unread count, the latest notifications (approvals waiting, decisions, reminders,
// events) and a link from each one to the page where it's handled. Checked again every minute.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, Monitor } from "lucide-react";
import { frappe } from "../lib/api/frappeClient";
import { getNotifications, isSentNotification } from "../lib/employeePortal";
import { useAuth } from "../context/AuthContext";
import { hasPermission } from "../permissions/roles";
import { isPageBlocked } from "../permissions/pageAccess";
import { notify } from "./ui/dialogs";
import { disablePush, enablePush, pushState, sendTestPush, syncPush } from "../lib/pushNotifications";

const clean = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
const ago = (stamp) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(String(stamp).replace(" ", "T")).getTime()) / 60000));
  return mins < 60 ? `${mins || 1} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
};

/** Where a notification is acted on: the person's own page for their own request, the approvals page for approvers. */
export function notificationLink(n) {
  const subject = clean(n.subject);
  // Their own request: "Your ..." news, or a confirmation of something they sent ("You approved ..." is a decision they made).
  const own = /^your |^congratulations/i.test(subject) || (isSentNotification(n) && !/^you /i.test(subject));
  switch (n.document_type) {
    case "Leave Application": return own ? "/employee/leave" : "/employee/approvals";
    case "Expense Claim": return own ? "/employee/expenses" : "/employee/approvals";
    case "Attendance Request": return own ? "/employee/attendance" : "/employee/approvals";
    case "Attendance": return "/employee/attendance";
    case "Timesheet": return own ? "/employee/timesheet" : "/pm/approvals";
    case "Project": return `/pm/projects/${encodeURIComponent(n.document_name)}`;
    case "ETHX Cap Request": return own ? "/employee/tasks" : "/pm/approvals";
    case "ETHX Time Adjustment": return own ? "/employee/timesheet" : "/pm/approvals";
    case "ETHX Task Assignment": return "/employee/tasks";
    case "Task": return "/employee/tasks";
    case "Job Offer": return "/hr/recruitment/offers";
    case "Issue": return own ? "/employee/help" : "/hr/requests";
    case "ETHX Resignation": return own ? "/employee/resignation" : "/hr/lifecycle?tab=resignations";
    case "Employee Promotion": return "/employee/profile";
    case "Event": return "/employee/calendar";
    case "Employee Advance":
    case "Travel Request": return own ? "/employee/expenses" : "/hr/expenses";
    case "Employee Grievance": return "/hr/requests";
    case "Employee Performance Feedback": return "/employee/goals";
    case "Interview Feedback": return "/hr/recruitment/interviews";
    case "Training Feedback": return "/hr/training";
    case "Note": return "/employee/notifications";
    default:
      if (/punch/i.test(subject)) return "/employee/attendance";
      if (/birthday|anniversary/i.test(subject)) return "/employee";
      if (/timesheet/i.test(subject)) return "/employee/timesheet";
      if (/approval/i.test(subject)) return "/employee/approvals";
      return "/employee/notifications";
  }
}

const CHIPS = [
  { id: "all", label: "All" },
  { id: "needs", label: "Needs you" },
  { id: "announce", label: "Announcements" },
  { id: "reminders", label: "Reminders" },
  { id: "people", label: "People" },
];
const isToday = (stamp) => String(stamp).slice(0, 10) === new Date().toLocaleDateString("en-CA");
const shortAgo = (stamp) => ago(stamp).replace(" min ago", "m").replace(" h ago", "h").replace(" d ago", "d");

/** Which filter chip a notification belongs to. Heuristic on the subject and where it leads; received items only. */
function categoryOf(n) {
  const s = clean(n.subject);
  if (isSentNotification(n)) return "sent";
  if (/punch|reminder|timesheet|due|expir/i.test(s)) return "reminders";
  if (/birthday|anniversary|joined|welcome|accepted|promot|resign|left the company|relieved/i.test(s)) return "people";
  if (/announcement|alerts are live|holiday|event|company/i.test(s) || n.document_type === "Event") return "announce";
  const link = notificationLink(n);
  if (/approval|waiting|asked for|pending|interview|feedback|requests|lifecycle|offer/i.test(s) || /approvals|interviews|offers|requests|lifecycle/.test(link)) return "needs";
  return "other";
}
const ACTION_LABEL = { needs: "Review", announce: "Read", reminders: "Open", people: "View", other: "Open", sent: "Open" };

export function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const box = useRef(null);
  // Remembers what has been seen, so a pop-up appears only for notifications that arrive after the page opened.
  const seen = useRef(null);
  const go = useRef(null);
  go.current = (n) => {
    if (!Number(n.read)) frappe.updateDoc("Notification Log", n.name, { read: 1 }).catch(() => {});
    const to = notificationLink(n);
    if (!isPageBlocked(user, to)) navigate(to);
  };

  useEffect(() => {
    if (!user?.email) return undefined;
    let live = true;
    const load = () => getNotifications(user.email, 30).then((r) => {
      if (!live) return;
      setList(r);
      if (seen.current === null) { seen.current = new Set(r.map((n) => n.name)); return; }
      for (const n of r) {
        if (seen.current.has(n.name)) continue;
        seen.current.add(n.name);
        if (!Number(n.read) && !isSentNotification(n)) {
          notify({ tone: "info", title: "New Notification", message: clean(n.subject), duration: 9000, onClick: () => go.current(n) });
        }
      }
    }).catch(() => { if (live) setList((l) => l || []); });
    load();
    const t = setInterval(load, 30000);
    return () => { live = false; clearInterval(t); };
  }, [user?.email]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const received = (list || []).filter((n) => !isSentNotification(n));
  const sentCount = (list || []).length - received.length;
  const unread = received.filter((n) => !Number(n.read)).length;
  const catCount = (id) => received.filter((n) => !Number(n.read) && categoryOf(n) === id).length;
  const visible = !list ? null : filter === "all" ? received : received.filter((n) => categoryOf(n) === filter);
  const today = (visible || []).filter((n) => isToday(n.creation));
  const earlier = (visible || []).filter((n) => !isToday(n.creation));

  async function openOne(n) {
    setOpen(false);
    if (!Number(n.read)) {
      setList((l) => l.map((x) => (x.name === n.name ? { ...x, read: 1 } : x)));
      frappe.updateDoc("Notification Log", n.name, { read: 1 }).catch(() => {});
    }
    const to = notificationLink(n);
    if (!isPageBlocked(user, to)) navigate(to);
  }
  // Desktop (system) notifications: this device gets the alerts in the operating system's notification panel.
  const [desktop, setDesktop] = useState("off");
  const [desktopBusy, setDesktopBusy] = useState(false);
  // Alerts already on in this browser: re-register it to whoever is signed in now.
  useEffect(() => { pushState().then((s) => { setDesktop(s); if (s === "on") syncPush(); }).catch(() => null); }, [user?.email]);
  async function toggleDesktop() {
    setDesktopBusy(true);
    try {
      if (desktop === "on") { await disablePush(); setDesktop("off"); notify({ tone: "info", title: "Desktop Alerts Off" }); }
      else { await enablePush(); setDesktop("on"); notify({ tone: "success", title: "Desktop Alerts On", message: "You'll get new notifications in your notification panel - a test is on its way." }); sendTestPush().catch(() => null); }
    } catch (e) {
      notify({ tone: "error", title: "Couldn't Change Alerts", message: e?.message || "Try again." });
      pushState().then(setDesktop).catch(() => null);
    }
    setDesktopBusy(false);
  }
  async function sendTest() {
    try { await sendTestPush(); notify({ tone: "success", title: "Test Sent", message: "Check your notification panel." }); }
    catch (e) { notify({ tone: "error", title: "Test Failed", message: e?.message || "Try again." }); }
  }
  async function readAll() {
    setList((l) => l.map((x) => ({ ...x, read: 1 })));
    await frappe.callMethod("frappe.desk.doctype.notification_log.notification_log.mark_all_as_read").catch(() => {});
  }

  function Row({ n }) {
    const cat = categoryOf(n);
    const isUnread = !Number(n.read);
    return (
      <div className={`flex gap-3 px-4 py-3 ${isUnread ? "bg-[color-mix(in_srgb,var(--color-red-wash)_45%,transparent)]" : ""}`}>
        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${isUnread ? "bg-[var(--color-red)]" : "bg-transparent"}`} />
        <button type="button" onClick={() => openOne(n)} className="min-w-0 flex-1 text-left">
          <span className="flex items-start justify-between gap-2">
            <span className={`text-[13px] leading-snug ${isUnread ? "font-semibold" : "font-medium"} text-[var(--color-text)]`}>{clean(n.subject)}</span>
            <span className="shrink-0 text-[11px] text-[var(--color-text-faint)]">{shortAgo(n.creation)}</span>
          </span>
        </button>
        {isUnread && cat !== "other" && cat !== "sent" && (
          <button type="button" onClick={() => openOne(n)} className="mt-0.5 h-7 shrink-0 self-start rounded-md bg-[var(--color-red)] px-3 text-[12px] font-medium text-white transition-colors hover:bg-[var(--color-red-hover)]">{ACTION_LABEL[cat]}</button>
        )}
      </div>
    );
  }

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`} aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]">
        <Bell size={16} strokeWidth={1.9} />
        {unread > 0 && <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--color-red)] px-1 text-[10px] font-semibold text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 flex max-h-[80vh] w-[24rem] flex-col overflow-hidden rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] shadow-xl">
          <div className="flex items-center justify-between gap-2 px-4 pt-4">
            <div className="flex items-center gap-2">
              <span className="text-[17px] font-semibold text-[var(--color-text)]">Notifications</span>
              {unread > 0 && <span className="rounded-full bg-[var(--color-red-wash)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-red-hover)]">{unread} new</span>}
            </div>
            {unread > 0 && <button type="button" onClick={readAll} className="flex items-center gap-1 text-[12px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><CheckCheck size={14} /> Mark all read</button>}
          </div>

          {desktop !== "unsupported" && (
            <div className={`mx-4 mt-3 flex items-center gap-3 rounded-lg border px-3 py-2.5 ${desktop === "on" ? "border-[var(--color-green)] bg-[color-mix(in_srgb,var(--color-green)_8%,transparent)]" : "border-[var(--color-border)] bg-[var(--color-surface-2)]"}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-surface)] text-[var(--color-text-muted)]"><Monitor size={16} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-[var(--color-text)]">Desktop alerts</span>
                <span className="block text-[11.5px] text-[var(--color-text-muted)]">
                  {desktop === "on" ? <>On for this computer · <button type="button" onClick={sendTest} className="font-medium text-[var(--color-red-hover)] hover:underline">Send a test</button></>
                    : desktop === "blocked" ? "Blocked in this browser's settings" : "Off - get alerts even when HRMS 360 is closed"}
                </span>
              </span>
              <button type="button" role="switch" aria-checked={desktop === "on"} aria-label="Desktop alerts" onClick={toggleDesktop} disabled={desktopBusy || desktop === "blocked"}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${desktop === "on" ? "bg-[var(--color-green)]" : "bg-[var(--color-border-strong)]"}`}>
                <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${desktop === "on" ? "translate-x-[22px]" : "translate-x-0.5"}`} />
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 px-4 pt-3 pb-3" role="tablist">
            {CHIPS.map((c) => {
              const n = c.id === "all" ? unread : catCount(c.id);
              const on = filter === c.id;
              return (
                <button key={c.id} type="button" role="tab" aria-selected={on} onClick={() => setFilter(c.id)}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${on ? "border-[var(--color-text)] bg-[var(--color-text)] text-[var(--color-surface)]" : "border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"}`}>
                  {c.label}
                  {n > 0 && <span className={`rounded-full px-1.5 text-[10px] font-semibold leading-[16px] ${on ? "bg-[var(--color-surface)] text-[var(--color-text)]" : "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"}`}>{n > 9 ? "9+" : n}</span>}
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--color-border)]">
            {!visible ? <p className="px-4 py-8 text-center text-[12.5px] text-[var(--color-text-muted)]">Loading…</p>
              : visible.length === 0 ? <p className="px-4 py-8 text-center text-[12.5px] text-[var(--color-text-muted)]">Nothing here yet.</p>
                : (
                  <>
                    {today.length > 0 && <p className="px-4 pt-3 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--color-text-faint)]">TODAY</p>}
                    {today.map((n) => <Row key={n.name} n={n} />)}
                    {earlier.length > 0 && <p className="px-4 pt-3 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--color-text-faint)]">EARLIER</p>}
                    {earlier.map((n) => <Row key={n.name} n={n} />)}
                  </>
                )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--color-border)] px-4 py-2.5">
            {hasPermission(user, "dashboard.employee") && !isPageBlocked(user, "/employee/notifications") ? (
              <button type="button" onClick={() => { setOpen(false); navigate("/employee/notifications"); }} className="text-[12.5px] font-semibold text-[var(--color-red-hover)] hover:underline">View all notifications</button>
            ) : <span />}
            <span className="text-[11.5px] text-[var(--color-text-faint)]">Sent by you: {sentCount}</span>
          </div>
        </div>
      )}
    </div>
  );
}
