// Project & Time Management, stage 3 (installed from Admin › ERPNext Setup): billable time against caps.
//   - Submitting a timesheet checks every entry: the daily hour limit and future-date rule (Admin › Settings), no time
//     on non-billable or not-yet-active projects, the person is allocated to the project that day, and when they have
//     tasks on that project the entry is on one of their tasks.
//   - Caps: hours on a task can't pass the person's maximum. Used hours are the task's hours on their submitted
//     timesheets (pending and approved) - a returned timesheet is cancelled, so its hours are released, and a line is
//     only ever counted once however often it is reviewed.
//   - Cap Extension Request: the person asks for extra hours with a reason; the project's manager approves (the cap
//     grows, and the task's planned hours too if needed, within the project budget) or rejects it with a reason.
//   - Adjustment Request: a change to approved hours, with a reason; on approval the daily limit and cap are checked
//     again, the line is changed and the change is recorded on the timesheet.
import { TASK_ASSIGNMENT } from "./projectWorkSetup";

export const CAP_REQUEST = "ETHX Cap Request";
export const TIME_ADJUSTMENT = "ETHX Time Adjustment";
export const REQUEST_STATES = ["Pending", "Approved", "Rejected"];

const perm = (role, write) => ({ role, read: 1, ...(write ? { write: 1, create: 1 } : {}) });
const PERMS = [perm("System Manager", true), perm("HR Manager", true), perm("HR User", true), perm("Projects Manager", true), perm("Projects User")];
const DECISION = [
  { fieldname: "status", label: "Status", fieldtype: "Select", options: REQUEST_STATES.join("\n"), default: "Pending", in_list_view: 1, in_standard_filter: 1 },
  { fieldname: "decision_note", label: "Decision Note", fieldtype: "Small Text" },
  { fieldname: "decided_by", label: "Decided By", fieldtype: "Link", options: "User", read_only: 1 },
  { fieldname: "decided_on", label: "Decided On", fieldtype: "Datetime", read_only: 1 },
];

export const PROJECT_TIME_DOCTYPES = [
  {
    name: CAP_REQUEST,
    what: "Requests for more hours on a task than the person's cap",
    doc: {
      name: CAP_REQUEST, module: "Custom", custom: 1, track_changes: 1, title_field: "employee_name",
      fields: [
        { fieldname: "task_assignment", label: "Task Assignment", fieldtype: "Link", options: TASK_ASSIGNMENT, reqd: 1 },
        { fieldname: "project", label: "Project", fieldtype: "Link", options: "Project", in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "task", label: "Task", fieldtype: "Link", options: "Task", in_list_view: 1 },
        { fieldname: "assignee", label: "Assignee", fieldtype: "Data" },
        { fieldname: "employee_name", label: "Employee Name", fieldtype: "Data", in_list_view: 1 },
        { fieldname: "current_cap", label: "Current Cap (h)", fieldtype: "Float", read_only: 1 },
        { fieldname: "used_hours", label: "Hours Used (h)", fieldtype: "Float", read_only: 1 },
        { fieldname: "extra_hours", label: "Extra Hours Asked", fieldtype: "Float", reqd: 1, in_list_view: 1 },
        { fieldname: "reason", label: "Reason", fieldtype: "Small Text", reqd: 1 },
        ...DECISION,
      ],
      permissions: PERMS,
    },
  },
  {
    name: TIME_ADJUSTMENT,
    what: "Requests to change hours that were already approved",
    doc: {
      name: TIME_ADJUSTMENT, module: "Custom", custom: 1, track_changes: 1, title_field: "employee_name",
      fields: [
        { fieldname: "timesheet", label: "Timesheet", fieldtype: "Link", options: "Timesheet", reqd: 1 },
        { fieldname: "detail", label: "Timesheet Line", fieldtype: "Data", reqd: 1 },
        { fieldname: "employee", label: "Employee", fieldtype: "Link", options: "Employee" },
        { fieldname: "employee_name", label: "Employee Name", fieldtype: "Data", in_list_view: 1 },
        { fieldname: "project", label: "Project", fieldtype: "Link", options: "Project", in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "task", label: "Task", fieldtype: "Link", options: "Task" },
        { fieldname: "work_date", label: "Date", fieldtype: "Date", in_list_view: 1 },
        { fieldname: "original_hours", label: "Approved Hours", fieldtype: "Float", read_only: 1 },
        { fieldname: "new_hours", label: "Corrected Hours", fieldtype: "Float", reqd: 1, in_list_view: 1 },
        { fieldname: "reason", label: "Reason", fieldtype: "Small Text", reqd: 1 },
        ...DECISION,
      ],
      permissions: PERMS,
    },
  },
];

