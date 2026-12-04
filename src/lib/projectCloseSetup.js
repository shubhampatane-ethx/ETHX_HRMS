// Project & Time Management, stages 4 and 5 (installed from Admin › ERPNext Setup): review, billing and closure.
//   - ethx_project_hours: a project's approved and pending hours, billable hours and (Time & Material) the amount, for
//     Budget & Billing on Project Details and for the closure review.
//   - ethx_close_project: Review & Close. Lists what still blocks closure (open tasks; for billable projects, hours not
//     yet submitted or approved and open cap / adjustment requests), and on Confirm Closure (with a sign-off) releases
//     only this project's allocations, completes its task assignments, marks it Closed, optionally archives it and
//     records the closure on its timeline. Non-billable projects skip the time and billing checks.
import { TASK_ASSIGNMENT } from "./projectWorkSetup";
import { CAP_REQUEST, TIME_ADJUSTMENT } from "./projectTimeSetup";

const ACCESS = `
user = frappe.session.user
held = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
sees_all = user == "Administrator" or "System Manager" in held or "HR Manager" in held or "HR User" in held
project = frappe.form_dict.get("project")
p = frappe.db.get_value("Project", project, ["name", "project_name", "custom_project_manager", "owner", "custom_other_managers", "custom_billing_type", "custom_rate", "custom_rate_currency", "custom_budget_hours", "custom_stage", "status", "expected_end_date"], as_dict=True) if project else None
if not p:
    frappe.throw("Project not found.")
if not sees_all and (p.custom_project_manager or p.owner) != user and user not in (p.custom_other_managers or "").split(","):
    frappe.throw("Only the manager of this project, HR or the Administrator can do this.")
`;

// Hours on the project's submitted timesheets: approved (actuals) and waiting; billable = line billable and its task
// billable; drafts not yet submitted are counted separately.
const HOURS = `
approved = 0
pending = 0
billable = 0
drafts = 0
draft_people = []
billable_tasks = {}
for t in frappe.get_all("Task", filters={"project": project}, fields=["name", "custom_billable"]):
    billable_tasks[t.name] = frappe.utils.cint(t.custom_billable) if t.custom_billable is not None else 1
lines = frappe.get_all("Timesheet Detail", filters={"project": project, "parenttype": "Timesheet"}, fields=["parent", "hours", "is_billable", "task", "custom_line_status"])
parents = []
for l in lines:
    if l.parent not in parents:
        parents.append(l.parent)
state = {}
who = {}
for s in frappe.get_all("Timesheet", filters={"name": ["in", parents]}, fields=["name", "docstatus", "employee_name"]) if parents else []:
    state[s.name] = s.docstatus
    who[s.name] = s.employee_name
for l in lines:
    st = state.get(l.parent)
    h = frappe.utils.flt(l.hours)
    if st == 1:
        if l.custom_line_status == "Approved":
            approved = approved + h
            if frappe.utils.cint(l.is_billable) and (not l.task or billable_tasks.get(l.task, 1)):
                billable = billable + h
        else:
            pending = pending + h
    elif st == 0:
        drafts = drafts + h
        if who.get(l.parent) and who.get(l.parent) not in draft_people:
            draft_people.append(who.get(l.parent))
planned = 0
for t in frappe.get_all("Task", filters={"project": project, "status": ["!=", "Cancelled"], "is_group": 0}, fields=["expected_time", "description"]):
    if "[ETHX Assignment]" not in (t.description or ""):
        planned = planned + frappe.utils.flt(t.expected_time)
rate = frappe.utils.flt(p.custom_rate)
hours = {"approved": approved, "pending": pending, "billable": billable, "drafts": drafts, "draft_people": draft_people, "planned": planned, "budget": frappe.utils.flt(p.custom_budget_hours), "billing_type": p.custom_billing_type or "", "rate": rate, "currency": p.custom_rate_currency or "", "amount": billable * rate if p.custom_billing_type == "Time & Material" else 0}
`;

const PROJECT_HOURS_API = `${ACCESS}${HOURS}
frappe.response["message"] = hours
`;

