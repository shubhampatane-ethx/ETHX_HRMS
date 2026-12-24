import { Outlet, useLocation } from "react-router-dom";
import { PageBoundary } from "../PageBoundary";
import { PageLoading } from "../PageLoading";
import { ArrowLeft, Briefcase, ClipboardList, HeartHandshake, Cake, CalendarCheck, CalendarClock, Contact, FileBarChart2, FileSignature, FileText, Gauge, GraduationCap, Inbox, Kanban, Laptop, LayoutDashboard, LayoutGrid, Megaphone, Network, Repeat, Settings2, SlidersHorizontal, Timer, TrendingUp, UserPlus, UserRound, Users, Wallet } from "lucide-react";
import { useMemo, Suspense } from "react";
import { Sidebar } from "./Sidebar";
import { useAuth } from "../../context/AuthContext";
import { hasPermission, isStaffEmployee } from "../../permissions/roles";
import { Topbar } from "./Topbar";
import { RecruitmentPipeline } from "./RecruitmentPipeline";
import { useClientScope } from "../../lib/clientScope";
import { HR_SETUP_SECTIONS, slugify } from "../../lib/hrSetupConfig";
import { coreSection, flattenNav, moduleSection, switchLink } from "./navSections";

// A setup page or report from the HR setup config, by its doctype (its own page if it has one).
const SETUP_ITEMS = HR_SETUP_SECTIONS.flatMap((s) => s.items);
const setupLink = (doctype, label) => {
  const item = SETUP_ITEMS.find((i) => i.doctype === doctype);
  return item && !item.disabled ? { to: item.to || `/hr/setup/${slugify(doctype)}`, label: label || item.label, adminOnly: item.adminOnly } : null;
};

// The HR menu, one section per HRMS 360 module (lib/modules.js). A client sees only the sections of the modules they
// have; Core HR and Reports & Setup are always there.
const MY_PROJECTS = { label: "Project Management", icon: Briefcase, children: [{ to: "/pm/projects", label: "Projects" }, { to: "/pm/assignments", label: "Assignments" }, { to: "/pm/approvals", label: "Timesheet Approvals" }, { to: "/pm/timesheets", label: "Team Timesheets" }] };

/** The module sections of the HR menu. `myProjects` adds the project pages (every project, for HR). */
export function hrSections({ myProjects = false } = {}) {
  return [
    coreSection("Core HR", [
      { to: "/hr/employees", label: "Employees", icon: Users },
      { to: "/hr/hierarchy", label: "Hierarchy", icon: Network },
      { to: "/hr/communication", label: "Birthday & Event Emails", icon: Cake },
    ]),
    moduleSection("employee", [
      { to: "/hr/lifecycle", label: "Lifecycle", icon: Repeat },
      { to: "/hr/retention", label: "Employee Retention", icon: HeartHandshake },
      {
        label: "Time & Leave",
        icon: CalendarCheck,
        children: [
          { to: "/hr/attendance", label: "Attendance" },
          { to: "/hr/shifts", label: "Shifts" },
          setupLink("Attendance Request"),
          { to: "/hr/leave", label: "Leave" },
          setupLink("Compensatory Leave Request", "Compensatory Leave"),
        ].filter(Boolean),
      },
      {
        label: "Expenses & Payroll",
        icon: Wallet,
        children: [
          { to: "/hr/expenses", label: "Expense Claims" },
          setupLink("Employee Advance"),
          setupLink("Travel Request"),
          { to: "/hr/payroll", label: "Payroll" },
        ].filter(Boolean),
      },
      { to: "/hr/assets", label: "Asset Management", icon: Laptop },
      { to: "/hr/requests", label: "Employee Requests", icon: Inbox },
      { to: "/hr/announcements", label: "Announcements", icon: Megaphone },
      { to: "/hr/policies", label: "Policies & Documents", icon: FileText },
    ]),
    moduleSection("recruitment", [
      // In the order of the hiring flow: requirement -> opening -> candidates -> interviews -> offer -> joining.
      { to: "/hr/recruitment", label: "Overview & Reports", icon: LayoutGrid, end: true },
      { to: "/hr/recruitment/requisitions", label: "Requisitions", icon: ClipboardList },
      { to: "/hr/recruitment/openings", label: "Job Openings", icon: Kanban },
      { to: "/hr/recruitment/candidates?view=search", label: "CV Matching & Screening", icon: Contact },
      { to: "/hr/recruitment/candidates", label: "Candidate Database", icon: Contact, end: true },
      { to: "/hr/recruitment/interviews", label: "Interviews", icon: CalendarClock },
      { to: "/hr/recruitment/offers", label: "Offers", icon: FileSignature },
      { to: "/hr/recruitment/client-review", label: "Client Review & SOW", icon: FileSignature },
      { to: "/hr/onboarding", label: "Onboarding", icon: UserPlus },
    ]),
    moduleSection("projects", [
      myProjects && MY_PROJECTS,
      { to: "/hr/timesheets", label: "Timesheets", icon: Timer },
      { to: "/hr/resources", label: "Resources", icon: Gauge },
    ]),
    moduleSection("learning", [
      { to: "/hr/performance", label: "Performance", icon: TrendingUp },
      { to: "/hr/training", label: "Training", icon: GraduationCap },
    ]),
  ];
}

