// Notifications and reminders (installed from Admin › ERPNext Setup). Every approval tells the approver when something
// is waiting and tells the person when it's decided; daily reminders nudge approvers about anything still waiting,
// remind people to fill in their timesheet on the Admin's reminder day, and announce today's and tomorrow's events.
// They appear in the app's notification bell (Notification Log) - and by email where the person's notification
// settings send alerts by email.
import { TASK_ASSIGNMENT } from "./projectWorkSetup";
import { CAP_REQUEST, TIME_ADJUSTMENT } from "./projectTimeSetup";

// Shared Python. tell() skips empty users, the system accounts and the person who did it. Functions get every value
// passed in (in the sandbox a function only sees globals).
const TELL = `
def tell(user, subject, dt, dn):
    if not user or "@" not in user or user == frappe.session.user:
        return
    frappe.get_doc({"doctype": "Notification Log", "for_user": user, "from_user": frappe.session.user, "type": "Alert", "subject": subject, "document_type": dt, "document_name": dn}).insert(ignore_permissions=True)

def user_of(employee):
    return frappe.db.get_value("Employee", employee, "user_id") if employee else None

def pm_of(project):
    row = frappe.db.get_value("Project", project, ["custom_project_manager", "owner"], as_dict=True) if project else None
    return (row.custom_project_manager or row.owner) if row else None

def holders(role):
    out = []
    for u in frappe.get_all("Has Role", filters={"role": role, "parenttype": "User"}, pluck="parent"):
        if u != "Administrator" and u not in out and frappe.db.get_value("User", u, "enabled"):
            out.append(u)
    return out

def when(a, b):
    s = frappe.utils.formatdate(a, "dd MMM")
    return s if not b or str(b) == str(a) else s + " - " + frappe.utils.formatdate(b, "dd MMM")
`;

// Decided: tell the person.
const LEAVE_DECIDED = `${TELL}
if doc.status in ("Approved", "Rejected"):
    tell(user_of(doc.employee), "Your " + (doc.leave_type or "leave") + " (" + when(doc.from_date, doc.to_date) + ") was " + doc.status.lower() + ".", "Leave Application", doc.name)
`;

const EXPENSE_NEW = `${TELL}
tell(doc.expense_approver, "Expense claim to approve: " + (doc.employee_name or doc.employee) + ", " + frappe.utils.fmt_money(doc.total_claimed_amount, currency=doc.currency), "Expense Claim", doc.name)
`;
const EXPENSE_DECIDED = `${TELL}
if doc.approval_status in ("Approved", "Rejected"):
    tell(user_of(doc.employee), "Your expense claim " + doc.name + " (" + frappe.utils.fmt_money(doc.total_claimed_amount, currency=doc.currency) + ") was " + doc.approval_status.lower() + ".", "Expense Claim", doc.name)
`;

const ATTENDANCE_NEW = `${TELL}
tell(doc.get("custom_approver"), "Attendance request to approve: " + (doc.employee_name or doc.employee) + ", " + when(doc.from_date, doc.to_date) + " (" + (doc.reason or "request") + ")", "Attendance Request", doc.name)
`;

// A submitted timesheet goes to the manager of each project on it (hours without a project: the line manager).
const TIMESHEET_SUBMITTED = `${TELL}
told = []
for row in doc.time_logs:
    who = pm_of(row.project) if row.project else user_of(frappe.db.get_value("Employee", doc.employee, "reports_to"))
    if who and who not in told:
        told.append(who)
        tell(who, "Timesheet to approve: " + (doc.employee_name or doc.employee) + ", week " + when(doc.start_date, doc.end_date), "Timesheet", doc.name)
`;

// Projects: waiting for approval -> approvers; approved or returned -> the project's manager.
const PROJECT_APPROVAL = `${TELL}
old = doc.get_doc_before_save()
prev = (old.custom_approval or "") if old else ""
new = doc.custom_approval or ""
if old and new != prev:
    label = doc.project_name or doc.name
    if new == "Pending Approval":
        for u in holders("HR Manager"):
            tell(u, "Project waiting for approval: " + label, "Project", doc.name)
    elif new == "Active":
        tell(doc.custom_project_manager or doc.owner, "Your project " + label + " was approved and is active.", "Project", doc.name)
    elif new == "Draft" and prev == "Pending Approval":
        tell(doc.custom_project_manager or doc.owner, "Your project " + label + " was returned to draft: " + (doc.custom_approval_note or ""), "Project", doc.name)
`;

