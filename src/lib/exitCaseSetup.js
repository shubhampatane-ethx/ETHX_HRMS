// Exit cases (installed from Admin › ERPNext Setup): the full exit process on each Employee Separation - HR review,
// retention discussion, the employee's decision, clearance (department checks and item-wise asset returns), final
// settlement, letters and the document package, then closing the case. The case's working details are kept as one
// JSON record on the separation (custom_exit_case); the stage is kept on custom_exit_stage. HR works on it from
// Lifecycle › Exits; the employee only answers their own decision through ethx_exit_case.
export const EXIT_STAGES = ["HR Review", "Retention", "Employee Decision", "Clearance", "Settlement", "Documents", "Withdrawn", "Closed"];

export const EXIT_CASE_FIELDS = [
  { dt: "Employee Separation", fieldname: "custom_exit_stage", label: "Exit Stage", fieldtype: "Select", options: EXIT_STAGES.join("\n"), default: "HR Review", in_list_view: 1, in_standard_filter: 1, allow_on_submit: 1, no_copy: 1 },
  { dt: "Employee Separation", fieldname: "custom_exit_case", label: "Exit Case", fieldtype: "Long Text", hidden: 1, allow_on_submit: 1, no_copy: 1 },
];

const EXIT_CASE_API = `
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
else:
    frappe.throw("Unknown action.")
`;

export const EXIT_CASE_SCRIPTS = [
  { name: "ETHX - Exit cases", script_type: "API", api_method: "ethx_exit_case", script: EXIT_CASE_API, what: "Employees answer their own exit decision (withdraw or continue)" },
];

export const EXIT_CASE_MODULE = { id: "exitCases", label: "Exit Cases", doctypes: [], fields: EXIT_CASE_FIELDS, scripts: EXIT_CASE_SCRIPTS, track: [] };
