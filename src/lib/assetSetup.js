// Asset register on ERPNext's own Asset doctype (installed from Admin › ERPNext Setup):
//  - custom fields for the columns of the company's Excel asset register (asset code, serial number, who
//    assigned / approved it, return and access-revocation dates, condition, notes). All of them can change
//    after the asset is submitted, so a re-uploaded register can update them;
//  - a list rule so an employee only ever sees the assets they hold (HR, accounts and stock staff see all).

const f = (fieldname, label, fieldtype, insert_after, extra = {}) => ({
  dt: "Asset", fieldname, label, fieldtype, insert_after, allow_on_submit: 1, ...extra,
});

export const ASSET_FIELDS = [
  f("custom_register_section", "Asset register", "Section Break", "custodian", { collapsible: 0 }),
  f("custom_asset_code", "Asset Code", "Data", "custom_register_section", { in_list_view: 1, in_standard_filter: 1, bold: 1 }),
  f("custom_serial_number", "Manufacturer Serial Number", "Data", "custom_asset_code", { in_standard_filter: 1 }),
  f("custom_condition", "Condition", "Select", "custom_serial_number", { options: "\nWorking\nDamaged\nOut of Service" }),
  f("custom_assigned_on", "Assigned On", "Date", "custom_condition"),
  f("custom_register_col", "", "Column Break", "custom_assigned_on"),
  f("custom_assigned_by", "Assigned By", "Data", "custom_register_col"),
  f("custom_approved_by", "Approved By", "Data", "custom_assigned_by"),
  f("custom_other_assets", "Other Assets Given", "Small Text", "custom_approved_by"),
  f("custom_return_section", "Return & exit", "Section Break", "custom_other_assets", { collapsible: 1 }),
  f("custom_holder_left_on", "Holder Left / Terminated On", "Date", "custom_return_section"),
  f("custom_returned_on", "Returned On", "Date", "custom_holder_left_on"),
  f("custom_return_col", "", "Column Break", "custom_returned_on"),
  f("custom_access_revoked_on", "Access Revoked On", "Date", "custom_return_col"),
  f("custom_access_revoked_by", "Access Revoked By", "Data", "custom_access_revoked_on"),
  f("custom_register_notes", "Register Notes", "Small Text", "custom_access_revoked_by"),
  // Which register row the asset came from, so a revised upload updates it instead of adding a copy.
  f("custom_register_key", "Register Key", "Data", "custom_register_notes", { hidden: 1, read_only: 1, no_copy: 1, search_index: 1 }),
];

export const ASSET_TRACK = ["Asset"];

// The two roles that run the asset register: the Asset Manager sees and moves all assets, and only they (or the IT
// Manager) can revert a handover or return. "Asset Manager" is ERPNext's own role; it is created here if the site lacks it.
export const ASSET_MANAGER_ROLE = "Asset Manager";
export const IT_MANAGER_ROLE = "IT Manager";
export const ASSET_ROLE_RECORDS = [
  { doctype: "Role", name: ASSET_MANAGER_ROLE, what: "Asset Manager: runs the asset register and handovers", doc: { role_name: ASSET_MANAGER_ROLE, desk_access: 1 } },
  { doctype: "Role", name: IT_MANAGER_ROLE, what: "IT Manager: approves IT asset handovers and can revert them", doc: { role_name: IT_MANAGER_ROLE, desk_access: 1 } },
];

// Permission Query: extra condition added to every Asset list for the signed-in user.
const MY_ASSETS_ONLY = `
see_all = ["System Manager", "HR Manager", "HR User", "Accounts Manager", "Accounts User", "Stock Manager", "Stock User", "Quality Manager", "Asset Manager", "IT Manager"]
limited = user != "Administrator"
for r in frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role"):
    if r in see_all:
        limited = False
if limited:
    emp = frappe.db.get_value("Employee", {"user_id": user}, "name")
    conditions = "\`tabAsset\`.\`custodian\` = " + frappe.db.escape(emp) if emp else "1=0"
`;

// Asset code and serial number are mandatory on every new asset (checked on insert, so the register import reports
// the row that lacks them). Assets already on the register keep working; fill the two fields when they are next edited.
const ASSET_IDENTITY = `
if not (doc.get("custom_asset_code") or "").strip():
    frappe.throw("Enter the asset code (the code on the asset's label). It is mandatory.")
if not (doc.get("custom_serial_number") or "").strip():
    frappe.throw("Enter the manufacturer serial number. It is mandatory for every asset.")
`;

// Revert a handover or return (cancel the Asset Movement). Only the Asset Manager or IT Manager may do it, a reason is
// mandatory, and the reason, who reverted it and when are kept as a comment on the movement (the audit trail).
const REVERT_API = `
args = frappe.form_dict
user = frappe.session.user
roles = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
can = user == "Administrator" or "System Manager" in roles or "Asset Manager" in roles or "IT Manager" in roles
if not can:
    frappe.throw("Only the Asset Manager or the IT Manager can revert a handover or return.")
name = args.get("name")
reason = (args.get("reason") or "").strip()
if not name:
    frappe.throw("Choose the asset movement to revert.")
if not reason:
    frappe.throw("Give the reason for reverting this movement. It is kept in the audit trail.")
mv = frappe.get_doc("Asset Movement", name)
if mv.docstatus != 1:
    frappe.throw("Only a submitted asset movement can be reverted.")
mv.cancel()
frappe.get_doc({"doctype": "Comment", "comment_type": "Info", "reference_doctype": "Asset Movement", "reference_name": name, "content": "Reverted by " + user + " on " + str(frappe.utils.nowdate()) + ": " + reason}).insert(ignore_permissions=True)
frappe.response["message"] = {"name": name, "status": "Reverted"}
`;

export const ASSET_SCRIPTS = [
  { name: "ETHX - Assets: own only", script_type: "Permission Query", reference_doctype: "Asset", script: MY_ASSETS_ONLY, what: "Employees see only the assets assigned to them" },
  { name: "ETHX - Asset code and serial required", script_type: "DocType Event", reference_doctype: "Asset", doctype_event: "Before Insert", script: ASSET_IDENTITY, what: "A new asset needs its asset code and manufacturer serial number" },
  { name: "ETHX - Revert asset movement", script_type: "API", api_method: "ethx_revert_asset_movement", script: REVERT_API, what: "Asset Manager or IT Manager reverts a handover or return, with a reason, kept in the audit trail" },
];
