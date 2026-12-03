// Notifications and reminders (installed from Admin › ERPNext Setup). Every approval tells the approver when something
// is waiting and tells the person when it's decided; whoever sends a request or makes a decision gets a "sent"
// confirmation of it too (from_user = for_user, shown under Sent in the bell); daily reminders nudge approvers about anything still waiting,
// remind people to fill in their timesheet on the Admin's reminder day, and announce today's and tomorrow's events.
// They appear in the app's notification bell (Notification Log). Offer approvals and leave decisions are also emailed
// (mail(), through the internal mail account set in Admin › Communication).
import { TASK_ASSIGNMENT } from "./projectWorkSetup";
import { CAP_REQUEST, TIME_ADJUSTMENT } from "./projectTimeSetup";

// Shared Python. tell() skips empty users, Guest and the person who did it; tell_team() tells HR Managers, HR Users
// and the Administrator. In Frappe's sandbox a function only sees globals (frappe), not the script's other functions
// or variables, so each function here is self-contained and gets every value passed in.
const TELL = `
def tell(user, subject, dt, dn):
    if not user or user == "Guest" or user == frappe.session.user or ("@" not in user and user != "Administrator"):
        return
    frappe.get_doc({"doctype": "Notification Log", "for_user": user, "from_user": frappe.session.user, "type": "Alert", "subject": subject, "document_type": dt, "document_name": dn}).insert(ignore_permissions=True)

def mail(to, subject, html, dt, dn):
    # Email one person (skips the person who did it), through the internal mail account when one is set.
    if not to or "@" not in to or to == frappe.session.user:
        return
    sender = frappe.db.get_single_value("ETHX Communication Settings", "internal_sender") if frappe.db.exists("DocType", "ETHX Communication Settings") else None
    body = "<div style='font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111'>" + html + "<p style='color:#777;font-size:12px;margin-top:18px'>Sent by HRMS 360.</p></div>"
    if sender:
        frappe.sendmail(recipients=[to], sender=sender, subject=subject, message=body, reference_doctype=dt, reference_name=dn)
    else:
        frappe.sendmail(recipients=[to], subject=subject, message=body, reference_doctype=dt, reference_name=dn)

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

def tell_team(skip, subject, dt, dn):
    # Self-contained (a sandbox function can't call team() or tell()).
    me = frappe.session.user
    told = []
    for role in ("Administrator", "HR Manager", "HR User"):
        users = ["Administrator"] if role == "Administrator" else frappe.get_all("Has Role", filters={"role": role, "parenttype": "User"}, pluck="parent")
        for u in users:
            if u in told or u in skip or u == me or u == "Guest":
                continue
            if u != "Administrator" and ("@" not in u or not frappe.db.get_value("User", u, "enabled")):
                continue
            told.append(u)
            frappe.get_doc({"doctype": "Notification Log", "for_user": u, "from_user": me, "type": "Alert", "subject": subject, "document_type": dt, "document_name": dn}).insert(ignore_permissions=True)

def sent(subject, dt, dn):
    # A confirmation for whoever did it (shows under Sent in the bell).
    u = frappe.session.user
    if not u or u == "Guest":
        return
    frappe.get_doc({"doctype": "Notification Log", "for_user": u, "from_user": u, "type": "Alert", "subject": subject, "document_type": dt, "document_name": dn}).insert(ignore_permissions=True)

def name_of(user):
    if not user:
        return "the approver"
    return frappe.db.get_value("User", user, "full_name") or user

def when(a, b):
    s = frappe.utils.formatdate(a, "dd MMM")
    return s if not b or str(b) == str(a) else s + " - " + frappe.utils.formatdate(b, "dd MMM")
`;

