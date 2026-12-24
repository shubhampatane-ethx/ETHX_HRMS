// Project & Time Management, stage 2 (installed from Admin › ERPNext Setup): tasks and employee allocation.
//   - Work tasks are ordinary project Tasks: planned hours, dates, priority, milestone / parent task and whether their
//     hours are billable. Their dates must sit inside the project's and their planned hours inside its total hours allocated.
//   - An allocation is the existing assignment Task ("[ETHX Assignment]"): person, project, dates, role and now an
//     allocation % of their day. Overlapping allocations may not add up to more than 100% on any date (unless the
//     Administrator allows over-allocation and a reason is recorded), and nobody is allocated twice to one project at
//     the same time. Releasing an allocation (Completed / Cancelled) releases the task assignments under it.
//   - "ETHX Task Assignment" puts an allocated person on a task of the same project with an individual hour cap; the
//     caps on a task can't add up to more than its planned hours.
//   - Employees see and update their own task assignments through two server methods (they can't edit tasks).

export const TASK_ASSIGNMENT = "ETHX Task Assignment";
export const TASK_ASSIGNMENT_STATES = ["Active", "Completed", "Released"];

const perm = (role, write) => ({ role, read: 1, ...(write ? { write: 1, create: 1, delete: 1 } : {}) });

export const PROJECT_WORK_DOCTYPES = [{
  name: TASK_ASSIGNMENT,
  what: "A person's assignment to a project task, with their maximum hours",
  doc: {
    name: TASK_ASSIGNMENT, module: "Custom", custom: 1, track_changes: 1, title_field: "employee_name",
    fields: [
      { fieldname: "project", label: "Project", fieldtype: "Link", options: "Project", reqd: 1, in_list_view: 1, in_standard_filter: 1 },
      { fieldname: "task", label: "Task", fieldtype: "Link", options: "Task", reqd: 1, in_list_view: 1 },
      { fieldname: "allocation", label: "Allocation", fieldtype: "Link", options: "Task", reqd: 1, description: "The person's allocation to this project" },
      { fieldname: "assignee", label: "Assignee", fieldtype: "Data", reqd: 1, in_standard_filter: 1, description: "Login, or employee ID for someone without a login" },
      { fieldname: "employee_name", label: "Employee Name", fieldtype: "Data", read_only: 1, in_list_view: 1 },
      { fieldname: "max_hours", label: "Maximum Hours", fieldtype: "Float", reqd: 1, in_list_view: 1 },
      { fieldname: "status", label: "Status", fieldtype: "Select", options: TASK_ASSIGNMENT_STATES.join("\n"), default: "Active", in_list_view: 1, in_standard_filter: 1 },
      { fieldname: "progress", label: "Progress (%)", fieldtype: "Percent" },
      { fieldname: "completed_on", label: "Completed On", fieldtype: "Date", read_only: 1 },
      { fieldname: "note", label: "Note", fieldtype: "Small Text" },
    ],
    permissions: [perm("System Manager", true), perm("HR Manager", true), perm("HR User", true), perm("Projects Manager", true), perm("Projects User")],
  },
}];

export const PROJECT_WORK_FIELDS = [
  { dt: "Task", fieldname: "custom_billable", label: "Billable Hours", fieldtype: "Check", default: "1", insert_after: "expected_time", description: "Hours on this task count toward client billing (billable projects only)" },
];

// Shared Python: read "Key: value" lines from an assignment description, and an allocation's % of the day. In Frappe's
// sandbox a function only sees globals (frappe) - not the script's variables or its other functions - so each one is
// self-contained and gets every value passed in.
const HELPERS = `
def line_of(text, key):
    i = (text or "").find(key + ":")
    if i < 0:
        return ""
    return (text[i + len(key) + 1:].split("\\n")[0].split("<")[0]).strip()

def pct_of(text, limit):
    # Self-contained: a sandbox function can't call line_of().
    t = text or ""
    i = t.find("Allocation:")
    if i >= 0:
        v = t[i + 11:].split("\\n")[0].split("<")[0].replace("%", "").strip()
        if v:
            return frappe.utils.flt(v)
    i = t.find("Hours per day:")
    if i >= 0:
        h = frappe.utils.flt(t[i + 14:].split("\\n")[0].split("<")[0].strip())
        if h:
            return h * 100.0 / (limit or 8)
    return 100.0
`;

const SEE_ALL = `
user = frappe.session.user
held = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
sees_all = user == "Administrator" or "System Manager" in held or "HR Manager" in held or "HR User" in held
`;