/** Dashboard plus every HR section (Admin's HR Workspace menu and page titles). */
export const TOP_NAV = [{ to: "/hr", label: "Dashboard", icon: LayoutDashboard }, ...hrSections()];

// HR staff are employees too: their own self-service pages (the /employee routes) sit in the HR
// sidebar as one group, so they work from a single workspace instead of switching to the portal.
// The pages used most are listed directly; the rest sit under "More" to keep the menu short.
const SELF_SERVICE_MAIN = [
  { to: "/employee/attendance", label: "My Attendance" },
  { to: "/employee/leave", label: "My Leave" },
  { to: "/employee/timesheet", label: "My Timesheet" },
  { to: "/employee/approvals", label: "My Approvals" },
  { to: "/employee/team", label: "My Team" },
  { to: "/employee/payslips", label: "My Payslips" },
  { to: "/employee/expenses", label: "My Expense Claims" },
];
const SELF_SERVICE_MORE = [
  { to: "/employee/calendar", label: "Calendar & Holidays" },
  { to: "/employee/documents", label: "My Documents" },
  { to: "/employee/assets", label: "My Assets" },
  { to: "/employee/help", label: "Help & Requests" },
  { to: "/employee/resignation", label: "My Resignation" },
  { to: "/employee/benefits", label: "My Benefits" },
  { to: "/employee/goals", label: "My Goals & Feedback" },
  { to: "/employee/training", label: "My Training" },
  { to: "/employee/notifications", label: "Notifications" },
];
/** Every self-service page, flat (page titles, and workspaces that build their own group). */
export const SELF_SERVICE_PAGES = [...SELF_SERVICE_MAIN, ...SELF_SERVICE_MORE];
export const SELF_SERVICE = {
  label: "My Self-Service",
  icon: UserRound,
  children: [...SELF_SERVICE_MAIN, { label: "More", children: SELF_SERVICE_MORE }],
};

// Pages reached outside the sidebar, listed only so the top bar shows the right title.
const HIDDEN_PAGES = [
  { to: "/employee", label: "Dashboard" },
  { to: "/employee/profile", label: "My Profile" },
  { to: "/employee/search", label: "Search" },
  { to: "/employee/interviews", label: "My Interviews" },
];

/** The one Dashboard link: staff who are also employees get the combined dashboard (/employee). */
export function dashboardLink(user, workspaceHome) {
  return { to: isStaffEmployee(user) ? "/employee" : workspaceHome, label: "Dashboard", icon: LayoutDashboard };
}

/**
 * HR sidebar: Dashboard first, then HR work by module. With view "work" (HR staff who are employees, on HR pages) the
 * Dashboard opens the HR Dashboard (its My Dashboard tab leads to their own pages); without a view (search, Access Control) the
 * person's own self-service is listed too, so every page is in one menu.
 */
