// Employee profile records (installed from Admin › ERPNext Setup): family and dependants, education and previous
// employers, kept on the Employee record as tables so HR and the employee see the same thing.
//
// - Family & dependants: a custom table (ETHX Family Member) - name, relationship, date of birth, phone, occupation,
//   dependant and emergency contact flags.
// - Education: HRMS's own Employee Education table (school / university, qualification, level, year, result, subjects).
// - Previous employers: HRMS's own Employee External Work History table, plus From / To dates and a reason for leaving
//   so experience can be counted.
// Employees can't edit their Employee record directly, so ethx_my_records reads and saves only these three tables
// for the caller's own record; HR edits them on the Employee record.
export const FAMILY_MEMBER = "ETHX Family Member";
export const RELATIONSHIPS = ["Spouse", "Father", "Mother", "Son", "Daughter", "Brother", "Sister", "Guardian", "Other"];
export const EDUCATION_LEVELS = ["Under Graduate", "Graduate", "Post Graduate"];

const custom = (name, rest) => ({ name, module: "Custom", custom: 1, ...rest });

export const PROFILE_DOCTYPES = [
  {
    name: FAMILY_MEMBER,
    what: "Family members and dependants on an employee's record",
    doc: custom(FAMILY_MEMBER, {
      istable: 1,
      fields: [
        { fieldname: "member_name", label: "Name", fieldtype: "Data", reqd: 1, in_list_view: 1, columns: 2 },
        { fieldname: "relationship", label: "Relationship", fieldtype: "Select", options: ["", ...RELATIONSHIPS].join("\n"), reqd: 1, in_list_view: 1, columns: 2 },
        { fieldname: "date_of_birth", label: "Date of Birth", fieldtype: "Date", in_list_view: 1, columns: 2 },
        { fieldname: "phone", label: "Phone", fieldtype: "Data", in_list_view: 1, columns: 2 },
        { fieldname: "occupation", label: "Occupation", fieldtype: "Data" },
        { fieldname: "dependant", label: "Dependant", fieldtype: "Check", in_list_view: 1, columns: 1 },
        { fieldname: "emergency_contact", label: "Emergency Contact", fieldtype: "Check", in_list_view: 1, columns: 1 },
      ],
    }),
  },
];

export const PROFILE_FIELDS = [
  // Set by the employee's own "Confirm address" (ethx_confirm_address), never typed in.
  { dt: "Employee", fieldname: "custom_address_verified_on", label: "Address Confirmed On", fieldtype: "Date", read_only: 1, no_copy: 1, insert_after: "permanent_address", description: "When the employee last confirmed the address on their record" },
  { dt: "Employee", fieldname: "custom_family_members", label: "Family & Dependants", fieldtype: "Table", options: FAMILY_MEMBER, insert_after: "family_background" },
  // How the employee works; the office stays in Branch.
  { dt: "Employee", fieldname: "custom_work_mode", label: "Work Mode", fieldtype: "Select", options: "\nOnsite\nHybrid\nWork From Home", insert_after: "branch" },
  // Journey events HR adds by hand on the employee profile (JSON list of { id, date, kind, title, text }).
  { dt: "Employee", fieldname: "custom_journey_events", label: "Journey Events", fieldtype: "Long Text", hidden: 1, no_copy: 1, insert_after: "custom_family_members", description: "Managed from the HRMS 360 app" },
  { dt: "Employee External Work History", fieldname: "custom_from_date", label: "From Date", fieldtype: "Date", insert_after: "designation", in_list_view: 1 },
  { dt: "Employee External Work History", fieldname: "custom_to_date", label: "To Date", fieldtype: "Date", insert_after: "custom_from_date", in_list_view: 1 },
  { dt: "Employee External Work History", fieldname: "custom_reason_for_leaving", label: "Reason for Leaving", fieldtype: "Small Text", insert_after: "custom_to_date" },
];