// Allocations (assignment tasks): dates inside the project, no duplicate on one project, at most 100% a day.
// Work tasks: dates inside the project, planned hours inside the budget.
const TASK_CHECKS = `${HELPERS}
text = doc.description or ""
is_alloc = "[ETHX Assignment]" in text
proj = frappe.db.get_value("Project", doc.project, ["expected_start_date", "expected_end_date", "custom_budget_hours", "project_name"], as_dict=True) if doc.project else None
dates_changed = doc.is_new() or doc.has_value_changed("exp_start_date") or doc.has_value_changed("exp_end_date") or doc.has_value_changed("project")
if proj and dates_changed and doc.status not in ("Completed", "Cancelled"):
    what = "An allocation" if is_alloc else "A task"
    if proj.expected_start_date and doc.exp_start_date and str(doc.exp_start_date) < str(proj.expected_start_date):
        frappe.throw(what + " can't start before the project does (" + frappe.utils.formatdate(proj.expected_start_date) + ").")
    if proj.expected_end_date and doc.exp_end_date and str(doc.exp_end_date) > str(proj.expected_end_date):
        frappe.throw(what + " can't end after the project's planned end (" + frappe.utils.formatdate(proj.expected_end_date) + "). Extend the project first.")
if proj and is_alloc:
    who = line_of(text, "Assignee")
    alloc_changed = dates_changed or doc.has_value_changed("description")
    if who and alloc_changed and doc.status not in ("Completed", "Cancelled"):
        limit = frappe.utils.flt(frappe.db.get_single_value("ETHX Project Settings", "daily_hour_limit")) or 8
        mine = pct_of(text, limit)
        if mine <= 0:
            frappe.throw("An allocation must be more than 0 hours a day.")
        found = frappe.get_all("Task", filters={"description": ["like", "%Assignee: " + who + "%"], "status": ["not in", ["Completed", "Cancelled"]], "name": ["!=", doc.name or ""], "exp_start_date": ["<=", doc.exp_end_date], "exp_end_date": [">=", doc.exp_start_date]}, fields=["name", "project", "description", "exp_start_date", "exp_end_date"])
        others = []
        for o in found:
            if "[ETHX Assignment]" in (o.description or "") and line_of(o.description, "Assignee") == who:
                others.append(o)
        for o in others:
            if o.project == doc.project:
                frappe.throw("This person is already allocated to this project from " + frappe.utils.formatdate(o.exp_start_date) + " to " + frappe.utils.formatdate(o.exp_end_date) + " (" + o.name + "). Edit that allocation instead.")
    # Releasing an allocation releases the task assignments under it.
    if doc.has_value_changed("status") and doc.status in ("Completed", "Cancelled") and not doc.is_new():
        for r in frappe.get_all("ETHX Task Assignment", filters={"allocation": doc.name, "status": "Active"}, pluck="name"):
            frappe.db.set_value("ETHX Task Assignment", r, "status", "Released")
if proj and not is_alloc and not doc.get("is_group") and doc.status != "Cancelled" and frappe.utils.flt(proj.custom_budget_hours) > 0:
    if doc.is_new() or doc.has_value_changed("expected_time") or doc.has_value_changed("project") or doc.has_value_changed("status"):
        used = 0
        for t in frappe.get_all("Task", filters={"project": doc.project, "status": ["!=", "Cancelled"], "is_group": 0, "name": ["!=", doc.name or ""]}, fields=["expected_time", "description"]):
            if "[ETHX Assignment]" not in (t.description or ""):
                used = used + frappe.utils.flt(t.expected_time)
        if used + frappe.utils.flt(doc.expected_time) > frappe.utils.flt(proj.custom_budget_hours) + 0.001:
            frappe.throw("Planned task hours would reach " + str(round(used + frappe.utils.flt(doc.expected_time), 1)) + " h, over the project's " + str(frappe.utils.flt(proj.custom_budget_hours)) + " h allocated in total (" + str(round(used, 1)) + " h already planned).")
`;

