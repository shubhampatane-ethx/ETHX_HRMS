// The notification bell in the top bar: unread count, the latest notifications (approvals waiting, decisions, reminders,
// events) and a link from each one to the page where it's handled. Checked again every minute.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck } from "lucide-react";
import { frappe } from "../lib/api/frappeClient";
import { getNotifications } from "../lib/employeePortal";
import { useAuth } from "../context/AuthContext";
import { hasPermission } from "../permissions/roles";
import { isPageBlocked } from "../permissions/pageAccess";

const clean = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
const ago = (stamp) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(String(stamp).replace(" ", "T")).getTime()) / 60000));
  return mins < 60 ? `${mins || 1} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
};

/** Where a notification is acted on: the person's own page for their own request, the approvals page for approvers. */
export function notificationLink(n) {
  const own = /^your |^congratulations/i.test(clean(n.subject));
  const subject = clean(n.subject);
  switch (n.document_type) {
    case "Leave Application": return own ? "/employee/leave" : "/employee/approvals";
    case "Expense Claim": return own ? "/employee/expenses" : "/employee/approvals";
    case "Attendance Request": return own ? "/employee/attendance" : "/employee/approvals";
    case "Timesheet": return own ? "/employee/timesheet" : "/pm/approvals";
    case "Project": return `/pm/projects/${encodeURIComponent(n.document_name)}`;
    case "ETHX Cap Request": return own ? "/employee/tasks" : "/pm/approvals";
    case "ETHX Time Adjustment": return own ? "/employee/timesheet" : "/pm/approvals";
    case "ETHX Task Assignment": return "/employee/tasks";
    case "Task": return "/employee/tasks";
    case "Job Offer": return "/hr/recruitment/offers";
    case "Issue": return own ? "/employee/help" : "/hr/requests";
    case "Employee Promotion": return "/employee/profile";
    case "Event": return "/employee/calendar";
    case "Note": return "/employee/notifications";
    default:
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
  const box = useRef(null);

  useEffect(() => {
    if (!user?.email) return undefined;
    let live = true;
    const load = () => getNotifications(user.email, 20).then((r) => { if (live) setList(r); }).catch(() => { if (live) setList((l) => l || []); });
    load();
    const t = setInterval(load, 60000);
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

  async function openOne(n) {
    setOpen(false);
    if (!Number(n.read)) {
      setList((l) => l.map((x) => (x.name === n.name ? { ...x, read: 1 } : x)));
      frappe.updateDoc("Notification Log", n.name, { read: 1 }).catch(() => {});
    }
    const to = notificationLink(n);
    if (!isPageBlocked(user, to)) navigate(to);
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
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5">
            <span className="text-[13px] font-semibold text-[var(--color-text)]">Notifications</span>
            {unread > 0 && <button type="button" onClick={readAll} className="flex items-center gap-1 text-[11.5px] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"><CheckCheck size={13} /> Mark all read</button>}
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {!list ? <p className="px-4 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">Loading…</p>
              : list.length === 0 ? <p className="px-4 py-6 text-center text-[12.5px] text-[var(--color-text-muted)]">No notifications yet.</p>
                : list.map((n) => (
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
