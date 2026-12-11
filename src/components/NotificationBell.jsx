// The notification bell in the top bar: unread count, the latest notifications (approvals waiting, decisions, reminders,
// events) and a link from each one to the page where it's handled. Checked again every minute.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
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

export function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("all");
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

  const unread = (list || []).filter((n) => !Number(n.read)).length;
  const shown = !list ? null : tab === "sent" ? list.filter(isSentNotification) : tab === "received" ? list.filter((n) => !isSentNotification(n)) : list;
  const count = (rows) => rows.filter((n) => !Number(n.read)).length;
  const tabs = [
    { id: "all", label: "All", n: unread },
    { id: "received", label: "Received", n: count((list || []).filter((n) => !isSentNotification(n))) },
    { id: "sent", label: "Sent", n: count((list || []).filter(isSentNotification)) },
  ];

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
  async function readAll() {
    setList((l) => l.map((x) => ({ ...x, read: 1 })));
    await frappe.callMethod("frappe.desk.doctype.notification_log.notification_log.mark_all_as_read").catch(() => {});
  }

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`} aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)]">
        <Bell size={16} strokeWidth={1.9} />
        {unread > 0 && <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--color-red)] px-1 text-[10px] font-semibold text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[22rem] overflow-hidden rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface)] shadow-xl">
          <div className="flex items-center gap-2 px-4 pt-3 pb-2">
            <span className="text-[14px] font-semibold text-[var(--color-text)]">Notifications</span>
            {unread > 0 && <span className="rounded-full bg-[var(--color-red)] px-1.5 text-[10.5px] font-semibold leading-[18px] text-white">{unread}</span>}
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 pb-3">
            {desktop !== "unsupported" && (
              <label className={`flex items-center gap-2.5 rounded-md px-2 py-1 ${desktop === "on" ? "bg-[color-mix(in_srgb,var(--color-green)_12%,transparent)]" : "bg-[var(--color-surface-2)]"}`}>
                <button type="button" role="switch" aria-checked={desktop === "on"} aria-label="Desktop alerts" onClick={toggleDesktop}
                  disabled={desktopBusy || desktop === "blocked"}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${desktop === "on" ? "bg-[var(--color-green)]" : "bg-[var(--color-border-strong)]"}`}>
                  <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${desktop === "on" ? "translate-x-[18px]" : "translate-x-0.5"}`} />
                </button>
                <span className="text-[12px] font-semibold text-[var(--color-text)]">Desktop alerts</span>
                <span className={`text-[11.5px] font-medium ${desktop === "on" ? "text-[var(--color-green)]" : desktop === "blocked" ? "text-[var(--color-red-hover)]" : "text-[var(--color-text-muted)]"}`}>{desktop === "on" ? "On" : desktop === "blocked" ? "Blocked in browser" : "Off"}</span>
              </label>
            )}
            {unread > 0 && <button type="button" onClick={readAll} className="inline-flex h-7 items-center rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2.5 text-[12px] font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)]">Mark all read</button>}
          </div>
          <div className="flex gap-1 border-b border-[var(--color-border)] px-3 py-1.5" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${tab === t.id ? "bg-[var(--color-surface-2)] text-[var(--color-text)]" : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"}`}>
                {t.label}{t.n > 0 && <span className="rounded-full bg-[var(--color-red)] px-1.5 text-[9.5px] font-semibold leading-[15px] text-white">{t.n > 9 ? "9+" : t.n}</span>}
              </button>
            ))}
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {!shown ? <p className="px-4 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">Loading…</p>
              : shown.length === 0 ? <p className="px-4 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">{tab === "sent" ? "Nothing sent yet." : tab === "received" ? "Nothing received yet." : "No notifications yet."}</p>
                : shown.map((n) => (
                  <button key={n.name} type="button" onClick={() => openOne(n)} className={`flex w-full gap-2.5 border-b border-[var(--color-border)] px-4 py-2.5 text-left last:border-0 hover:bg-[var(--color-surface-2)] ${Number(n.read) ? "" : "bg-[color-mix(in_srgb,var(--color-red-wash)_55%,transparent)]"}`}>
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${Number(n.read) ? "bg-transparent" : "bg-[var(--color-red)]"}`} />
                    <span className="min-w-0"><span className="block text-[12.5px] leading-snug text-[var(--color-text)]">{clean(n.subject)}</span><span className="mt-0.5 block text-[10.5px] text-[var(--color-text-faint)]">{ago(n.creation)}</span></span>
                  </button>
                ))}
          </div>
          {hasPermission(user, "dashboard.employee") && !isPageBlocked(user, "/employee/notifications") && (
            <button type="button" onClick={() => { setOpen(false); navigate("/employee/notifications"); }} className="block w-full border-t border-[var(--color-border)] px-4 py-2 text-center text-[12px] text-[var(--color-red-hover)] hover:bg-[var(--color-surface-2)]">View All</button>
          )}
        </div>
      )}
    </div>
  );
}