// Decided: tell the person.
const LEAVE_DECIDED = `${TELL}
if doc.status in ("Approved", "Rejected"):
    tell(user_of(doc.employee), "Your " + (doc.leave_type or "leave") + " (" + when(doc.from_date, doc.to_date) + ") was " + doc.status.lower() + ".", "Leave Application", doc.name)
    span = frappe.utils.formatdate(doc.from_date, "dd MMM yyyy") + ("" if str(doc.to_date) == str(doc.from_date) else " to " + frappe.utils.formatdate(doc.to_date, "dd MMM yyyy"))
    by = name_of(frappe.session.user)
    html = "<p>Dear " + (doc.employee_name or "colleague") + ",</p><p>Your <b>" + (doc.leave_type or "leave") + "</b> request for <b>" + span + "</b>" + ((" (" + str(doc.total_leave_days) + " day(s))") if doc.get("total_leave_days") else "") + " has been <b>" + doc.status.lower() + "</b> by " + by + ".</p>"
    html = html + "<p>You can see it under <b>My Leave</b> in the HRMS portal.</p>"
    mail(user_of(doc.employee), "Leave " + doc.status.lower() + ": " + (doc.leave_type or "Leave") + ", " + span, html, "Leave Application", doc.name)
    if user_of(doc.employee) != frappe.session.user:
        sent("You " + doc.status.lower() + " " + (doc.employee_name or doc.employee) + "'s " + (doc.leave_type or "leave") + " (" + when(doc.from_date, doc.to_date) + ").", "Leave Application", doc.name)
`;

const EXPENSE_NEW = `${TELL}
what = (doc.employee_name or doc.employee) + ", " + frappe.utils.fmt_money(doc.total_claimed_amount, currency=doc.currency)
tell(doc.expense_approver, "Expense claim to approve: " + what, "Expense Claim", doc.name)
tell_team([doc.expense_approver], "New expense claim: " + what, "Expense Claim", doc.name)
sent("Expense claim sent to " + name_of(doc.expense_approver) + " for approval: " + frappe.utils.fmt_money(doc.total_claimed_amount, currency=doc.currency), "Expense Claim", doc.name)
`;

// New leave: the approver is told by the leave request email rule; the HR team hears here.
const LEAVE_NEW = `${TELL}
tell_team([doc.get("leave_approver")], "New leave request: " + (doc.employee_name or doc.employee) + ", " + (doc.leave_type or "Leave") + ", " + when(doc.from_date, doc.to_date), "Leave Application", doc.name)
sent("Leave request sent to " + name_of(doc.get("leave_approver")) + " for approval: " + (doc.leave_type or "Leave") + ", " + when(doc.from_date, doc.to_date), "Leave Application", doc.name)
`;

// Advances and travel are decided by HR.
const ADVANCE_NEW = `${TELL}
tell_team([], "New advance request: " + (doc.employee_name or doc.employee) + ", " + frappe.utils.fmt_money(doc.advance_amount, currency=doc.get("currency")) + (" - " + doc.purpose if doc.get("purpose") else ""), "Employee Advance", doc.name)
sent("Advance request sent to HR: " + frappe.utils.fmt_money(doc.advance_amount, currency=doc.get("currency")), "Employee Advance", doc.name)
`;
const TRAVEL_NEW = `${TELL}
tell_team([], "New travel request: " + (doc.get("employee_name") or doc.employee) + (" - " + doc.get("purpose_of_travel") if doc.get("purpose_of_travel") else ""), "Travel Request", doc.name)
sent("Travel request sent to HR" + (": " + doc.get("purpose_of_travel") if doc.get("purpose_of_travel") else "."), "Travel Request", doc.name)
`;
const GRIEVANCE_NEW = `${TELL}
tell_team([], "New grievance raised: " + (doc.get("subject") or doc.name), "Employee Grievance", doc.name)
sent("Your grievance was sent to HR: " + (doc.get("subject") or doc.name), "Employee Grievance", doc.name)
`;