// Shared Python. Functions get every value passed in (in the sandbox a function only sees globals).
const HELPERS = `
def line_of(text, key):
    i = (text or "").find(key + ":")
    if i < 0:
        return ""
    return (text[i + len(key) + 1:].split("\\n")[0].split("<")[0]).strip()

def used_on_task(task, employee, skip_sheet):
    sheets = frappe.get_all("Timesheet", filters={"employee": employee, "docstatus": 1, "name": ["!=", skip_sheet or ""]}, pluck="name")
    if not sheets:
        return 0
    total = 0
    for r in frappe.get_all("Timesheet Detail", filters={"parent": ["in", sheets], "parenttype": "Timesheet", "task": task}, fields=["hours"]):
        total = total + frappe.utils.flt(r.hours)
    return total

def day_totals(employee, day, skip_sheet):
    # (all hours on the day, billable hours on the day) across the employee's other timesheets
    sheets = frappe.get_all("Timesheet", filters={"employee": employee, "docstatus": ["<", 2], "name": ["!=", skip_sheet or ""], "start_date": ["<=", day], "end_date": [">=", day]}, pluck="name")
    if not sheets:
        return 0, 0
    total = 0
    billable = 0
    for r in frappe.get_all("Timesheet Detail", filters={"parent": ["in", sheets], "parenttype": "Timesheet"}, fields=["hours", "from_time", "is_billable"]):
        if str(r.from_time)[:10] == day:
            total = total + frappe.utils.flt(r.hours)
            if r.is_billable:
                billable = billable + frappe.utils.flt(r.hours)
    return total, billable
`;

const SEE_ALL = `
user = frappe.session.user
held = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
sees_all = user == "Administrator" or "System Manager" in held or "HR Manager" in held or "HR User" in held
`;

