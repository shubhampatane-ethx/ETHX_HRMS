// Hire-to-retire (ETHX flowchart): what HRMS has no record for, installed with the rest of the server setup.
//  - Probation on permanent employees: Pending / Confirmed / Extended / Not Applicable, with an end date.
//  - Contracts for contractual workers ("ETHX Contract"): dates, scope, rate, direct or vendor terms, extension
//    requests and approval, end of engagement and re-engagement (a new contract linked to the previous one).
//  - Rules: a contract's dates make sense and don't overlap another active one; a contractor's project assignment must
//    fall inside an active contract ("block new work until the required contract is valid").
export const CONTRACT_DOCTYPE = "ETHX Contract";
export const PROBATION_STATUSES = ["Pending", "Confirmed", "Extended", "Not Applicable"];
export const CONTRACT_STATUSES = ["Active", "Ended", "Converted"];

const perm = (role, write) => ({ role, read: 1, report: 1, ...(write ? { write: 1, create: 1, delete: 1 } : {}) });

export const JOURNEY_DOCTYPES = [
  {
    name: CONTRACT_DOCTYPE,
    what: "Contracts for contractual workers (dates, scope, rate, direct or vendor)",
    doc: {
      name: CONTRACT_DOCTYPE,
      module: "Custom",
      custom: 1,
      autoname: "format:CON-{YYYY}-{####}",
      naming_rule: "Expression",
      title_field: "employee_name",
      track_changes: 1,
      fields: [
        { fieldname: "employee", label: "Worker", fieldtype: "Link", options: "Employee", reqd: 1, in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "employee_name", label: "Worker Name", fieldtype: "Data", fetch_from: "employee.employee_name", read_only: 1, in_list_view: 1 },
        { fieldname: "company", label: "Company", fieldtype: "Link", options: "Company", fetch_from: "employee.company", read_only: 1 },
        { fieldname: "status", label: "Status", fieldtype: "Select", options: CONTRACT_STATUSES.join("\n"), default: "Active", in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "engagement_type", label: "Engagement", fieldtype: "Select", options: "Direct\nVendor", default: "Direct" },
        { fieldname: "vendor", label: "Vendor", fieldtype: "Data", depends_on: "eval:doc.engagement_type=='Vendor'" },
        { fieldname: "start_date", label: "Start Date", fieldtype: "Date", reqd: 1, in_list_view: 1 },
        { fieldname: "end_date", label: "End Date", fieldtype: "Date", reqd: 1, in_list_view: 1 },
        { fieldname: "rate", label: "Rate", fieldtype: "Currency" },
        { fieldname: "rate_per", label: "Rate Per", fieldtype: "Select", options: "Hour\nDay\nMonth", default: "Month" },
        { fieldname: "project", label: "Project", fieldtype: "Link", options: "Project" },
        { fieldname: "scope", label: "Scope", fieldtype: "Small Text" },
        { fieldname: "previous_contract", label: "Previous Contract", fieldtype: "Link", options: CONTRACT_DOCTYPE, read_only: 1, description: "Set when the worker returns: re-engagement under a new contract" },
        { fieldname: "extension_status", label: "Extension", fieldtype: "Select", options: "\nRequested\nApproved\nRejected", read_only: 1 },
        { fieldname: "requested_end_date", label: "Requested End Date", fieldtype: "Date", read_only: 1 },
        { fieldname: "extension_reason", label: "Extension Reason", fieldtype: "Small Text", read_only: 1 },
        { fieldname: "ended_on", label: "Ended On", fieldtype: "Date", read_only: 1 },
        { fieldname: "end_reason", label: "End Reason", fieldtype: "Small Text", read_only: 1 },
      ],
      permissions: [perm("System Manager", true), perm("HR Manager", true), perm("HR User", true), perm("Projects Manager")],
    },
  },
];

export const JOURNEY_FIELDS = [
  { dt: "Employee", fieldname: "custom_probation_status", label: "Probation", fieldtype: "Select", options: `\n${PROBATION_STATUSES.join("\n")}`, insert_after: "date_of_joining", description: "Managed from HR › Lifecycle › Probation" },
  { dt: "Employee", fieldname: "custom_probation_end", label: "Probation Ends", fieldtype: "Date", insert_after: "custom_probation_status" },
  { dt: "Employee", fieldname: "custom_confirmed_on", label: "Confirmed On", fieldtype: "Date", read_only: 1, insert_after: "custom_probation_end" },
];