const CAP_NEW = `${TELL}
tell(pm_of(doc.project), "Cap extension request: " + (doc.employee_name or doc.assignee) + " asks for " + str(doc.extra_hours) + " h more", "${CAP_REQUEST}", doc.name)
`;
const CAP_DECIDED = `${TELL}
old = doc.get_doc_before_save()
if old and old.status != doc.status and doc.status in ("Approved", "Rejected"):
    tell(doc.assignee, "Your request for " + str(doc.extra_hours) + " h more was " + doc.status.lower() + (": " + doc.decision_note if doc.decision_note else "."), "${CAP_REQUEST}", doc.name)
`;

const ADJ_NEW = `${TELL}
tell(pm_of(doc.project), "Adjustment request: " + (doc.employee_name or doc.employee) + ", " + frappe.utils.formatdate(doc.work_date, "dd MMM") + " " + str(doc.original_hours) + " h -> " + str(doc.new_hours) + " h", "${TIME_ADJUSTMENT}", doc.name)
`;
const ADJ_DECIDED = `${TELL}
old = doc.get_doc_before_save()
if old and old.status != doc.status and doc.status in ("Approved", "Rejected"):
    tell(user_of(doc.employee), "Your adjustment for " + frappe.utils.formatdate(doc.work_date, "dd MMM") + " was " + doc.status.lower() + (": " + doc.decision_note if doc.decision_note else "."), "${TIME_ADJUSTMENT}", doc.name)
`;

// Offers: waiting for approval -> HR Managers; approved / rejected -> whoever drafted it.
const OFFER_APPROVAL = `${TELL}
old = doc.get_doc_before_save()
prev = (old.get("custom_approval_status") or "") if old else ""
new = doc.get("custom_approval_status") or ""
if new != prev:
    who = doc.applicant_name or doc.job_applicant
    if new == "Pending Approval":
        for u in holders("HR Manager"):
            tell(u, "Offer waiting for approval: " + who + (" - " + doc.designation if doc.designation else ""), "Job Offer", doc.name)
    elif new in ("Approved", "Rejected"):
        tell(doc.owner, "The offer for " + who + " was " + new.lower() + ".", "Job Offer", doc.name)
`;

// Employee requests: new -> HR; resolved / closed -> whoever raised it.
const ISSUE_NEW = `${TELL}
told = []
for u in holders("HR Manager") + holders("HR User"):
    if u not in told:
        told.append(u)
        tell(u, "New employee request: " + (doc.subject or doc.name), "Issue", doc.name)
`;
const ISSUE_DONE = `${TELL}
old = doc.get_doc_before_save()
if old and old.status != doc.status and doc.status in ("Resolved", "Closed"):
    tell(doc.raised_by or doc.owner, "Your request \\"" + (doc.subject or doc.name) + "\\" was " + doc.status.lower() + ".", "Issue", doc.name)
`;

const PROMOTION_DONE = `${TELL}
tell(user_of(doc.employee), "Congratulations - your promotion effective " + frappe.utils.formatdate(doc.promotion_date) + " has been recorded.", "Employee Promotion", doc.name)
`;

const TASK_ASSIGNED = `${TELL}
subject = frappe.db.get_value("Task", doc.task, "subject") or doc.task
tell(doc.assignee, "You've been given the task " + subject + " (up to " + str(doc.max_hours) + " h).", "${TASK_ASSIGNMENT}", doc.name)
`;

