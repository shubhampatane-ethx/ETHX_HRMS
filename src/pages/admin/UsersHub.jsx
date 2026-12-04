import { useSearchParams } from "react-router-dom";
import { ClipboardList, HardHat, UserCog, Users, UsersRound } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { useAsync } from "../../lib/employeePortal";
import AdminUsers from "./Users";
import ProjectManagers from "./ProjectManagers";
import Employees from "../hr/Employees";

// One place for everyone: a single switch picks who is listed. Employees and contractors share one list (with all the
// filters); HR users and Project Managers are logins with extra access, managed in their own lists.
const VIEWS = [
  { id: "all", label: "All People", icon: UsersRound },
  { id: "employees", label: "Employees", icon: Users },
  { id: "contractors", label: "Contractors", icon: HardHat },
  { id: "hr", label: "HR Users", icon: UserCog },
  { id: "project-managers", label: "Project Managers", icon: ClipboardList },
];

/** How many active people are in each view (null while loading or when the list can't be read). */
async function countPeople() {
  const roleCount = (roles) => frappe.getList("Has Role", { parent: "User", filters: [["role", "in", roles], ["parenttype", "=", "User"]], fields: ["parent"], limit: 0 })
    .then((r) => new Set(r.map((x) => x.parent)).size).catch(() => null);
  const [people, hr, pm] = await Promise.all([
    frappe.getList("Employee", { filters: [["status", "=", "Active"]], fields: ["name", "custom_is_contractor"], limit: 0 })
      .catch(() => frappe.getList("Employee", { filters: [["status", "=", "Active"]], fields: ["name"], limit: 0 }))
      .catch(() => null),
    roleCount(["HR Manager", "HR User"]),
    roleCount(["Projects Manager"]),
  ]);
  const contractors = people ? people.filter((p) => Number(p.custom_is_contractor) === 1).length : null;
  return {
    all: people ? people.length : null,
    employees: people ? people.length - contractors : null,
    contractors,
    hr,
    "project-managers": pm,
  };
}

/** Admin › Users: every person in one place (?tab=employees, contractors, hr, project-managers). */
export default function UsersHub() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const view = VIEWS.some((v) => v.id === raw) ? raw : "all";
  const counts = useAsync(countPeople, []);
  const pick = (id) => setParams((p) => {
    const next = new URLSearchParams(p);
    next.delete("open");
    if (id === "all") next.delete("tab"); else next.set("tab", id);
    return next;
  });

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Who to list" className="flex flex-wrap gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5">
        {VIEWS.map(({ id, label, icon: Icon }) => {
          const on = view === id;
          const n = counts.data?.[id];
          return (
            <button key={id} type="button" role="tab" aria-selected={on} onClick={() => pick(id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors ${on ? "bg-[var(--color-red-wash)] text-[var(--color-red-hover)]" : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"}`}>
              <Icon size={15} /> {label}
              {n != null && <span className={`min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold ${on ? "bg-[var(--color-red)] text-[var(--color-on-accent)]" : "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"}`}>{n}</span>}
            </button>
          );
        })}
      </div>
      {view === "all" && <Employees group="all" />}
      {view === "employees" && <Employees group="staff" />}
      {view === "contractors" && <Employees key="contractors" contractorsOnly group="contractors" />}
      {view === "hr" && <AdminUsers />}
      {view === "project-managers" && <ProjectManagers />}
    </div>
  );
}