export function hrNav(user, view) {
  const isAdmin = hasPermission(user, "dashboard.admin");
  const split = view === "work" && isStaffEmployee(user);
  return [
    ...(isAdmin ? [{ to: "/admin", label: "Back to Admin", icon: ArrowLeft }] : []),
    split ? { to: "/employee?view=hr", label: "Dashboard", icon: LayoutDashboard, end: true } : dashboardLink(user, "/hr"),
    ...(!split && isStaffEmployee(user) ? [SELF_SERVICE] : []),
    // HR has full access to projects: the project pages sit in the Projects section (Admin has its own menu for them).
    ...hrSections({ myProjects: !isAdmin && hasPermission(user, "dashboard.pm") }),
    coreSection("Reports & Setup", hrSetupGroups(isAdmin), SlidersHorizontal),
  ];
}

/**
 * The last two menu areas: Reports (every report page) and Setup (masters and settings, in one list). Work pages
 * that live in the setup config (attendance requests, advances, travel) sit under their module sections instead.
 */
export function hrSetupGroups(isAdmin = false) {
  const reports = HR_SETUP_SECTIONS.filter((s) => /Reports/.test(s.title)).flatMap((s) => s.items).filter((i) => !i.disabled).map((i) => setupLink(i.doctype));
  const setup = [
    setupLink("Company"),
    setupLink("Branch", "Office Locations"),
    setupLink("Department", "Departments"),
    setupLink("Designation", "Designations"),
    setupLink("Employee Group", "Employee Groups"),
    setupLink("Employee Grade", "Employee Grades"),
    setupLink("Employee Checkin", "Employee Checkins"),
    setupLink("HR Settings"),
    setupLink("Payroll Settings"),
    setupLink("Daily Work Summary Group", "Daily Work Summary Groups"),
  ].filter((i) => i && (isAdmin || !i.adminOnly));
  const clean = (list) => list.filter(Boolean).map(({ to, label }) => ({ to, label }));
  return [
    // Analytics & MIS and the HR Reports page first, then ERPNext's report pages.
    { label: "Reports", icon: FileBarChart2, children: [{ to: "/hr/analytics", label: "Analytics & MIS" }, { to: "/hr/reports", label: "HR Reports" }, ...clean(reports)] },
    { label: "Setup", icon: Settings2, children: clean(setup) },
  ];
}

/** Longest-prefix match across both top-level links and grouped children, for the topbar title. */
export function hrTitleFor(pathname) {
  const flat = [
    ...flattenNav(TOP_NAV),
    ...SELF_SERVICE_PAGES,
    ...HIDDEN_PAGES,
    ...flattenNav(hrSetupGroups(true)),
    // Setup pages reachable from elsewhere (e.g. the expense claim setup page) still get their title.
    ...SETUP_ITEMS.filter((i) => i.doctype).map((i) => ({ to: i.to || `/hr/setup/${slugify(i.doctype)}`, label: i.label })),
  ];
  const match = [...flat]
    .sort((a, b) => b.to.length - a.to.length)
    .find((n) => pathname === n.to || pathname.startsWith(`${n.to}/`));
  return match?.label ?? "HR";
}

export function HRLayout() {
  const client = useClientScope(); // the super admin's client; switching reloads the page for that client
  const { pathname } = useLocation();
  const { user } = useAuth();
  const isAdmin = hasPermission(user, "dashboard.admin");
  // Administrator can open every HR page too, with a way back to the admin workspace
  const nav = useMemo(() => hrNav(user, "work"), [user]);
  return (
    <div className="flex h-screen overflow-hidden bg-[var(--color-bg)]">
      <Sidebar title={isAdmin ? "HR Workspace (Admin)" : "HR Workspace"} items={nav} switchTo={isStaffEmployee(user) ? switchLink("work", "hr") : undefined} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar search roleLabel={isAdmin ? "Admin" : "HR"} pageTitle={hrTitleFor(pathname)} />
        <main className="flex-1 overflow-y-auto p-6">
          {(pathname.startsWith("/hr/recruitment") || pathname.startsWith("/hr/onboarding")) && <RecruitmentPipeline />}
          <PageBoundary><Suspense key={client || "all"} fallback={<PageLoading />}><Outlet /></Suspense></PageBoundary>
        </main>
      </div>
    </div>
  );
}