// New permanent employees start on probation (six months from joining); contractors are Not Applicable.
const PROBATION_DEFAULT = `
if frappe.get_meta("Employee").has_field("custom_probation_status") and not doc.get("custom_probation_status"):
    if int(doc.get("custom_is_contractor") or 0):
        doc.custom_probation_status = "Not Applicable"
    else:
        doc.custom_probation_status = "Pending"
        if doc.date_of_joining and not doc.get("custom_probation_end"):
            doc.custom_probation_end = frappe.utils.add_months(doc.date_of_joining, 6)
`;

const CONTRACT_CHECK = `
if doc.start_date and doc.end_date and frappe.utils.getdate(doc.end_date) < frappe.utils.getdate(doc.start_date):
    frappe.throw("A contract can't end before it starts.")
if doc.start_date and (doc.is_new() or doc.has_value_changed("start_date")) and frappe.utils.getdate(doc.start_date).weekday() >= 5:
    frappe.throw("A contract can't start on a Saturday or Sunday. Only timesheets are filled in at weekends.")
if doc.status == "Active" and doc.employee and doc.start_date and doc.end_date:
    for c in frappe.get_all("${CONTRACT_DOCTYPE}", filters={"employee": doc.employee, "status": "Active", "name": ["!=", doc.name or ""]}, fields=["name", "start_date", "end_date"]):
        if frappe.utils.getdate(c.start_date) <= frappe.utils.getdate(doc.end_date) and frappe.utils.getdate(c.end_date) >= frappe.utils.getdate(doc.start_date):
            frappe.throw("This worker already has an active contract for these dates (" + c.name + "). Extend it, or end it first.")
`;

// A contractor works only inside a valid contract. Checked when an assignment is created or its dates change.
const ASSIGNMENT_IN_CONTRACT = `
if "[ETHX Assignment]" in (doc.description or "") and doc.exp_start_date and doc.status not in ("Completed", "Cancelled"):
    if doc.is_new() or doc.has_value_changed("exp_start_date") or doc.has_value_changed("exp_end_date") or doc.has_value_changed("description"):
        text = doc.description or ""
        who = ""
        i = text.find("Assignee:")
        if i >= 0:
            who = text[i + 9:].split("\\n")[0].split("<")[0].strip()
        meta = frappe.get_meta("Employee")
        if who and meta.has_field("custom_is_contractor"):
            emp = frappe.db.get_value("Employee", {"user_id": who, "status": "Active"} if "@" in who else who, ["name", "custom_is_contractor"], as_dict=True)
            if emp and int(emp.custom_is_contractor or 0):
                last = doc.exp_end_date or doc.exp_start_date
                ok = frappe.db.exists("${CONTRACT_DOCTYPE}", {"employee": emp.name, "status": "Active", "start_date": ["<=", doc.exp_start_date], "end_date": [">=", last]})
                if not ok:
                    frappe.throw("This contractor has no active contract covering " + frappe.utils.formatdate(doc.exp_start_date) + " to " + frappe.utils.formatdate(last) + ". Extend or renew the contract first (HR › Lifecycle › Contracts).")
`;

export const JOURNEY_SCRIPTS = [
  { name: "ETHX - Probation on joining", script_type: "DocType Event", reference_doctype: "Employee", doctype_event: "Before Insert", script: PROBATION_DEFAULT, what: "New permanent employees start on a six-month probation; contractors are Not Applicable" },
  { name: "ETHX - Contract checks", script_type: "DocType Event", reference_doctype: CONTRACT_DOCTYPE, doctype_event: "Before Save", script: CONTRACT_CHECK, what: "A contract's dates make sense, don't start on a weekend and don't overlap another active contract" },
  { name: "ETHX - Contractors work inside a contract", script_type: "DocType Event", reference_doctype: "Task", doctype_event: "Before Save", script: ASSIGNMENT_IN_CONTRACT, what: "A contractor's project assignment must fall inside an active contract" },
];