// Every entry is checked when the timesheet is submitted (drafts can be saved freely and are checked then).
const TIME_ENTRY_RULES = `${HELPERS}
limit = frappe.utils.flt(frappe.db.get_single_value("ETHX Project Settings", "daily_hour_limit")) or 8
allow_future = frappe.utils.cint(frappe.db.get_single_value("ETHX Project Settings", "allow_future_entries"))
today = frappe.utils.nowdate()
user_id = frappe.db.get_value("Employee", doc.employee, "user_id") or ""
keys = [doc.employee]
if user_id:
    keys.append(user_id)
days = {}
bill_days = {}
on_task = {}
checked = {}
for log in doc.time_logs:
    day = str(log.from_time)[:10]
    days[day] = days.get(day, 0) + frappe.utils.flt(log.hours)
    if log.is_billable:
        bill_days[day] = bill_days.get(day, 0) + frappe.utils.flt(log.hours)
    if not allow_future and day > today:
        frappe.throw("Row " + str(log.idx) + ": " + frappe.utils.formatdate(day) + " is in the future. Time can only be entered for days that have happened.")
    if not log.project:
        continue
    # "Project Review" lines (non-billable projects only) take hours without a task assignment or cap.
    is_review = "Task: Project Review" in str(log.description or "")
    key = log.project + "|" + day + ("|review" if is_review else "")
    if key not in checked:
        proj = frappe.db.get_value("Project", log.project, ["project_name", "custom_billing_type", "custom_approval"], as_dict=True) or {}
        label = proj.get("project_name") or log.project
        if is_review and proj.get("custom_billing_type") != "Non-Billable":
            frappe.throw("Row " + str(log.idx) + ": Project Review is only for non-billable projects. Log " + label + " hours against your assigned tasks.")
        if proj.get("custom_billing_type") == "Non-Billable" and not is_review:
            frappe.throw("Row " + str(log.idx) + ": " + label + " is a non-billable project. Use the Project Review line for its hours.")
        if proj.get("custom_approval") in ("Draft", "Pending Approval"):
            frappe.throw(label + " isn't active yet, so it can't take hours.")
        allocated = False
        for a in frappe.get_all("Task", filters={"project": log.project, "description": ["like", "%[ETHX Assignment]%"], "status": ["!=", "Cancelled"], "exp_start_date": ["<=", day], "exp_end_date": [">=", day]}, fields=["description", "status", "completed_on"]):
            if line_of(a.description, "Assignee") in keys and not (a.status == "Completed" and a.completed_on and str(a.completed_on) < day):
                allocated = True
        if not allocated:
            frappe.throw("Row " + str(log.idx) + ": you aren't allocated to " + label + " on " + frappe.utils.formatdate(day) + ".")
        checked[key] = True
    mine = [] if is_review else frappe.get_all("${TASK_ASSIGNMENT}", filters={"project": log.project, "assignee": ["in", keys]}, fields=["name", "task", "status", "max_hours"])
    if mine:
        hit = None
        for m in mine:
            if m.task == log.task:
                hit = m
        if not hit:
            frappe.throw("Row " + str(log.idx) + ": choose one of your tasks on " + (frappe.db.get_value("Project", log.project, "project_name") or log.project) + " for these hours.")
        if hit.status == "Released":
            frappe.throw("Row " + str(log.idx) + ": you've been released from " + (frappe.db.get_value("Task", hit.task, "subject") or hit.task) + ".")
        on_task[hit.name] = on_task.get(hit.name, 0) + frappe.utils.flt(log.hours)
for day in days:
    other_total, other_billable = day_totals(doc.employee, day, doc.name)
    total = days[day] + other_total
    billable = bill_days.get(day, 0) + other_billable
    if total > 24 + 0.001:
        frappe.throw(frappe.utils.formatdate(day) + " would have " + str(round(total, 2)) + " h logged, over the 24 h a day limit.")
    if billable > limit + 0.001:
        frappe.throw(frappe.utils.formatdate(day) + " would have " + str(round(billable, 2)) + " h on billable projects, over the " + str(limit) + " h a day billable limit.")
for name in on_task:
    m = frappe.db.get_value("${TASK_ASSIGNMENT}", name, ["task", "max_hours"], as_dict=True)
    used = used_on_task(m.task, doc.employee, doc.name)
    if used + on_task[name] > frappe.utils.flt(m.max_hours) + 0.001:
        subject = frappe.db.get_value("Task", m.task, "subject") or m.task
        frappe.throw("Over your cap on " + subject + ": " + str(round(used + on_task[name], 2)) + " h of " + str(frappe.utils.flt(m.max_hours)) + " h (" + str(round(used, 2)) + " h already submitted). Lower the hours, or request a cap extension.")
`;

// The person asks for more hours on one of their tasks.
const REQUEST_CAP_API = `${HELPERS}
user = frappe.session.user
emp = frappe.db.get_value("Employee", {"user_id": user}, "name")
args = frappe.form_dict
ta = frappe.db.get_value("${TASK_ASSIGNMENT}", args.get("assignment"), ["name", "project", "task", "assignee", "employee_name", "max_hours", "status"], as_dict=True) if args.get("assignment") else None
if not ta:
    frappe.throw("Task assignment not found.")
if ta.assignee != user and ta.assignee != emp:
    frappe.throw("This task isn't assigned to you.")
if ta.status != "Active":
    frappe.throw("This task assignment is " + ta.status + ".")
extra = frappe.utils.flt(args.get("extra_hours"))
reason = (args.get("reason") or "").strip()
if extra <= 0:
    frappe.throw("Ask for at least some extra hours.")
if not reason:
    frappe.throw("Give the reason you need more hours.")
if frappe.db.exists("${CAP_REQUEST}", {"task_assignment": ta.name, "status": "Pending"}):
    frappe.throw("You already have a cap extension request waiting for this task.")
req = frappe.get_doc({"doctype": "${CAP_REQUEST}", "task_assignment": ta.name, "project": ta.project, "task": ta.task, "assignee": ta.assignee, "employee_name": ta.employee_name, "current_cap": ta.max_hours, "used_hours": used_on_task(ta.task, emp, ""), "extra_hours": extra, "reason": reason, "status": "Pending"})
req.insert(ignore_permissions=True)
frappe.response["message"] = req.name
`;

