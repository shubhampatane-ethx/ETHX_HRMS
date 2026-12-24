// Exit cases (installed from Admin › ERPNext Setup): the full exit process on each Employee Separation - HR review,
// retention discussion, the employee's decision, clearance (department checks and item-wise asset returns), final
// settlement, letters and the document package, then closing the case. The case's working details are kept as one
// JSON record on the separation (custom_exit_case); the stage is kept on custom_exit_stage. HR works on it from
// Lifecycle › Exits; the employee only answers their own decision through ethx_exit_case.
export const EXIT_STAGES = ["HR Review", "Retention", "Employee Decision", "Clearance", "Settlement", "Documents", "Withdrawn", "Closed"];

export const EXIT_CASE_FIELDS = [
  // Set when the exit case closes (HR, Exit case › Contact after exit and rehire). Checked when the person is hired again.
  { dt: "Employee", fieldname: "custom_rehire_status", label: "Rehire Status", fieldtype: "Select", options: "\nEligible for rehire\nNot eligible for rehire\nBlacklisted (do not rehire)", insert_after: "status", no_copy: 1, description: "Recorded when an exit case closes. A blacklisted person can't be added again." },
  { dt: "Employee Separation", fieldname: "custom_exit_stage", label: "Exit Stage", fieldtype: "Select", options: EXIT_STAGES.join("\n"), default: "HR Review", in_list_view: 1, in_standard_filter: 1, allow_on_submit: 1, no_copy: 1 },
  { dt: "Employee Separation", fieldname: "custom_exit_case", label: "Exit Case", fieldtype: "Long Text", hidden: 1, allow_on_submit: 1, no_copy: 1 },
];

const EXIT_CASE_API = `
args = frappe.form_dict
user = frappe.session.user
me = frappe.db.get_value("Employee", {"user_id": user}, ["name", "employee_name"], as_dict=True)
action = args.get("action")
if action == "mine":
    rows = frappe.get_all("Employee Separation", filters={"employee": me.name, "custom_exit_stage": "Employee Decision", "docstatus": ["<", 2]}, fields=["name", "custom_exit_stage", "boarding_begins_on"], limit=1) if me else []
    frappe.response["message"] = rows[0] if rows else None
elif action == "decide":
    if not me:
        frappe.throw("No employee record is linked to your login.")
    doc = frappe.get_doc("Employee Separation", args.get("name"))
    if doc.employee != me.name:
        frappe.throw("You can only answer your own exit decision.")
    if doc.custom_exit_stage != "Employee Decision":
        frappe.throw("There is no exit decision waiting for you.")
    choice = args.get("choice")
    if choice not in ("withdraw", "continue"):
        frappe.throw("Choose to withdraw or to continue with your exit.")
    case = json.loads(doc.custom_exit_case or "{}")
    case["decision"] = {"choice": choice, "at": str(frappe.utils.today()), "by": user}
    case.setdefault("events", []).append({"at": str(frappe.utils.now_datetime()), "by": me.employee_name, "text": "Employee chose to " + ("withdraw the resignation" if choice == "withdraw" else "continue with the exit")})
    doc.custom_exit_case = json.dumps(case)
    doc.save(ignore_permissions=True)
    frappe.response["message"] = {"choice": choice}
elif action == "settle":
    # Accounting records the final settlement; HR can see it but can't change it.
    roles = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
    if not (user == "Administrator" or "Accounts Manager" in roles or "Accounts User" in roles or "System Manager" in roles):
        frappe.throw("Only Accounting can record the final settlement.")
    doc = frappe.get_doc("Employee Separation", args.get("name"))
    if doc.custom_exit_stage != "Settlement":
        frappe.throw("The settlement can be recorded only when the exit is at the Settlement stage.")
    case = json.loads(doc.custom_exit_case or "{}")
    if (case.get("retention") or {}).get("open"):
        frappe.throw("A retention discussion is still open. Close it before the settlement can be marked complete.")
    reference = (args.get("reference") or "").strip()
    if not reference:
        frappe.throw("Give the payment or settlement reference.")
    amount = frappe.utils.flt(args.get("amount"))
    if amount < 0:
        frappe.throw("The settlement amount can't be negative.")
    case["settlement"] = {"amount": amount, "reference": reference, "complete": True, "at": str(frappe.utils.nowdate())}
    case.setdefault("events", []).append({"at": str(frappe.utils.now_datetime()), "by": user, "text": "Final settlement recorded (ref " + reference + ")"})
    doc.custom_exit_stage = "Documents"
    doc.custom_exit_case = json.dumps(case)
    doc.save(ignore_permissions=True)
    frappe.response["message"] = {"stage": "Documents"}
else:
    frappe.throw("Unknown action.")
`;

export const EXIT_CASE_SCRIPTS = [
  { name: "ETHX - Exit cases", script_type: "API", api_method: "ethx_exit_case", script: EXIT_CASE_API, what: "Employees answer their own exit decision (withdraw or continue)" },
];

export const EXIT_CASE_MODULE = { id: "exitCases", label: "Exit Cases", doctypes: [], fields: EXIT_CASE_FIELDS, scripts: EXIT_CASE_SCRIPTS, track: [] };
