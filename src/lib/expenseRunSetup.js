// Expense chain after the manager's approval (installed from Admin › ERPNext Setup):
//   manager approves → HR signs off → Finance signs off → sent to the month's payroll run → payment marked done (claim closed).
// Payroll and payment happen outside the system; these fields record the bookkeeping only.
//   - Company.custom_expense_cutoff_day: claims approved on or before this day of the month are due in that month's run.
//   - Expense Claim.custom_approved_on: the day the approver approved the claim (set on submit; decides the run).
//   - Expense Claim.custom_hr_signoff_* / custom_finance_signoff_*: who signed off and when (the server sets the user).
//   - Expense Claim.custom_payroll_on / custom_payment_run / custom_paid_on: sent to payroll (with the run month), and paid.
// The sign-off, payroll and paid steps go through ethx_expense_run, which checks each user's role and the order of steps.
export const EXPENSE_RUN_FIELDS = [
  { dt: "Company", fieldname: "custom_expense_cutoff_day", label: "Expense Cut-off Day", fieldtype: "Int", default: "25", insert_after: "abbr", description: "Claims approved on or before this day of the month are paid in that month's expense run (1 to 28)" },
  { dt: "Expense Claim", fieldname: "custom_approved_on", label: "Approved On", fieldtype: "Date", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "approval_status" },
  { dt: "Expense Claim", fieldname: "custom_hr_signoff_on", label: "HR Signed Off On", fieldtype: "Date", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_approved_on" },
  { dt: "Expense Claim", fieldname: "custom_hr_signoff_by", label: "HR Signed Off By", fieldtype: "Link", options: "User", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_hr_signoff_on" },
  { dt: "Expense Claim", fieldname: "custom_finance_signoff_on", label: "Finance Signed Off On", fieldtype: "Date", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_hr_signoff_by" },
  { dt: "Expense Claim", fieldname: "custom_finance_signoff_by", label: "Finance Signed Off By", fieldtype: "Link", options: "User", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_finance_signoff_on" },
  { dt: "Expense Claim", fieldname: "custom_payroll_on", label: "Sent to Payroll On", fieldtype: "Date", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_finance_signoff_by" },
  { dt: "Expense Claim", fieldname: "custom_payment_run", label: "Payroll Run", fieldtype: "Data", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_payroll_on", description: "The month (YYYY-MM) of the run the claim was sent to payroll in" },
  { dt: "Expense Claim", fieldname: "custom_paid_on", label: "Marked Paid On", fieldtype: "Date", read_only: 1, allow_on_submit: 1, no_copy: 1, insert_after: "custom_payment_run" },
];

// Runs when the manager approves (the claim is submitted): records the approval day, which decides the month's run.
const APPROVED_ON = `
if doc.get("approval_status") == "Approved" and not doc.get("custom_approved_on"):
    doc.custom_approved_on = frappe.utils.nowdate()
`;

// RestrictedPython: plain loops and checks only.
// Who may do what: HR (HR Manager, HR User) signs off for HR; Finance (Accounts Manager, Accounts User) signs off for
// Finance, after HR; a claim goes to payroll only after both sign-offs, and is marked paid only after it was sent.
const RUN_API = `
args = frappe.form_dict
user = frappe.session.user
roles = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
is_admin = user == "Administrator" or "System Manager" in roles
hr_ok = is_admin or "HR Manager" in roles or "HR User" in roles
fin_ok = is_admin or "Accounts Manager" in roles or "Accounts User" in roles
action = args.get("action") or ""
stage = args.get("stage") or ""
run = (args.get("payment_run") or "").strip()
names = frappe.parse_json(args.get("names") or "[]") or []
today = frappe.utils.nowdate()
done = []
failed = []

if action == "signoff":
    if stage == "hr":
        if not hr_ok:
            frappe.throw("Only HR can sign off an expense claim for HR.")
    elif stage == "finance":
        if not fin_ok:
            frappe.throw("Only Finance (Accounts) can sign off an expense claim for Finance.")
    else:
        frappe.throw("Choose the HR or the Finance sign-off.")
elif action == "payroll":
    if not fin_ok:
        frappe.throw("Only Finance (Accounts) can send claims to payroll.")
    if len(run) != 7 or run[4] != "-":
        frappe.throw("Name the payroll run as the month, for example 2026-12.")
elif action == "paid":
    if not fin_ok:
        frappe.throw("Only Finance (Accounts) can mark claims as paid.")
else:
    frappe.throw("Unknown action.")

for name in names:
    c = frappe.db.get_value("Expense Claim", name, ["docstatus", "approval_status", "custom_hr_signoff_on", "custom_finance_signoff_on", "custom_payroll_on", "custom_paid_on"], as_dict=True)
    if not c or c.docstatus != 1 or c.approval_status != "Approved":
        failed.append({"name": name, "error": "Only an approved claim can go through the expense run."})
        continue
    if action == "signoff":
        if stage == "hr":
            if c.custom_hr_signoff_on:
                continue
            frappe.db.set_value("Expense Claim", name, {"custom_hr_signoff_on": today, "custom_hr_signoff_by": user})
            done.append(name)
        else:
            if c.custom_finance_signoff_on:
                continue
            if not c.custom_hr_signoff_on:
                failed.append({"name": name, "error": "HR must sign it off first."})
                continue
            frappe.db.set_value("Expense Claim", name, {"custom_finance_signoff_on": today, "custom_finance_signoff_by": user})
            done.append(name)
    elif action == "payroll":
        if c.custom_payroll_on:
            continue
        if not (c.custom_hr_signoff_on and c.custom_finance_signoff_on):
            failed.append({"name": name, "error": "HR and Finance must both sign it off first."})
            continue
        frappe.db.set_value("Expense Claim", name, {"custom_payroll_on": today, "custom_payment_run": run})
        done.append(name)
    else:
        if c.custom_paid_on:
            continue
        if not c.custom_payroll_on:
            failed.append({"name": name, "error": "It must be sent to payroll before it can be marked paid."})
            continue
        frappe.db.set_value("Expense Claim", name, {"custom_paid_on": today})
        done.append(name)

frappe.response["message"] = {"done": done, "failed": failed}
`;

export const EXPENSE_RUN_SCRIPTS = [
  { name: "ETHX - Expense approved on", script_type: "DocType Event", reference_doctype: "Expense Claim", doctype_event: "Before Submit", script: APPROVED_ON, what: "Records the day a claim was approved, which decides the expense run that pays it" },
  { name: "ETHX - Expense run", script_type: "API", api_method: "ethx_expense_run", script: RUN_API, what: "HR and Finance each sign off their own step (HR first); a claim goes to payroll only after both, and is marked paid only after payroll" },
];