// Feedback: the employee hears about feedback on them; HR hears about interview and training feedback.
const PERFORMANCE_FEEDBACK = `${TELL}
tell(user_of(doc.employee), "New feedback from " + (doc.get("reviewer_name") or "your manager") + ".", "Employee Performance Feedback", doc.name)
sent("Your feedback to " + (doc.get("employee_name") or doc.employee) + " was shared.", "Employee Performance Feedback", doc.name)
`;
const INTERVIEW_FEEDBACK = `${TELL}
who = frappe.db.get_value("Job Applicant", doc.job_applicant, "applicant_name") if doc.get("job_applicant") else ""
sent("Your interview feedback" + (" for " + who if who else "") + " was recorded.", "Interview Feedback", doc.name)
tell_team([], "Interview feedback" + (" for " + who if who else "") + (": " + doc.result if doc.get("result") else "") + " (from " + (frappe.db.get_value("User", doc.interviewer, "full_name") or doc.interviewer or "the panel") + ")", "Interview Feedback", doc.name)
`;
const TRAINING_FEEDBACK = `${TELL}
tell_team([], "Training feedback from " + (doc.get("employee_name") or doc.employee) + (" on " + doc.training_event if doc.get("training_event") else ""), "Training Feedback", doc.name)
sent("Your training feedback was sent to HR.", "Training Feedback", doc.name)
`;
const EXPENSE_DECIDED = `${TELL}
if doc.approval_status in ("Approved", "Rejected"):
    tell(user_of(doc.employee), "Your expense claim " + doc.name + " (" + frappe.utils.fmt_money(doc.total_claimed_amount, currency=doc.currency) + ") was " + doc.approval_status.lower() + ".", "Expense Claim", doc.name)
    if user_of(doc.employee) != frappe.session.user:
        sent("You " + doc.approval_status.lower() + " " + (doc.employee_name or doc.employee) + "'s expense claim (" + frappe.utils.fmt_money(doc.total_claimed_amount, currency=doc.currency) + ").", "Expense Claim", doc.name)
`;

const ATTENDANCE_NEW = `${TELL}
what = (doc.employee_name or doc.employee) + ", " + when(doc.from_date, doc.to_date) + " (" + (doc.reason or "request") + ")"
tell(doc.get("custom_approver"), "Attendance request to approve: " + what, "Attendance Request", doc.name)
tell_team([doc.get("custom_approver")], "New attendance request: " + what, "Attendance Request", doc.name)
sent("Attendance request sent to " + name_of(doc.get("custom_approver")) + " for approval: " + when(doc.from_date, doc.to_date), "Attendance Request", doc.name)
`;

// A submitted timesheet goes to the manager of each project on it (hours without a project: the line manager).
const TIMESHEET_SUBMITTED = `${TELL}
told = []
for row in doc.time_logs:
    who = pm_of(row.project) if row.project else user_of(frappe.db.get_value("Employee", doc.employee, "reports_to"))
    if who and who not in told:
        told.append(who)
        tell(who, "Timesheet to approve: " + (doc.employee_name or doc.employee) + ", week " + when(doc.start_date, doc.end_date), "Timesheet", doc.name)
owner_user = user_of(doc.employee)
if owner_user:
    names = []
    for u in told:
        names.append(frappe.db.get_value("User", u, "full_name") or u)
    frappe.get_doc({"doctype": "Notification Log", "for_user": owner_user, "from_user": owner_user, "type": "Alert", "subject": "Your timesheet for week " + when(doc.start_date, doc.end_date) + " was submitted" + (" to " + ", ".join(names) if names else "") + ".", "document_type": "Timesheet", "document_name": doc.name}).insert(ignore_permissions=True)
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
        sent("Project " + label + " sent for approval.", "Project", doc.name)
    elif new == "Active":
        tell(doc.custom_project_manager or doc.owner, "Your project " + label + " was approved and is active.", "Project", doc.name)
        sent("You approved and activated the project " + label + ".", "Project", doc.name)
    elif new == "Draft" and prev == "Pending Approval":
        tell(doc.custom_project_manager or doc.owner, "Your project " + label + " was returned to draft: " + (doc.custom_approval_note or ""), "Project", doc.name)
        sent("You returned the project " + label + " to draft.", "Project", doc.name)
`;