// Every morning: one reminder per approver listing what is still waiting for them.
const APPROVAL_REMINDERS = `${TELL}
today = frappe.utils.nowdate()
waiting = {}

def add(waiting, user, label):
    if not user or "@" not in user:
        return
    row = waiting.get(user) or {}
    row[label] = row.get(label, 0) + 1
    waiting[user] = row

for r in frappe.get_all("Leave Application", filters={"status": "Open", "docstatus": 0}, fields=["leave_approver"]):
    add(waiting, r.leave_approver, "leave")
for r in frappe.get_all("Expense Claim", filters={"approval_status": "Draft", "docstatus": 0}, fields=["expense_approver"]):
    add(waiting, r.expense_approver, "expense claim")
for r in frappe.get_all("Attendance Request", filters={"docstatus": 0}, fields=["custom_approver", "custom_decision"]):
    if r.custom_decision != "Rejected":
        add(waiting, r.custom_approver, "attendance request")
seen = []
for r in frappe.get_all("Timesheet Detail", filters={"parenttype": "Timesheet", "custom_line_status": "Pending", "project": ["is", "set"]}, fields=["parent", "project"]):
    key = r.parent + "|" + r.project
    if key not in seen:
        seen.append(key)
        add(waiting, pm_of(r.project), "timesheet")
for r in frappe.get_all("${CAP_REQUEST}", filters={"status": "Pending"}, fields=["project"]):
    add(waiting, pm_of(r.project), "cap extension request")
for r in frappe.get_all("${TIME_ADJUSTMENT}", filters={"status": "Pending"}, fields=["project"]):
    add(waiting, pm_of(r.project), "adjustment request")
hr = holders("HR Manager")
for r in frappe.get_all("Project", filters={"custom_approval": "Pending Approval"}, pluck="name"):
    for u in hr:
        add(waiting, u, "project")
for r in frappe.get_all("Job Offer", filters={"custom_approval_status": "Pending Approval", "docstatus": 0}, pluck="name"):
    for u in hr:
        add(waiting, u, "offer")
for user in waiting:
    parts = []
    total = 0
    for label in waiting[user]:
        n = waiting[user][label]
        total = total + n
        parts.append(str(n) + " " + label + ("s" if n > 1 else ""))
    subject = "Reminder: " + str(total) + " approval" + ("s" if total > 1 else "") + " waiting for you - " + ", ".join(parts) + "."
    if not frappe.db.exists("Notification Log", {"for_user": user, "subject": ["like", "Reminder: % waiting for you%"], "creation": [">=", today + " 00:00:00"]}):
        frappe.get_doc({"doctype": "Notification Log", "for_user": user, "type": "Alert", "subject": subject}).insert(ignore_permissions=True)
`;

// On the Admin's reminder day: people allocated to a project this week who haven't submitted this week's timesheet.
const TIMESHEET_REMINDERS = `
today = frappe.utils.getdate(frappe.utils.nowdate())
day = frappe.db.get_single_value("ETHX Project Settings", "reminder_day") or "Friday"
names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
if names[today.weekday()] == day:
    start = frappe.utils.add_days(today, -((today.weekday() + 1) % 7))
    end = frappe.utils.add_days(start, 6)
    keys = []
    for t in frappe.get_all("Task", filters={"description": ["like", "%[ETHX Assignment]%"], "status": ["not in", ["Completed", "Cancelled"]], "exp_start_date": ["<=", end], "exp_end_date": [">=", start]}, pluck="description"):
        i = (t or "").find("Assignee:")
        if i >= 0:
            k = t[i + 9:].split("\\n")[0].split("<")[0].strip()
            if k and k not in keys:
                keys.append(k)
    for k in keys:
        emp = frappe.db.get_value("Employee", {"user_id": k, "status": "Active"}, ["name", "user_id"], as_dict=True) if "@" in k else frappe.db.get_value("Employee", {"name": k, "status": "Active"}, ["name", "user_id"], as_dict=True)
        if not emp or not emp.user_id:
            continue
        if frappe.db.exists("Timesheet", {"employee": emp.name, "docstatus": 1, "start_date": ["<=", end], "end_date": [">=", start]}):
            continue
        subject = "Reminder: fill in and submit your timesheet for the week of " + frappe.utils.formatdate(start, "dd MMM") + "."
        if not frappe.db.exists("Notification Log", {"for_user": emp.user_id, "subject": subject}):
            frappe.get_doc({"doctype": "Notification Log", "for_user": emp.user_id, "type": "Alert", "subject": subject}).insert(ignore_permissions=True)
`;