// A task assignment: the allocation and task belong to the same project and person, the dates overlap, and the caps
// on a task stay within its planned hours.
const TASK_ASSIGNMENT_CHECK = `${HELPERS}${SEE_ALL}
task = frappe.db.get_value("Task", doc.task, ["name", "project", "subject", "expected_time", "exp_start_date", "exp_end_date", "is_group", "status", "description"], as_dict=True)
alloc = frappe.db.get_value("Task", doc.allocation, ["name", "project", "status", "exp_start_date", "exp_end_date", "description"], as_dict=True)
if not task or "[ETHX Assignment]" in (task.description or ""):
    frappe.throw("Choose a task of the project.")
if not alloc or "[ETHX Assignment]" not in (alloc.description or ""):
    frappe.throw("Choose the person's allocation to the project.")
if task.project != alloc.project:
    frappe.throw("The task and the allocation belong to different projects.")
if not sees_all and not doc.flags.get("ethx_self_assign"):
    row = frappe.db.get_value("Project", task.project, ["custom_project_manager", "owner", "custom_other_managers"], as_dict=True)
    if not row or ((row.custom_project_manager or row.owner) != user and user not in (row.custom_other_managers or "").split(",")):
        frappe.throw("Only the manager of this project, HR or the Administrator can assign its tasks.")
doc.project = task.project
doc.assignee = line_of(alloc.description, "Assignee")
if not doc.assignee:
    frappe.throw("The allocation has no assignee.")
emp = frappe.db.get_value("Employee", {"user_id": doc.assignee}, "employee_name") if "@" in doc.assignee else frappe.db.get_value("Employee", doc.assignee, "employee_name")
doc.employee_name = emp or doc.assignee
if doc.status == "Active":
    if alloc.status in ("Completed", "Cancelled"):
        frappe.throw("That allocation has been released. Allocate the person to the project again first.")
    if task.is_group:
        frappe.throw(task.subject + " is a group task. Assign one of its sub-tasks.")
    if task.exp_start_date and alloc.exp_end_date and str(alloc.exp_end_date) < str(task.exp_start_date):
        frappe.throw("The allocation ends before the task starts.")
    if task.exp_end_date and alloc.exp_start_date and str(alloc.exp_start_date) > str(task.exp_end_date):
        frappe.throw("The allocation starts after the task ends.")
    for r in frappe.get_all("ETHX Task Assignment", filters={"task": doc.task, "status": ["!=", "Released"], "name": ["!=", doc.name or ""]}, fields=["allocation", "status"]):
        if r.allocation == doc.allocation and r.status == "Active":
            frappe.throw("This person is already assigned to this task. Change their hours there instead.")
if doc.status == "Completed" and not doc.completed_on:
    doc.completed_on = frappe.utils.nowdate()
`;

// The signed-in employee's task assignments, with each task and project.
const MY_TASKS_API = `${HELPERS}
user = frappe.session.user
emp = frappe.db.get_value("Employee", {"user_id": user}, "name")
keys = [user]
if emp:
    keys.append(emp)
rows = frappe.get_all("ETHX Task Assignment", filters={"assignee": ["in", keys]}, fields=["name", "project", "task", "allocation", "max_hours", "status", "progress", "completed_on", "note", "modified"], order_by="modified desc", limit_page_length=500)
# Allocated to a project = every phase and task of that project is open to them (virtual rows, not individual assignments).
alloc_of = {}
for a in frappe.get_all("Task", filters={"description": ["like", "%[ETHX Assignment]%"], "status": ["not in", ["Completed", "Cancelled"]]}, fields=["name", "project", "description"]):
    if line_of(a.description, "Assignee") in keys and a.project not in alloc_of:
        alloc_of[a.project] = a.name
have = set([r.task for r in rows])
for pj in alloc_of.keys():
    for t in frappe.get_all("Task", filters={"project": pj, "status": ["not in", ["Completed", "Cancelled"]]}, fields=["name", "project", "description", "progress", "modified"]):
        if t.name in have or "[ETHX Assignment]" in (t.description or ""):
            continue
        have.add(t.name)
        rows.append({"name": "", "project": t.project, "task": t.name, "allocation": alloc_of[t.project], "max_hours": None, "status": "Active", "progress": t.progress, "completed_on": None, "note": None, "modified": t.modified, "virtual": 1})
names = []
projects = []
for r in rows:
    names.append(r.task)
    projects.append(r.project)
tasks = frappe.get_all("Task", filters={"name": ["in", names]}, fields=["name", "subject", "project", "expected_time", "exp_start_date", "exp_end_date", "priority", "progress", "status", "custom_billable", "description", "parent_task", "is_group"]) if names else []
parents = []
for t in tasks:
    if t.parent_task and t.parent_task not in parents:
        parents.append(t.parent_task)
groups = frappe.get_all("Task", filters={"name": ["in", parents]}, fields=["name", "subject"]) if parents else []
projs = frappe.get_all("Project", filters={"name": ["in", projects]}, fields=["name", "project_name", "custom_billing_type"]) if projects else []
frappe.response["message"] = {"rows": rows, "tasks": tasks, "groups": groups, "projects": projs}
`;