// Read or save the caller's own family, education and previous employers. Save replaces one table with the rows sent.
const MY_RECORDS_API = `
emp_name = frappe.db.get_value("Employee", {"user_id": frappe.session.user}, "name")
if not emp_name:
    frappe.throw("No employee record is linked to your login.")
tables = {
    "custom_family_members": ["member_name", "relationship", "date_of_birth", "phone", "occupation", "dependant", "emergency_contact"],
    "education": ["school_univ", "qualification", "level", "year_of_passing", "class_per", "maj_opt_subj"],
    "external_work_history": ["company_name", "designation", "custom_from_date", "custom_to_date", "address", "contact", "total_experience", "custom_reason_for_leaving"],
}
meta = frappe.get_meta("Employee")
doc = frappe.get_doc("Employee", emp_name)
table = frappe.form_dict.get("table")
if table:
    if table not in tables or not meta.has_field(table):
        frappe.throw("This section isn't set up yet. It is added automatically the next time the Administrator signs in.")
    rows = frappe.parse_json(frappe.form_dict.get("rows") or "[]") or []
    today = frappe.utils.getdate(frappe.utils.nowdate())
    clean_rows = []
    for r in rows:
        row = {}
        for k in tables[table]:
            v = r.get(k)
            row[k] = v.strip() if isinstance(v, str) else v
        if table == "custom_family_members":
            if not row.get("member_name") or not row.get("relationship"):
                frappe.throw("Each family member needs a name and a relationship.")
            if row.get("date_of_birth") and frappe.utils.getdate(row["date_of_birth"]) > today:
                frappe.throw("A date of birth can't be in the future (" + row["member_name"] + ").")
            row["dependant"] = 1 if row.get("dependant") else 0
            row["emergency_contact"] = 1 if row.get("emergency_contact") else 0
        elif table == "education":
            if not row.get("qualification") or not row.get("school_univ"):
                frappe.throw("Each qualification needs its name and the school or university.")
            y = frappe.utils.cint(row.get("year_of_passing"))
            if y and (y < 1950 or y > today.year + 6):
                frappe.throw("Enter a valid year of passing for " + row["qualification"] + ".")
            row["year_of_passing"] = y or None
        else:
            if not row.get("company_name"):
                frappe.throw("Each previous employer needs a company name.")
            a = frappe.utils.getdate(row["custom_from_date"]) if row.get("custom_from_date") else None
            b = frappe.utils.getdate(row["custom_to_date"]) if row.get("custom_to_date") else None
            if a and b and a > b:
                frappe.throw("The From date must be before the To date (" + row["company_name"] + ").")
            if b and b > today:
                frappe.throw("The To date can't be in the future (" + row["company_name"] + ").")
        for k in list(row.keys()):
            if row[k] == "":
                row[k] = None
        clean_rows.append(row)
    doc.set(table, [])
    for row in clean_rows:
        doc.append(table, row)
    doc.flags.ignore_permissions = True
    doc.save()
    doc.add_comment("Info", "Updated their " + {"custom_family_members": "family details", "education": "education", "external_work_history": "previous employers"}[table] + " from the employee portal.")
    doc = frappe.get_doc("Employee", emp_name)
out = {"available": meta.has_field("custom_family_members")}
for t in tables:
    rows = []
    if meta.has_field(t):
        for r in doc.get(t) or []:
            item = {}
            for k in tables[t]:
                item[k] = r.get(k)
            rows.append(item)
    out[t] = rows
frappe.response["message"] = out
`;

// The employee confirms the address on their record is correct. Only their own record is touched, and only if an address exists.
const CONFIRM_ADDRESS_API = `
me = frappe.db.get_value("Employee", {"user_id": frappe.session.user}, ["name", "current_address", "permanent_address"], as_dict=True)
if not me:
    frappe.throw("No employee record is linked to your login.")
if not ((me.current_address or "").strip() or (me.permanent_address or "").strip()):
    frappe.throw("There is no address on your record yet. Add your current address first, then confirm it.")
today = frappe.utils.nowdate()
frappe.db.set_value("Employee", me.name, "custom_address_verified_on", today)
frappe.response["message"] = {"verified_on": str(today)}
`;

export const PROFILE_SCRIPTS = [
  { name: "ETHX - My profile records", script_type: "API", api_method: "ethx_my_records", script: MY_RECORDS_API, what: "Employees read and update their own family details, education and previous employers" },
  { name: "ETHX - Confirm my address", script_type: "API", api_method: "ethx_confirm_address", script: CONFIRM_ADDRESS_API, what: "Employees confirm the address on their record is correct (dated on their record)" },
];