const CAP_NEW = `${TELL}
tell(pm_of(doc.project), "Cap extension request: " + (doc.employee_name or doc.assignee) + " asks for " + str(doc.extra_hours) + " h more", "${CAP_REQUEST}", doc.name)
sent("Request for " + str(doc.extra_hours) + " h more sent to " + name_of(pm_of(doc.project)) + ".", "${CAP_REQUEST}", doc.name)
`;
const CAP_DECIDED = `${TELL}
old = doc.get_doc_before_save()
if old and old.status != doc.status and doc.status in ("Approved", "Rejected"):
    tell(doc.assignee, "Your request for " + str(doc.extra_hours) + " h more was " + doc.status.lower() + (": " + doc.decision_note if doc.decision_note else "."), "${CAP_REQUEST}", doc.name)
    sent("You " + doc.status.lower() + " " + (doc.employee_name or doc.assignee) + "'s request for " + str(doc.extra_hours) + " h more.", "${CAP_REQUEST}", doc.name)
`;

const ADJ_NEW = `${TELL}
tell(pm_of(doc.project), "Adjustment request: " + (doc.employee_name or doc.employee) + ", " + frappe.utils.formatdate(doc.work_date, "dd MMM") + " " + str(doc.original_hours) + " h -> " + str(doc.new_hours) + " h", "${TIME_ADJUSTMENT}", doc.name)
sent("Adjustment request (" + frappe.utils.formatdate(doc.work_date, "dd MMM") + ": " + str(doc.original_hours) + " h -> " + str(doc.new_hours) + " h) sent to " + name_of(pm_of(doc.project)) + ".", "${TIME_ADJUSTMENT}", doc.name)
`;
const ADJ_DECIDED = `${TELL}
old = doc.get_doc_before_save()
if old and old.status != doc.status and doc.status in ("Approved", "Rejected"):
    tell(user_of(doc.employee), "Your adjustment for " + frappe.utils.formatdate(doc.work_date, "dd MMM") + " was " + doc.status.lower() + (": " + doc.decision_note if doc.decision_note else "."), "${TIME_ADJUSTMENT}", doc.name)
    sent("You " + doc.status.lower() + " " + (doc.employee_name or doc.employee) + "'s adjustment for " + frappe.utils.formatdate(doc.work_date, "dd MMM") + ".", "${TIME_ADJUSTMENT}", doc.name)
`;