// The assignee updates their progress, or marks their part complete. The task's progress follows its assignments.
const TASK_PROGRESS_API = `${HELPERS}
user = frappe.session.user
emp = frappe.db.get_value("Employee", {"user_id": user}, "name")
keys = [user]
if emp:
    keys.append(emp)
args = frappe.form_dict
name = args.get("assignment")
task_name = args.get("task")
if not name and task_name:
    # A task of an allocated project that has no assignment yet: the person takes it on with their allocation.
    t = frappe.db.get_value("Task", task_name, ["name", "project", "status", "is_group", "description"], as_dict=True)
    if not t or t.is_group or "[ETHX Assignment]" in (t.description or "") or t.status in ("Completed", "Cancelled"):
        frappe.throw("This task can't be updated.")
    existing = frappe.get_all("ETHX Task Assignment", filters={"task": t.name, "assignee": ["in", keys], "status": ["!=", "Released"]}, fields=["name"], limit_page_length=1)
    if existing:
        name = existing[0].name
    else:
        alloc = None
        for a in frappe.get_all("Task", filters={"project": t.project, "status": ["not in", ["Completed", "Cancelled"]], "description": ["like", "%[ETHX Assignment]%"]}, fields=["name", "description"]):
            if line_of(a.description, "Assignee") in keys:
                alloc = a.name
        if not alloc:
            frappe.throw("You aren't allocated to this project.")
        ta = frappe.get_doc({"doctype": "ETHX Task Assignment", "project": t.project, "task": t.name, "allocation": alloc, "status": "Active", "progress": 0})
        ta.flags.ethx_self_assign = True
        ta.insert(ignore_permissions=True)
        name = ta.name
row = frappe.db.get_value("ETHX Task Assignment", name, ["name", "assignee", "status", "task"], as_dict=True) if name else None
if not row:
    frappe.throw("Task assignment not found.")
if row.assignee != user and row.assignee != emp:
    frappe.throw("This task isn't assigned to you.")
if row.status != "Active":
    frappe.throw("This task assignment is " + row.status + " - it can't be updated.")
p = frappe.utils.cint(args.get("progress"))
if p < 0:
    p = 0
if p > 100:
    p = 100
complete = frappe.utils.cint(args.get("complete"))
values = {"progress": 100 if complete else p}
if complete:
    values["status"] = "Completed"
    values["completed_on"] = frappe.utils.nowdate()
frappe.db.set_value("ETHX Task Assignment", name, values)
total = 0
count = 0
done = True
for r in frappe.get_all("ETHX Task Assignment", filters={"task": row.task, "status": ["in", ["Active", "Completed"]]}, fields=["progress", "status"]):
    total = total + frappe.utils.flt(r.progress)
    count = count + 1
    if r.status != "Completed":
        done = False
task_values = {"progress": round(total / count, 1) if count else 0}
if count and done:
    task_values["status"] = "Completed"
    task_values["completed_on"] = frappe.utils.nowdate()
frappe.db.set_value("Task", row.task, task_values)
frappe.response["message"] = values
`;

export const PROJECT_WORK_SCRIPTS = [
  { name: "ETHX - Task and allocation checks", script_type: "DocType Event", reference_doctype: "Task", doctype_event: "Before Validate", script: TASK_CHECKS, what: "Tasks and allocations stay inside the project's dates; planned task hours inside its budget; nobody over 100% a day (unless an allowed override has a reason) or allocated twice to one project" },
  { name: "ETHX - Task assignment checks", script_type: "DocType Event", reference_doctype: TASK_ASSIGNMENT, doctype_event: "Before Save", script: TASK_ASSIGNMENT_CHECK, what: "A task is assigned through the person's allocation on the same project, and the hour caps fit inside the task's planned hours" },
  { name: "ETHX - My tasks", script_type: "API", api_method: "ethx_my_tasks", script: MY_TASKS_API, what: "Employees see the project tasks assigned to them" },
  { name: "ETHX - Task progress", script_type: "API", api_method: "ethx_task_progress", script: TASK_PROGRESS_API, what: "Employees update progress on their own task assignments, or mark them complete" },
];