// Public events today and tomorrow, for everyone with a login.
const EVENT_NOTICES = `
today = frappe.utils.nowdate()
tomorrow = frappe.utils.add_days(today, 1)
events = frappe.get_all("Event", filters={"event_type": "Public", "starts_on": ["between", [today + " 00:00:00", str(tomorrow) + " 23:59:59"]]}, fields=["name", "subject", "starts_on", "all_day"])
if events:
    users = frappe.get_all("Employee", filters={"status": "Active", "user_id": ["is", "set"]}, pluck="user_id")
    for e in events:
        is_today = str(e.starts_on)[:10] == today
        at = "" if e.all_day else " at " + str(e.starts_on)[11:16]
        subject = ("Today" if is_today else "Tomorrow") + ": " + (e.subject or "Event") + at
        for u in users:
            if not frappe.db.exists("Notification Log", {"for_user": u, "subject": subject, "document_name": e.name}):
                frappe.get_doc({"doctype": "Notification Log", "for_user": u, "type": "Alert", "subject": subject, "document_type": "Event", "document_name": e.name}).insert(ignore_permissions=True)
`;

const ev = (name, doctype, event, script, what) => ({ name, script_type: "DocType Event", reference_doctype: doctype, doctype_event: event, script, what });
export const NOTIFY_SCRIPTS = [
  ev("ETHX - Notify leave decision", "Leave Application", "Before Submit", LEAVE_DECIDED, "The employee is told when their leave is approved or rejected"),
  ev("ETHX - Notify expense claim", "Expense Claim", "After Insert", EXPENSE_NEW, "The approver is told about a new expense claim"),
  ev("ETHX - Notify expense decision", "Expense Claim", "Before Submit", EXPENSE_DECIDED, "The employee is told when their expense claim is approved or rejected"),
  ev("ETHX - Notify attendance request", "Attendance Request", "After Insert", ATTENDANCE_NEW, "The approver is told about a new attendance request"),
  ev("ETHX - Notify timesheet submitted", "Timesheet", "After Submit", TIMESHEET_SUBMITTED, "Each project manager on a submitted timesheet is told it's waiting for them"),
  ev("ETHX - Notify project approval", "Project", "Before Save", PROJECT_APPROVAL, "HR Managers hear about projects waiting for approval; the project manager hears when it's approved or returned"),
  ev("ETHX - Notify cap request", CAP_REQUEST, "After Insert", CAP_NEW, "The project manager is told about a cap extension request"),
  ev("ETHX - Notify cap decision", CAP_REQUEST, "Before Save", CAP_DECIDED, "The employee is told the decision on their cap extension request"),
  ev("ETHX - Notify adjustment request", TIME_ADJUSTMENT, "After Insert", ADJ_NEW, "The project manager is told about an adjustment request"),
  ev("ETHX - Notify adjustment decision", TIME_ADJUSTMENT, "Before Save", ADJ_DECIDED, "The employee is told the decision on their adjustment request"),
  ev("ETHX - Notify offer approval", "Job Offer", "Before Save", OFFER_APPROVAL, "HR Managers hear about offers waiting for approval; whoever drafted it hears the decision"),
  ev("ETHX - Notify employee request", "Issue", "After Insert", ISSUE_NEW, "HR is told about a new employee request"),
  ev("ETHX - Notify request resolved", "Issue", "Before Save", ISSUE_DONE, "Whoever raised a request is told when it's resolved or closed"),
  ev("ETHX - Notify promotion", "Employee Promotion", "After Submit", PROMOTION_DONE, "The employee is told when their promotion is recorded"),
  ev("ETHX - Notify task assigned", TASK_ASSIGNMENT, "After Insert", TASK_ASSIGNED, "The employee is told when they're given a project task"),
  { name: "ETHX - Approval reminders", script_type: "Scheduler Event", event_frequency: "Daily", script: APPROVAL_REMINDERS, what: "Every morning each approver gets one reminder listing what is still waiting for them" },
  { name: "ETHX - Timesheet reminders", script_type: "Scheduler Event", event_frequency: "Daily", script: TIMESHEET_REMINDERS, what: "On the reminder day (Admin › Settings), people on a project who haven't submitted this week's timesheet are reminded" },
  { name: "ETHX - Event notices", script_type: "Scheduler Event", event_frequency: "Daily", script: EVENT_NOTICES, what: "Everyone is told about public events today and tomorrow" },
];
