// Quick actions at the top of a dashboard, by role. Everyone with an employee account gets the employee actions; managers
// (who approve their team's timesheets) add Pending Approvals; HR adds Add Employee, New Requisition and Post Announcement.
// Each action is shown only if the person may open its page and the page isn't blocked for them.
import { Link } from "react-router-dom";
import { CalendarClock, Clock, ClipboardCheck, LifeBuoy, Megaphone, Receipt, UserPlus, Briefcase, Timer } from "lucide-react";
import { Button } from "./ui/primitives";
import { useAuth } from "../context/AuthContext";
import { hasPermission } from "../permissions/roles";
import { isPageBlocked } from "../permissions/pageAccess";

/** The actions this person may use, in order: employee, then manager, then HR. Pure, so it can be checked without rendering. */
export function actionsFor(user) {
  if (!user) return [];
  const employee = hasPermission(user, "leave.own.apply");
  const manager = hasPermission(user, "timesheets.team.view");
  const hr = hasPermission(user, "employees.create");
  const list = [];
  if (employee) {
    list.push(
      { to: "/employee/attendance", label: "Check In / Out", icon: Clock },
      { to: "/employee/leave", label: "Apply Leave", icon: CalendarClock },
      { to: "/employee/timesheet", label: "Submit Timesheet", icon: Timer },
      { to: "/employee/expenses", label: "Add Expense", icon: Receipt },
      { to: "/employee/help", label: "Raise Request", icon: LifeBuoy },
    );
  }
  if (manager) list.push({ to: "/employee/approvals", label: "Pending Approvals", icon: ClipboardCheck });
  if (hr) {
    list.push(
      { to: "/hr/employees", label: "Add Employee", icon: UserPlus },
      { to: "/hr/recruitment/requisitions", label: "New Requisition", icon: Briefcase },
      { to: "/hr/announcements", label: "Post Announcement", icon: Megaphone },
    );
  }
  return list.filter((a) => !isPageBlocked(user, a.to));
}

/** The role's buttons, for the header row of a dashboard (no section of its own). */
export function DashboardActions() {
  const { user } = useAuth();
  const actions = actionsFor(user);
  if (!actions.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Quick actions">
      {actions.map((a) => {
        const Icon = a.icon;
        return (
          <Link key={a.to} to={a.to}>
            <Button variant="secondary" size="sm"><Icon size={14} /> {a.label}</Button>
          </Link>
        );
      })}
    </div>
  );
}
