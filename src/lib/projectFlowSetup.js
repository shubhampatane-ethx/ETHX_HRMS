// Project & Time Management, stage 1 (installed from Admin › ERPNext Setup): project setup and activation.
//   - Project gets a code, billing type (Time & Material, Fixed Price, Non-Billable), rate and currency, total hours allocated
//     and an approval status: Draft -> Pending Approval -> Active. Projects made before this have no approval status
//     and count as Active.
//   - A draft can only be submitted when it is complete and valid; an Admin, HR Manager or Project Manager approves and
//     activates it, or returns it to draft with a reason. Only an Active project takes tasks and team allocations.
//   - "ETHX Project Settings" holds the shared project & time rules the Administrator sets.

export const BILLING_TYPES = ["Time & Material", "Fixed Price", "Non-Billable"];
export const APPROVAL_STATES = ["Draft", "Pending Approval", "Active"];
export const PROJECT_SETTINGS = "ETHX Project Settings";
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const perm = (role, write) => ({ role, read: 1, ...(write ? { write: 1, create: 1 } : {}) });

export const PROJECT_FLOW_DOCTYPES = [{
  name: PROJECT_SETTINGS,
  what: "Project & time rules: daily hour limit, budget thresholds, reminder day, time-entry rules, allocation override",
  onlyIfMissing: true,
  doc: {
    name: PROJECT_SETTINGS, module: "Custom", custom: 1, issingle: 1, track_changes: 1,
    // Everyone reads the rules (timesheets and allocations check them); only the Administrator changes them.
    permissions: [perm("System Manager", true), perm("HR Manager"), perm("HR User"), perm("Projects Manager"), perm("Projects User"), perm("Employee")],
    fields: [
      { fieldname: "time_section", label: "Time Entry", fieldtype: "Section Break" },
      { fieldname: "daily_hour_limit", label: "Daily Hour Limit", fieldtype: "Float", default: "8" },
      { fieldname: "allow_future_entries", label: "Allow Time for Future Dates", fieldtype: "Check", default: "0" },
      { fieldname: "require_description", label: "Work Note Required on Every Entry", fieldtype: "Check", default: "1" },
      { fieldname: "reminder_day", label: "Timesheet Reminder Day", fieldtype: "Select", options: WEEKDAYS.join("\n"), default: "Friday" },
      { fieldname: "budget_section", label: "Budget Monitoring", fieldtype: "Section Break" },
      { fieldname: "budget_warning_pct", label: "Warning at % of Total Hours Allocated", fieldtype: "Int", default: "80" },
      { fieldname: "budget_critical_pct", label: "Critical at % of Total Hours Allocated", fieldtype: "Int", default: "100" },
      { fieldname: "allocation_section", label: "Allocation", fieldtype: "Section Break" },
      { fieldname: "allow_over_allocation", label: "Allow Allocation Over 100% With a Recorded Reason", fieldtype: "Check", default: "0" },
    ],
  },
}];

export const PROJECT_FLOW_FIELDS = [
  { dt: "Project", fieldname: "custom_project_code", label: "Project Code", fieldtype: "Data", in_list_view: 1, insert_after: "project_name" },
  { dt: "Project", fieldname: "custom_approval", label: "Approval Status", fieldtype: "Select", options: ["", ...APPROVAL_STATES].join("\n"), in_list_view: 1, in_standard_filter: 1, insert_after: "custom_stage" },
  { dt: "Project", fieldname: "custom_billing_type", label: "Billing Type", fieldtype: "Select", options: ["", ...BILLING_TYPES].join("\n"), in_standard_filter: 1, insert_after: "custom_approval" },
  { dt: "Project", fieldname: "custom_rate", label: "Hourly Rate", fieldtype: "Currency", options: "custom_rate_currency", depends_on: "eval:doc.custom_billing_type=='Time & Material'", insert_after: "custom_billing_type" },
  { dt: "Project", fieldname: "custom_rate_currency", label: "Rate Currency", fieldtype: "Link", options: "Currency", depends_on: "eval:doc.custom_billing_type=='Time & Material'", insert_after: "custom_rate" },
  { dt: "Project", fieldname: "custom_budget_hours", label: "Total Hours Allocated", fieldtype: "Float", insert_after: "custom_rate_currency" },
  { dt: "Project", fieldname: "custom_max_hours_per_day", label: "Max Hours a Day per Person (Admin)", fieldtype: "Float", insert_after: "custom_budget_hours" },
  { dt: "Project", fieldname: "custom_approval_note", label: "Approval Note", fieldtype: "Small Text", insert_after: "custom_budget_hours" },
  { dt: "Project", fieldname: "custom_approved_by", label: "Approved By", fieldtype: "Link", options: "User", read_only: 1, insert_after: "custom_approval_note" },
  { dt: "Project", fieldname: "custom_approved_on", label: "Approved On", fieldtype: "Datetime", read_only: 1, insert_after: "custom_approved_by" },
];