// The project's manager (or HR) decides. Approving grows the cap, and the task's planned hours if the caps would
// pass them - as long as the project's planned hours stay inside its budget.
const CAP_DECISION = `${SEE_ALL}
old = doc.get_doc_before_save()
prev = old.status if old else "Pending"
if doc.status != prev:
    if prev != "Pending":
        frappe.throw("This request has already been " + prev.lower() + ".")
    if not sees_all:
        row = frappe.db.get_value("Project", doc.project, ["custom_project_manager", "owner", "custom_other_managers"], as_dict=True)
        if not row or ((row.custom_project_manager or row.owner) != user and user not in (row.custom_other_managers or "").split(",")):
            frappe.throw("Only the manager of this project, HR or the Administrator can decide cap requests.")
    if doc.status == "Rejected" and not (doc.decision_note or "").strip():
        frappe.throw("Give the reason for rejecting the request.")
    if doc.status == "Approved":
        ta = frappe.db.get_value("${TASK_ASSIGNMENT}", doc.task_assignment, ["name", "task", "max_hours", "status"], as_dict=True)
        if not ta or ta.status != "Active":
            frappe.throw("The task assignment is no longer active.")
        task = frappe.db.get_value("Task", ta.task, ["expected_time", "project"], as_dict=True)
        new_cap = frappe.utils.flt(ta.max_hours) + frappe.utils.flt(doc.extra_hours)
        others = 0
        for r in frappe.get_all("${TASK_ASSIGNMENT}", filters={"task": ta.task, "status": ["!=", "Released"], "name": ["!=", ta.name]}, fields=["max_hours"]):
            others = others + frappe.utils.flt(r.max_hours)
        need = others + new_cap - frappe.utils.flt(task.expected_time)
        if need > 0.001:
            budget = frappe.utils.flt(frappe.db.get_value("Project", task.project, "custom_budget_hours"))
            if budget > 0:
                planned = 0
                for t in frappe.get_all("Task", filters={"project": task.project, "status": ["!=", "Cancelled"], "is_group": 0}, fields=["expected_time", "description"]):
                    if "[ETHX Assignment]" not in (t.description or ""):
                        planned = planned + frappe.utils.flt(t.expected_time)
                if planned + need > budget + 0.001:
                    frappe.throw("Approving needs " + str(round(need, 1)) + " more planned hours on the task, which would take the project to " + str(round(planned + need, 1)) + " h - over its " + str(budget) + " h allocated in total. Raise the total hours or reject the request.")
            frappe.db.set_value("Task", ta.task, "expected_time", frappe.utils.flt(task.expected_time) + need)
        frappe.db.set_value("${TASK_ASSIGNMENT}", ta.name, "max_hours", new_cap)
    doc.decided_by = frappe.session.user
    doc.decided_on = frappe.utils.now()
`;

