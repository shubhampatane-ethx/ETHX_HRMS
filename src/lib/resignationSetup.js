// Resignations (installed from Admin › ERPNext Setup): an employee resigns with a reason. The last working day defaults to
// the notice period in the employee's master data. The reporting manager may agree with the date or ask for a longer
// notice; HR or an admin then decides finally. Approving records the exit on the Employee record.
// Everything goes through ethx_resignation, so employees only ever see and change their own (managers see their team's
// pending resignations).
export const RESIGNATION = "ETHX Resignation";

const perm = (role) => ({ role, read: 1, report: 1, write: 1, create: 1, delete: 1 });

export const RESIGNATION_DOCTYPES = [
  {
    name: RESIGNATION,
    what: "Resignations raised by employees, with HR's decision",
    doc: {
      name: RESIGNATION,
      module: "Custom",
      custom: 1,
      autoname: "format:RES-{YYYY}-{####}",
      naming_rule: "Expression",
      title_field: "employee_name",
      track_changes: 1,
      fields: [
        { fieldname: "employee", label: "Employee", fieldtype: "Link", options: "Employee", reqd: 1, in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "employee_name", label: "Employee Name", fieldtype: "Data", read_only: 1, in_list_view: 1 },
        { fieldname: "status", label: "Status", fieldtype: "Select", options: "Pending\nApproved\nRejected\nWithdrawn", default: "Pending", in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "resignation_date", label: "Resignation Date", fieldtype: "Date", reqd: 1 },
        { fieldname: "last_working_day", label: "Last Working Day", fieldtype: "Date", reqd: 1, in_list_view: 1 },
        { fieldname: "reason", label: "Reason", fieldtype: "Small Text", reqd: 1 },
        { fieldname: "decided_by", label: "Decided By", fieldtype: "Link", options: "User", read_only: 1 },
        { fieldname: "decided_on", label: "Decided On", fieldtype: "Date", read_only: 1 },
        { fieldname: "decision_note", label: "Decision Note", fieldtype: "Small Text", read_only: 1 },
      ],
      permissions: [perm("System Manager"), perm("HR Manager"), perm("HR User")],
    },
  },
];

// Added to the resignation after it was first created (custom fields on the same doctype).
export const RESIGNATION_FIELDS = [
  { dt: RESIGNATION, fieldname: "reports_to", label: "Reporting Manager", fieldtype: "Link", options: "Employee", read_only: 1, insert_after: "employee", description: "Taken from the employee's record when the resignation is sent" },
  { dt: RESIGNATION, fieldname: "project", label: "Project", fieldtype: "Link", options: "Project", insert_after: "reports_to", description: "The project the employee is working on (optional)" },
  { dt: RESIGNATION, fieldname: "manager_decision", label: "Manager's Response", fieldtype: "Select", options: "\nAgrees to the date\nAsks for a longer notice", read_only: 1, insert_after: "decision_note" },
  { dt: RESIGNATION, fieldname: "manager_last_day", label: "Manager's Requested Last Day", fieldtype: "Date", read_only: 1, insert_after: "manager_decision" },
  { dt: RESIGNATION, fieldname: "manager_note", label: "Manager's Note", fieldtype: "Small Text", read_only: 1, insert_after: "manager_last_day" },
  { dt: RESIGNATION, fieldname: "manager_decided_on", label: "Manager Responded On", fieldtype: "Date", read_only: 1, insert_after: "manager_note" },
];