// RestrictedPython: no imports; roles are read from Has Role.
const PROJECT_APPROVAL = `
old = doc.get_doc_before_save()
prev = (old.custom_approval or "") if old else None
new = doc.custom_approval or ""
if not old and not new:
    doc.custom_approval = "Draft"
    new = "Draft"
# A new project gets the next code in the PRJ series (PRJ-0001, PRJ-0002, ...), one after the other.
if not doc.custom_project_code:
    top = 0
    for c in frappe.get_all("Project", filters={"custom_project_code": ["like", "PRJ-%"]}, pluck="custom_project_code"):
        tail = str(c)[4:]
        if tail.isdigit() and int(tail) > top:
            top = int(tail)
    doc.custom_project_code = "PRJ-" + str(top + 1).zfill(4)
if doc.custom_project_code:
    doc.custom_project_code = doc.custom_project_code.strip().upper()
    same = frappe.db.get_value("Project", {"custom_project_code": doc.custom_project_code, "name": ["!=", doc.name or ""]}, "name")
    if same:
        frappe.throw("Project code " + doc.custom_project_code + " is already used by " + same + ".")
if new == "Pending Approval" and prev != "Pending Approval":
    missing = []
    if not doc.project_name:
        missing.append("project name")
    if not doc.custom_project_code:
        missing.append("project code")
    if not doc.custom_billing_type:
        missing.append("billing type")
    if doc.custom_billing_type and doc.custom_billing_type != "Non-Billable" and not doc.customer:
        missing.append("client")
    if not doc.custom_project_manager:
        missing.append("project manager")
    if not doc.expected_start_date or not doc.expected_end_date:
        missing.append("planned start and end dates")
    if not doc.custom_budget_hours or float(doc.custom_budget_hours) <= 0:
        missing.append("total hours allocated")
    if doc.custom_billing_type == "Time & Material" and (not doc.custom_rate or float(doc.custom_rate) <= 0 or not doc.custom_rate_currency):
        missing.append("hourly rate and currency")
    if missing:
        frappe.throw("The project can't be submitted for approval yet. Missing: " + ", ".join(missing) + ".")
    if str(doc.expected_end_date) < str(doc.expected_start_date):
        frappe.throw("The planned end date can't be before the start date.")
if new != prev and prev is not None:
    if new == "Active" or (prev == "Pending Approval" and new == "Draft"):
        user = frappe.session.user
        roles = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
        pm = frappe.db.get_value("User", user, "custom_pm_by_project") if user != "Administrator" else 0
        ok = user == "Administrator" or "System Manager" in roles or "HR Manager" in roles or "Projects Manager" in roles or pm
        if not ok:
            frappe.throw("Only an Admin, HR Manager or Project Manager can approve a project or return it to draft.")
    if new == "Active":
        if prev != "Pending Approval":
            frappe.throw("Submit the project for approval first - only a project pending approval can be activated.")
        doc.custom_approved_by = frappe.session.user
        doc.custom_approved_on = frappe.utils.now()
        if not doc.custom_stage or doc.custom_stage in ("Closed", "Cancelled"):
            doc.custom_stage = "Planning"
    if prev == "Pending Approval" and new == "Draft" and not (doc.custom_approval_note or "").strip():
        frappe.throw("Give the reason for returning the project to draft.")
`;

// Task planning and team allocation open only once a project is Active (projects from before have no status: Active).
const ACTIVE_ONLY = `
if doc.project and doc.is_new():
    st = frappe.db.get_value("Project", doc.project, "custom_approval") or ""
    if st in ("Draft", "Pending Approval"):
        frappe.throw("Project " + doc.project + " is " + st + ". Tasks and allocations can be added once it is approved and Active.")
`;

// The optional daily hour cap per person on a project is set by the Administrator only.
const CAP_ADMIN_ONLY = `
if doc.has_value_changed("custom_max_hours_per_day"):
    roles = frappe.get_all("Has Role", filters={"parent": frappe.session.user, "parenttype": "User"}, pluck="role")
    if not (frappe.session.user == "Administrator" or "System Manager" in roles):
        frappe.throw("Only the Administrator can set a project's daily hour cap per person.")
`;

export const PROJECT_FLOW_SCRIPTS = [
  { name: "ETHX - Project approval", script_type: "DocType Event", reference_doctype: "Project", doctype_event: "Before Save", script: PROJECT_APPROVAL, what: "Projects go Draft → Pending Approval (only when complete) → Active (approved by an Admin, HR Manager or Project Manager); returning to draft needs a reason" },
  { name: "ETHX - Project hour cap is admin only", script_type: "DocType Event", reference_doctype: "Project", doctype_event: "Before Save", script: CAP_ADMIN_ONLY, what: "Only the Administrator can set or change a project's daily hour cap per person" },
  { name: "ETHX - Work on active projects only", script_type: "DocType Event", reference_doctype: "Task", doctype_event: "Before Insert", script: ACTIVE_ONLY, what: "Tasks and team allocations can only be added to Active projects" },
];