// The person asks to change hours that were approved.
const REQUEST_ADJUSTMENT_API = `
user = frappe.session.user
args = frappe.form_dict
sheet = frappe.db.get_value("Timesheet", args.get("timesheet"), ["name", "employee", "employee_name", "docstatus"], as_dict=True) if args.get("timesheet") else None
if not sheet or frappe.db.get_value("Employee", sheet.employee, "user_id") != user:
    frappe.throw("Timesheet not found.")
line = frappe.db.get_value("Timesheet Detail", {"name": args.get("detail"), "parent": sheet.name}, ["name", "hours", "project", "task", "from_time", "custom_line_status"], as_dict=True)
if not line:
    frappe.throw("Timesheet line not found.")
if sheet.docstatus != 1 or line.custom_line_status != "Approved":
    frappe.throw("Only approved hours need an adjustment request - edit unapproved hours on the timesheet.")
new = frappe.utils.flt(args.get("new_hours"))
reason = (args.get("reason") or "").strip()
if new < 0 or new > 24:
    frappe.throw("Enter the corrected hours (0 to 24).")
if abs(new - frappe.utils.flt(line.hours)) < 0.001:
    frappe.throw("The corrected hours are the same as the approved hours.")
if not reason:
    frappe.throw("Give the reason for the adjustment.")
if frappe.db.exists("${TIME_ADJUSTMENT}", {"detail": line.name, "status": "Pending"}):
    frappe.throw("An adjustment for these hours is already waiting for approval.")
req = frappe.get_doc({"doctype": "${TIME_ADJUSTMENT}", "timesheet": sheet.name, "detail": line.name, "employee": sheet.employee, "employee_name": sheet.employee_name, "project": line.project, "task": line.task, "work_date": str(line.from_time)[:10], "original_hours": line.hours, "new_hours": new, "reason": reason, "status": "Pending"})
req.insert(ignore_permissions=True)
frappe.response["message"] = req.name
`;

// The project's manager (or HR) decides. Approving rechecks the day's total and the cap, then changes the line,
// the timesheet's total and records the change on the timesheet.
const ADJUSTMENT_DECISION = `${HELPERS}${SEE_ALL}
old = doc.get_doc_before_save()
prev = old.status if old else "Pending"
if doc.status != prev:
    if prev != "Pending":
        frappe.throw("This request has already been " + prev.lower() + ".")
    if not sees_all:
        row = frappe.db.get_value("Project", doc.project, ["custom_project_manager", "owner", "custom_other_managers"], as_dict=True) if doc.project else None
        if not row or ((row.custom_project_manager or row.owner) != user and user not in (row.custom_other_managers or "").split(",")):
            frappe.throw("Only the manager of this project, HR or the Administrator can decide adjustment requests.")
    if doc.status == "Rejected" and not (doc.decision_note or "").strip():
        frappe.throw("Give the reason for rejecting the adjustment.")
    if doc.status == "Approved":
        line = frappe.db.get_value("Timesheet Detail", doc.detail, ["name", "parent", "hours", "from_time", "task", "is_billable"], as_dict=True)
        if not line:
            frappe.throw("The timesheet line no longer exists.")
        limit = frappe.utils.flt(frappe.db.get_single_value("ETHX Project Settings", "daily_hour_limit")) or 8
        day = str(line.from_time)[:10]
        other_total, other_billable = day_totals(doc.employee, day, "")
        change = frappe.utils.flt(doc.new_hours) - frappe.utils.flt(line.hours)
        total = other_total + change
        billable = other_billable + (change if line.is_billable else 0)
        if total > 24 + 0.001:
            frappe.throw("With this change " + frappe.utils.formatdate(day) + " would have " + str(round(total, 2)) + " h, over the 24 h a day limit.")
        if billable > limit + 0.001:
            frappe.throw("With this change " + frappe.utils.formatdate(day) + " would have " + str(round(billable, 2)) + " h on billable projects, over the " + str(limit) + " h a day billable limit.")
        if line.task:
            user_id = frappe.db.get_value("Employee", doc.employee, "user_id") or ""
            ta = frappe.db.get_value("${TASK_ASSIGNMENT}", {"task": line.task, "assignee": ["in", [doc.employee, user_id]]}, ["max_hours"], as_dict=True)
            if ta:
                used = used_on_task(line.task, doc.employee, "") - frappe.utils.flt(line.hours) + frappe.utils.flt(doc.new_hours)
                if used > frappe.utils.flt(ta.max_hours) + 0.001:
                    frappe.throw("With this change the hours on the task would reach " + str(round(used, 2)) + " h, over the cap of " + str(frappe.utils.flt(ta.max_hours)) + " h. Approve a cap extension first.")
        frappe.db.set_value("Timesheet Detail", line.name, {"hours": frappe.utils.flt(doc.new_hours), "to_time": frappe.utils.add_to_date(line.from_time, hours=frappe.utils.flt(doc.new_hours))})
        sheet_total = 0
        for r in frappe.get_all("Timesheet Detail", filters={"parent": line.parent, "parenttype": "Timesheet"}, fields=["hours"]):
            sheet_total = sheet_total + frappe.utils.flt(r.hours)
        frappe.db.set_value("Timesheet", line.parent, "total_hours", sheet_total)
        frappe.get_doc({"doctype": "Comment", "comment_type": "Info", "reference_doctype": "Timesheet", "reference_name": line.parent, "content": "Adjustment " + doc.name + ": " + frappe.utils.formatdate(day) + " changed from " + str(frappe.utils.flt(doc.original_hours)) + " h to " + str(frappe.utils.flt(doc.new_hours)) + " h. Reason: " + (doc.reason or "") + ". Approved by " + frappe.session.user + "."}).insert(ignore_permissions=True)
    doc.decided_by = frappe.session.user
    doc.decided_on = frappe.utils.now()
`;