const CLOSE_PROJECT_API = `${ACCESS}${HOURS}
args = frappe.form_dict
preview = frappe.utils.cint(args.get("preview"))
billable_project = p.custom_billing_type in ("Time & Material", "Fixed Price")
blockers = []
open_tasks = []
for t in frappe.get_all("Task", filters={"project": project, "status": ["not in", ["Completed", "Cancelled"]], "is_group": 0}, fields=["name", "subject", "description"]):
    if "[ETHX Assignment]" not in (t.description or ""):
        open_tasks.append(t.subject)
if open_tasks:
    blockers.append(str(len(open_tasks)) + " task(s) still open: " + ", ".join(open_tasks[:8]) + (" …" if len(open_tasks) > 8 else ""))
if billable_project:
    if drafts > 0:
        blockers.append(str(round(drafts, 2)) + " h on timesheets not submitted yet (" + ", ".join(draft_people[:6]) + ")")
    if pending > 0:
        blockers.append(str(round(pending, 2)) + " h submitted but not approved yet")
    caps = frappe.db.count("${CAP_REQUEST}", {"project": project, "status": "Pending"})
    if caps:
        blockers.append(str(caps) + " cap extension request(s) waiting for a decision")
    adjs = frappe.db.count("${TIME_ADJUSTMENT}", {"project": project, "status": "Pending"})
    if adjs:
        blockers.append(str(adjs) + " adjustment request(s) waiting for a decision")
allocations = []
for a in frappe.get_all("Task", filters={"project": project, "description": ["like", "%[ETHX Assignment]%"], "status": ["not in", ["Completed", "Cancelled"]]}, fields=["name", "description"]):
    allocations.append(a.name)
active_tasks = frappe.get_all("${TASK_ASSIGNMENT}", filters={"project": project, "status": "Active"}, pluck="name")
result = {"blockers": blockers, "hours": hours, "allocations": len(allocations), "task_assignments": len(active_tasks), "billable": billable_project}
if preview:
    frappe.response["message"] = result
else:
    if p.custom_stage in ("Closed", "Cancelled"):
        frappe.throw("This project is already " + p.custom_stage + ".")
    if blockers:
        frappe.throw("The project can't be closed yet: " + "; ".join(blockers) + ".")
    signoff = (args.get("signoff") or "").strip()
    if not signoff:
        frappe.throw("Record the sign-off (who signed off the handover, and anything to note).")
    today = frappe.utils.nowdate()
    for name in allocations:
        frappe.db.set_value("Task", name, {"status": "Completed", "completed_on": today})
    for name in active_tasks:
        frappe.db.set_value("${TASK_ASSIGNMENT}", name, {"status": "Completed", "completed_on": today})
    values = {"custom_stage": "Closed", "status": "Completed"}
    if frappe.utils.cint(args.get("archive")):
        values["is_active"] = "No"
    frappe.db.set_value("Project", project, values)
    note = "Project closed by " + user + ". Sign-off: " + signoff + ". Released " + str(len(allocations)) + " allocation(s) and completed " + str(len(active_tasks)) + " task assignment(s)."
    if billable_project:
        note = note + " Approved hours: " + str(round(approved, 2)) + " (" + str(round(billable, 2)) + " billable)."
    frappe.get_doc({"doctype": "Comment", "comment_type": "Comment", "reference_doctype": "Project", "reference_name": project, "content": "[Project Note] " + note}).insert(ignore_permissions=True)
    result["closed"] = True
    frappe.response["message"] = result
`;

export const PROJECT_CLOSE_SCRIPTS = [
  { name: "ETHX - Project hours", script_type: "API", api_method: "ethx_project_hours", script: PROJECT_HOURS_API, what: "A project's approved, pending and billable hours, and the Time & Material amount, for its manager, HR and the Administrator" },
  { name: "ETHX - Close project", script_type: "API", api_method: "ethx_close_project", script: CLOSE_PROJECT_API, what: "Review & Close: closure is blocked by open tasks (and, for billable projects, unsubmitted or unapproved hours and open requests); closing needs a sign-off, releases this project's allocations and completes its task assignments" },
];