// RestrictedPython: functions here only see globals, so they take what they need as arguments.
const RESIGNATION_API = `
def tell(to, sender, subject, name):
    frappe.get_doc({"doctype": "Notification Log", "for_user": to, "from_user": sender, "type": "Alert", "subject": subject, "document_type": "ETHX Resignation", "document_name": name}).insert(ignore_permissions=True)

def workday(d):
    for i in range(7):
        if d.weekday() < 5:
            break
        d = frappe.utils.add_days(d, 1)
    return d

def hr_users(skip):
    out = []
    for r in frappe.get_all("Has Role", filters={"parenttype": "User", "role": ["in", ["HR Manager", "HR User", "System Manager"]]}, pluck="parent"):
        if r != skip and r not in out and frappe.db.get_value("User", r, "enabled"):
            out.append(r)
    return out

if not frappe.db.exists("DocType", "ETHX Resignation"):
    frappe.throw("Resignations aren't set up yet. They are added automatically the next time the Administrator signs in.")
args = frappe.form_dict
action = args.get("action") or "mine"
user = frappe.session.user
roles = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
is_hr = user == "Administrator" or "HR Manager" in roles or "HR User" in roles or "System Manager" in roles
me = frappe.db.get_value("Employee", {"user_id": user}, ["name", "employee_name", "status", "reports_to", "notice_number_of_days"], as_dict=True)
today = frappe.utils.getdate(frappe.utils.nowdate())
fields = ["name", "employee", "employee_name", "status", "resignation_date", "last_working_day", "reason", "decided_by", "decided_on", "decision_note", "reports_to", "project", "manager_decision", "manager_last_day", "manager_note", "manager_decided_on"]

if action == "mine":
    rows = []
    manager = None
    notice_days = 0
    if me:
        rows = frappe.get_all("ETHX Resignation", filters={"employee": me.name}, fields=fields, order_by="creation desc")
        if me.reports_to:
            manager = frappe.db.get_value("Employee", me.reports_to, "employee_name")
        notice_days = frappe.utils.cint(me.notice_number_of_days)
    default_last = workday(frappe.utils.add_days(today, notice_days)) if me else None
    frappe.response["message"] = {"employee": me.name if me else None, "rows": rows, "manager": manager, "notice_days": notice_days, "default_last_day": str(default_last) if default_last else None}
elif action == "team":
    rows = []
    if me:
        rows = frappe.get_all("ETHX Resignation", filters={"reports_to": me.name, "status": "Pending"}, fields=fields, order_by="creation desc")
    frappe.response["message"] = rows
elif action == "list":
    if not is_hr:
        frappe.throw("Only HR and admins can see resignations.")
    rows = frappe.get_all("ETHX Resignation", fields=fields, order_by="creation desc")
    for r in rows:
        r["own"] = 1 if (me and r.employee == me.name) else 0
        info = frappe.db.get_value("Employee", r.employee, ["designation", "department"], as_dict=True)
        r["designation"] = info.designation if info else None
        r["department"] = info.department if info else None
        r["manager"] = frappe.db.get_value("Employee", r.reports_to, "employee_name") if r.reports_to else None
    frappe.response["message"] = rows
elif action == "submit":
    if not me or me.status != "Active":
        frappe.throw("No active employee record is linked to your login.")
    reason = (args.get("reason") or "").strip()
    if not reason:
        frappe.throw("Give the reason for resigning.")
    if args.get("last_working_day"):
        last = frappe.utils.getdate(args.get("last_working_day"))
    else:
        last = workday(frappe.utils.add_days(today, frappe.utils.cint(me.notice_number_of_days)))
    if last < today:
        frappe.throw("The last working day can't be in the past.")
    if last.weekday() >= 5:
        frappe.throw("The last working day can't be on a Saturday or Sunday.")
    project = (args.get("project") or "").strip() or None
    if project and not frappe.db.exists("Project", project):
        frappe.throw("That project doesn't exist.")
    if frappe.db.exists("ETHX Resignation", {"employee": me.name, "status": ["in", ["Pending", "Approved"]]}):
        frappe.throw("You already have a resignation that is waiting or approved.")
    doc = frappe.get_doc({"doctype": "ETHX Resignation", "employee": me.name, "employee_name": me.employee_name, "status": "Pending", "resignation_date": today, "last_working_day": last, "reason": reason, "reports_to": me.reports_to or None, "project": project})
    doc.insert(ignore_permissions=True)
    for r in hr_users(user):
        tell(r, user, me.employee_name + " has resigned. It is waiting for approval.", doc.name)
    boss = frappe.db.get_value("Employee", me.reports_to, "user_id") if me.reports_to else None
    if boss and boss != user and frappe.db.get_value("User", boss, "enabled"):
        tell(boss, user, me.employee_name + " has resigned. Please share your view on the last working day.", doc.name)
    frappe.response["message"] = {"name": doc.name}
elif action == "manager":
    doc = frappe.get_doc("ETHX Resignation", args.get("name"))
    boss = frappe.db.get_value("Employee", doc.reports_to, "user_id") if doc.reports_to else None
    if boss != user and not is_hr:
        frappe.throw("Only the employee's reporting manager (or HR) can respond to this resignation.")
    if doc.status != "Pending":
        frappe.throw("This resignation has already been decided or withdrawn.")
    choice = args.get("choice")
    note = (args.get("note") or "").strip()
    longer = None
    if choice == "longer":
        if not args.get("last_working_day"):
            frappe.throw("Give the longer last working day you are asking for.")
        longer = frappe.utils.getdate(args.get("last_working_day"))
        if longer.weekday() >= 5:
            frappe.throw("The last working day can't be on a Saturday or Sunday.")
        if longer <= frappe.utils.getdate(doc.last_working_day):
            frappe.throw("A longer notice must end after the proposed last working day.")
        if not note:
            frappe.throw("Say why a longer notice is needed.")
    elif choice != "agree":
        frappe.throw("Choose whether you agree with the date or ask for a longer notice.")
    doc.manager_decision = "Asks for a longer notice" if choice == "longer" else "Agrees to the date"
    doc.manager_last_day = longer
    doc.manager_note = note or None
    doc.manager_decided_on = today
    doc.save(ignore_permissions=True)
    for r in hr_users(user):
        tell(r, user, doc.employee_name + ("'s reporting manager asks for a longer notice, until " + frappe.utils.formatdate(longer) if longer else "'s reporting manager agrees with the last working day") + ".", doc.name)
    frappe.response["message"] = {"decision": doc.manager_decision}
elif action == "withdraw":
    doc = frappe.get_doc("ETHX Resignation", args.get("name"))
    if not me or doc.employee != me.name:
        frappe.throw("You can only withdraw your own resignation.")
    if doc.status != "Pending":
        frappe.throw("Only a resignation that is still waiting can be withdrawn. Ask HR to cancel the exit.")
    doc.status = "Withdrawn"
    doc.save(ignore_permissions=True)
    frappe.response["message"] = {"status": "Withdrawn"}
elif action == "decide":
    if not is_hr:
        frappe.throw("Only HR or an admin can approve or reject a resignation.")
    doc = frappe.get_doc("ETHX Resignation", args.get("name"))
    if me and doc.employee == me.name and user != "Administrator":
        frappe.throw("You can't decide on your own resignation.")
    if doc.status != "Pending":
        frappe.throw("This resignation has already been decided or withdrawn.")
    status = args.get("status")
    note = (args.get("note") or "").strip()
    if status not in ("Approved", "Rejected"):
        frappe.throw("Choose Approved or Rejected.")
    if status == "Rejected" and not note:
        frappe.throw("Give the reason for rejecting.")
    if status == "Approved":
        last = frappe.utils.getdate(args.get("last_working_day") or doc.last_working_day)
        if last < frappe.utils.getdate(doc.resignation_date):
            frappe.throw("The last working day can't be before the resignation date.")
        if last.weekday() >= 5:
            frappe.throw("The last working day can't be on a Saturday or Sunday.")
        doc.last_working_day = last
        frappe.db.set_value("Employee", doc.employee, {"resignation_letter_date": doc.resignation_date, "relieving_date": last, "reason_for_leaving": doc.reason})
    doc.status = status
    doc.decided_by = user
    doc.decided_on = today
    doc.decision_note = note
    doc.save(ignore_permissions=True)
    owner_user = frappe.db.get_value("Employee", doc.employee, "user_id")
    if owner_user and owner_user != user:
        text = "Your resignation was approved. Your last working day is " + frappe.utils.formatdate(doc.last_working_day) + "." if status == "Approved" else "Your resignation was not accepted: " + note
        tell(owner_user, user, text, doc.name)
    frappe.response["message"] = {"status": status}
else:
    frappe.throw("Unknown action.")
`;

export const RESIGNATION_SCRIPTS = [
  { name: "ETHX - Resignations", script_type: "API", api_method: "ethx_resignation", script: RESIGNATION_API, what: "Employees resign with a reason and a default last working day from their notice period; the reporting manager responds; HR or an admin decides" },
];