// My tasks, with how many hours are used on each (pending + approved) and how many are approved, and my requests.
const MY_TIME_API = `${HELPERS}
user = frappe.session.user
emp = frappe.db.get_value("Employee", {"user_id": user}, "name")
keys = [user]
if emp:
    keys.append(emp)
rows = frappe.get_all("${TASK_ASSIGNMENT}", filters={"assignee": ["in", keys]}, fields=["name", "task"])
usage = {}
sheets = frappe.get_all("Timesheet", filters={"employee": emp, "docstatus": 1}, pluck="name") if emp else []
for r in rows:
    used = 0
    approved = 0
    if sheets:
        for d in frappe.get_all("Timesheet Detail", filters={"parent": ["in", sheets], "parenttype": "Timesheet", "task": r.task}, fields=["hours", "custom_line_status"]):
            used = used + frappe.utils.flt(d.hours)
            if d.custom_line_status == "Approved":
                approved = approved + frappe.utils.flt(d.hours)
    usage[r.name] = {"used": used, "approved": approved}
caps = frappe.get_all("${CAP_REQUEST}", filters={"assignee": ["in", keys]}, fields=["name", "task_assignment", "extra_hours", "reason", "status", "decision_note", "creation"], order_by="creation desc", limit_page_length=200)
adjustments = frappe.get_all("${TIME_ADJUSTMENT}", filters={"employee": emp}, fields=["name", "timesheet", "detail", "work_date", "original_hours", "new_hours", "reason", "status", "decision_note", "creation"], order_by="creation desc", limit_page_length=200) if emp else []
frappe.response["message"] = {"usage": usage, "caps": caps, "adjustments": adjustments}
`;

export const PROJECT_TIME_SCRIPTS = [
  { name: "ETHX - Time entry rules", script_type: "DocType Event", reference_doctype: "Timesheet", doctype_event: "Before Submit", script: TIME_ENTRY_RULES, what: "Submitted hours keep to the daily limit and future-date rule, skip non-billable and inactive projects, need an allocation (and one of the person's tasks when they have some), and stay within each task cap" },
  { name: "ETHX - Request cap extension", script_type: "API", api_method: "ethx_request_cap", script: REQUEST_CAP_API, what: "Employees ask for more hours on one of their tasks, with a reason" },
  { name: "ETHX - Cap request decision", script_type: "DocType Event", reference_doctype: CAP_REQUEST, doctype_event: "Before Save", script: CAP_DECISION, what: "The project manager approves a cap extension (cap and, if needed, the task's planned hours grow within the budget) or rejects it with a reason" },
  { name: "ETHX - Request time adjustment", script_type: "API", api_method: "ethx_request_adjustment", script: REQUEST_ADJUSTMENT_API, what: "Employees ask to change approved hours, with a reason" },
  { name: "ETHX - Time adjustment decision", script_type: "DocType Event", reference_doctype: TIME_ADJUSTMENT, doctype_event: "Before Save", script: ADJUSTMENT_DECISION, what: "Approved adjustments are rechecked against the daily limit and cap, applied to the timesheet line and recorded on the timesheet" },
  { name: "ETHX - My time on tasks", script_type: "API", api_method: "ethx_my_time", script: MY_TIME_API, what: "Employees see the hours used and approved on each task, and their cap and adjustment requests" },
];