// Offers: waiting for approval -> HR Managers; approved / rejected -> whoever drafted it.
const OFFER_APPROVAL = `${TELL}
old = doc.get_doc_before_save()
prev = (old.get("custom_approval_status") or "") if old else ""
new = doc.get("custom_approval_status") or ""
if new != prev:
    who = doc.applicant_name or doc.job_applicant
    role = doc.designation or ""
    ctc = frappe.utils.fmt_money(doc.get("custom_ctc"), currency="INR") if doc.get("custom_ctc") else "-"
    row_of = lambda label, value: "<tr><td style='padding:4px 14px 4px 0;color:#666'>" + label + "</td><td style='padding:4px 0'><b>" + str(value or "-").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") + "</b></td></tr>"
    details = "<table style='border-collapse:collapse;margin:8px 0 12px'>" + row_of("Candidate", who) + row_of("Role", role) + row_of("Company", doc.company) + row_of("CTC (per year)", ctc) + row_of("Joining date", frappe.utils.formatdate(doc.custom_joining_date, "dd MMM yyyy") if doc.get("custom_joining_date") else "") + row_of("Offer valid till", frappe.utils.formatdate(doc.custom_valid_till, "dd MMM yyyy") if doc.get("custom_valid_till") else "") + row_of("Prepared by", name_of(doc.owner)) + "</table>"
    if new == "Pending Approval":
        for u in holders("HR Manager"):
            allowed = frappe.get_all("User Permission", filters={"user": u, "allow": "Company"}, pluck="for_value")
            if doc.company and allowed and doc.company not in allowed:
                continue
            tell(u, "Offer waiting for approval: " + who + (" - " + role if role else ""), "Job Offer", doc.name)
            mail(u, "Offer letter waiting for your approval: " + who + (" - " + role if role else ""), "<p>Dear " + name_of(u) + ",</p><p>An offer letter is waiting for your approval.</p>" + details + "<p>Open <b>Recruitment › Offers › Needs Approval</b> in HRMS 360 to read the letter and approve or reject it.</p>", "Job Offer", doc.name)
        sent("Offer for " + who + " sent for approval.", "Job Offer", doc.name)
    elif new in ("Approved", "Rejected"):
        tell(doc.owner, "The offer for " + who + " was " + new.lower() + ".", "Job Offer", doc.name)
        note = doc.get("custom_approval_note") or ""
        nxt = "<p>You can now preview the letter and send it to the candidate from <b>Recruitment › Offers</b>.</p>" if new == "Approved" else "<p>Make the changes and send it for approval again from <b>Recruitment › Offers</b>.</p>"
        mail(doc.owner, "Offer letter " + new.lower() + ": " + who + (" - " + role if role else ""), "<p>Dear " + name_of(doc.owner) + ",</p><p>The offer letter for <b>" + who + "</b> was <b>" + new.lower() + "</b> by " + name_of(frappe.session.user) + ".</p>" + details + (("<p>Note: " + str(note or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") + "</p>") if note else "") + nxt, "Job Offer", doc.name)
        sent("You " + new.lower() + " the offer for " + who + ".", "Job Offer", doc.name)
`;

// Employee requests: new -> HR; resolved / closed -> whoever raised it.
const ISSUE_NEW = `${TELL}
tell_team([], "New employee request: " + (doc.subject or doc.name), "Issue", doc.name)
sent("Your request \\"" + (doc.subject or doc.name) + "\\" was sent to HR.", "Issue", doc.name)
`;
const ISSUE_DONE = `${TELL}
old = doc.get_doc_before_save()
if old and old.status != doc.status and doc.status in ("Resolved", "Closed"):
    tell(doc.raised_by or doc.owner, "Your request \\"" + (doc.subject or doc.name) + "\\" was " + doc.status.lower() + ".", "Issue", doc.name)
    if (doc.raised_by or doc.owner) != frappe.session.user:
        sent("You marked the request \\"" + (doc.subject or doc.name) + "\\" " + doc.status.lower() + ".", "Issue", doc.name)
`;

const PROMOTION_DONE = `${TELL}
tell(user_of(doc.employee), "Congratulations - your promotion effective " + frappe.utils.formatdate(doc.promotion_date) + " has been recorded.", "Employee Promotion", doc.name)
sent("Promotion of " + (doc.get("employee_name") or doc.employee) + " recorded (effective " + frappe.utils.formatdate(doc.promotion_date) + ").", "Employee Promotion", doc.name)
`;

const TASK_ASSIGNED = `${TELL}
subject = frappe.db.get_value("Task", doc.task, "subject") or doc.task
tell(doc.assignee, "You've been given the task " + subject + " (up to " + str(doc.max_hours) + " h).", "${TASK_ASSIGNMENT}", doc.name)
sent("You gave " + (doc.employee_name or doc.assignee) + " the task " + subject + " (up to " + str(doc.max_hours) + " h).", "${TASK_ASSIGNMENT}", doc.name)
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
  ev("ETHX - Notify leave decision", "Leave Application", "Before Submit", LEAVE_DECIDED, "The employee is notified and emailed when their leave is approved or rejected"),
  ev("ETHX - Notify leave request (HR)", "Leave Application", "After Insert", LEAVE_NEW, "HR and the Administrator hear about every new leave request"),
  ev("ETHX - Notify expense claim", "Expense Claim", "After Insert", EXPENSE_NEW, "The approver, HR and the Administrator are told about a new expense claim"),
  ev("ETHX - Notify advance request", "Employee Advance", "After Insert", ADVANCE_NEW, "HR and the Administrator hear about every new advance request"),
  ev("ETHX - Notify travel request", "Travel Request", "After Insert", TRAVEL_NEW, "HR and the Administrator hear about every new travel request"),
  ev("ETHX - Notify grievance", "Employee Grievance", "After Insert", GRIEVANCE_NEW, "HR and the Administrator hear about every new grievance"),
  ev("ETHX - Notify performance feedback", "Employee Performance Feedback", "After Submit", PERFORMANCE_FEEDBACK, "The employee hears when their manager shares feedback"),
  ev("ETHX - Notify interview feedback", "Interview Feedback", "After Insert", INTERVIEW_FEEDBACK, "HR and the Administrator hear about every interview feedback"),
  ev("ETHX - Notify training feedback", "Training Feedback", "After Insert", TRAINING_FEEDBACK, "HR and the Administrator hear about every training feedback"),
  ev("ETHX - Notify expense decision", "Expense Claim", "Before Submit", EXPENSE_DECIDED, "The employee is told when their expense claim is approved or rejected"),
  ev("ETHX - Notify attendance request", "Attendance Request", "After Insert", ATTENDANCE_NEW, "The approver, HR and the Administrator are told about a new attendance request"),
  ev("ETHX - Notify timesheet submitted", "Timesheet", "After Submit", TIMESHEET_SUBMITTED, "Each project manager on a submitted timesheet is told it's waiting for them"),
  ev("ETHX - Notify project approval", "Project", "Before Save", PROJECT_APPROVAL, "HR Managers hear about projects waiting for approval; the project manager hears when it's approved or returned"),
  ev("ETHX - Notify cap request", CAP_REQUEST, "After Insert", CAP_NEW, "The project manager is told about a cap extension request"),
  ev("ETHX - Notify cap decision", CAP_REQUEST, "Before Save", CAP_DECIDED, "The employee is told the decision on their cap extension request"),
  ev("ETHX - Notify adjustment request", TIME_ADJUSTMENT, "After Insert", ADJ_NEW, "The project manager is told about an adjustment request"),
  ev("ETHX - Notify adjustment decision", TIME_ADJUSTMENT, "Before Save", ADJ_DECIDED, "The employee is told the decision on their adjustment request"),
  ev("ETHX - Notify offer approval", "Job Offer", "Before Save", OFFER_APPROVAL, "HR Managers of the offer's company are notified and emailed about offers waiting for approval; whoever drafted it is notified and emailed the decision"),
  ev("ETHX - Notify employee request", "Issue", "After Insert", ISSUE_NEW, "HR and the Administrator are told about a new employee request"),
  ev("ETHX - Notify request resolved", "Issue", "Before Save", ISSUE_DONE, "Whoever raised a request is told when it's resolved or closed"),
  ev("ETHX - Notify promotion", "Employee Promotion", "After Submit", PROMOTION_DONE, "The employee is told when their promotion is recorded"),
  ev("ETHX - Notify task assigned", TASK_ASSIGNMENT, "After Insert", TASK_ASSIGNED, "The employee is told when they're given a project task"),
  { name: "ETHX - Approval reminders", script_type: "Scheduler Event", event_frequency: "Daily", script: APPROVAL_REMINDERS, what: "Every morning each approver gets one reminder listing what is still waiting for them" },
  { name: "ETHX - Timesheet reminders", script_type: "Scheduler Event", event_frequency: "Daily", script: TIMESHEET_REMINDERS, what: "On the reminder day (Admin › Settings), people on a project who haven't submitted this week's timesheet are reminded" },
  { name: "ETHX - Event notices", script_type: "Scheduler Event", event_frequency: "Daily", script: EVENT_NOTICES, what: "Everyone is told about public events today and tomorrow" },
];
