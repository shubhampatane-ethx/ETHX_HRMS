// ETHX KRA process (KRA_ETHX_all_Positions.xlsx, Sheet9: "Performance review sheet" for each grade band).
//
// - "ETHX KRA Template": the KRAs for a grade band, grouped under the five ETHX KPI areas, each with a weightage,
//   description, benchmark and default target. Two are seeded from the sheet (C1/C2 and A1/A2/A3).
// - "ETHX KRA Review": one employee's appraisal for a cycle: the template's KRAs, the manager's targets, the
//   employee's self appraisal, the manager's review, the scores, and the review sections of Sheet9 (strengths,
//   improvement areas, training needs, career goals, comments, performance improvement plan) plus the PA form's
//   org-level contribution, trainings, certifications and initiatives.
//
// Stages: Draft (manager sets targets) -> Self Appraisal (employee) -> Manager Review -> Completed -> Acknowledged.
// Scoring (server-side, on every save): % achieved = manager's achieved / target; rating 5 (>110%), 4 (>100%),
// 3 (100%), 2 (70-99%), 1 (<70%); weighted = weightage x rating; final rating = sum of weighted ratings.
export const KRA_TEMPLATE = "ETHX KRA Template";
export const KRA_TEMPLATE_ITEM = "ETHX KRA Template Item";
export const KRA_REVIEW = "ETHX KRA Review";
export const KRA_REVIEW_ITEM = "ETHX KRA Review Item";
export const KRA_STAGES = ["Draft", "Self Appraisal", "Manager Review", "Completed", "Acknowledged"];
// The KPI areas ETHX follows (Sheet9).
export const KRA_AREAS = ["Delivery & Process Excellence", "Competency Development", "Practice Contribution", "People Development", "HR Process Compliance"];

const perm = (role, write) => ({ role, read: 1, report: 1, ...(write ? { write: 1, create: 1, delete: 1 } : {}) });
const HR_PERMS = [perm("System Manager", true), perm("HR Manager", true), perm("HR User", true)];
const custom = (name, rest) => ({ name, module: "Custom", custom: 1, ...rest });

const ITEM_FIELDS = [
  { fieldname: "area", label: "KPI Area", fieldtype: "Data", in_list_view: 1, columns: 2 },
  { fieldname: "kra", label: "KRA", fieldtype: "Data", reqd: 1, in_list_view: 1, columns: 2 },
  { fieldname: "weight", label: "Weightage %", fieldtype: "Float", in_list_view: 1, columns: 1 },
  { fieldname: "not_applicable", label: "Not Applicable", fieldtype: "Check" },
  { fieldname: "description", label: "Description of KRA", fieldtype: "Small Text", in_list_view: 1, columns: 3 },
  { fieldname: "benchmark", label: "Benchmark", fieldtype: "Float", in_list_view: 1, columns: 1 },
  { fieldname: "target", label: "Target", fieldtype: "Float", in_list_view: 1, columns: 1 },
];

export const KRA_DOCTYPES = [
  { name: KRA_TEMPLATE_ITEM, what: "KRA rows of a template", doc: custom(KRA_TEMPLATE_ITEM, { istable: 1, fields: ITEM_FIELDS }) },
  {
    name: KRA_TEMPLATE,
    what: "KRA templates per grade band",
    doc: custom(KRA_TEMPLATE, {
      autoname: "field:template_name",
      naming_rule: "By fieldname",
      track_changes: 1,
      fields: [
        { fieldname: "template_name", label: "Template Name", fieldtype: "Data", reqd: 1, unique: 1, in_list_view: 1 },
        { fieldname: "grades", label: "Grades", fieldtype: "Data", in_list_view: 1, description: "Comma separated, e.g. A1, A2, A3" },
        { fieldname: "disabled", label: "Disabled", fieldtype: "Check" },
        { fieldname: "notes", label: "Notes", fieldtype: "Small Text" },
        { fieldname: "items", label: "KRAs", fieldtype: "Table", options: KRA_TEMPLATE_ITEM },
      ],
      permissions: [...HR_PERMS, perm("Employee")],
    }),
    seed: [],
  },
  {
    name: KRA_REVIEW_ITEM,
    what: "KRA rows of a review",
    doc: custom(KRA_REVIEW_ITEM, {
      istable: 1,
      fields: [
        ...ITEM_FIELDS,
        { fieldname: "specific_kra", label: "Specific KRA Description (By Manager)", fieldtype: "Small Text" },
        { fieldname: "self_remarks", label: "Employee Remarks", fieldtype: "Small Text" },
        { fieldname: "self_achieved", label: "Target Achieved (Self)", fieldtype: "Float" },
        { fieldname: "manager_remarks", label: "Manager Remarks", fieldtype: "Small Text" },
        { fieldname: "manager_achieved", label: "Target Achieved (Manager)", fieldtype: "Float" },
        { fieldname: "pct_achieved", label: "% Achieved", fieldtype: "Float", read_only: 1 },
        { fieldname: "rating", label: "Rating", fieldtype: "Int", read_only: 1 },
        { fieldname: "weighted", label: "Weighted Rating", fieldtype: "Float", precision: "2", read_only: 1 },
      ],
    }),
  },
  {
    name: KRA_REVIEW,
    what: "Employees' KRA reviews (self appraisal and manager review)",
    doc: custom(KRA_REVIEW, {
      autoname: "format:KRA-{cycle_name}-{employee}",
      naming_rule: "Expression",
      title_field: "employee_name",
      track_changes: 1,
      fields: [
        { fieldname: "employee", label: "Employee", fieldtype: "Link", options: "Employee", reqd: 1, in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "employee_name", label: "Employee Name", fieldtype: "Data", fetch_from: "employee.employee_name", read_only: 1, in_list_view: 1 },
        { fieldname: "designation", label: "Designation", fieldtype: "Data", fetch_from: "employee.designation", read_only: 1 },
        { fieldname: "grade", label: "Grade", fieldtype: "Data" },
        { fieldname: "company", label: "Company", fieldtype: "Link", options: "Company", fetch_from: "employee.company", read_only: 1 },
        { fieldname: "manager", label: "People Manager", fieldtype: "Link", options: "Employee" },
        { fieldname: "manager_user", label: "Manager Login", fieldtype: "Data", read_only: 1 },
        { fieldname: "cycle_name", label: "Cycle", fieldtype: "Data", reqd: 1, in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "period_start", label: "Period From", fieldtype: "Date" },
        { fieldname: "period_end", label: "Period To", fieldtype: "Date" },
        { fieldname: "template", label: "Template", fieldtype: "Link", options: KRA_TEMPLATE },
        { fieldname: "status", label: "Stage", fieldtype: "Select", options: KRA_STAGES.join("\n"), default: "Draft", in_list_view: 1, in_standard_filter: 1 },
        { fieldname: "items", label: "KRAs", fieldtype: "Table", options: KRA_REVIEW_ITEM },
        { fieldname: "final_score", label: "Final Rating", fieldtype: "Float", precision: "2", read_only: 1, in_list_view: 1 },
        { fieldname: "rating_label", label: "Rating", fieldtype: "Data", read_only: 1 },
        { fieldname: "org_contribution", label: "Org-Level Contribution (Projects, Internal Projects)", fieldtype: "Small Text" },
        { fieldname: "trainings", label: "Trainings", fieldtype: "Small Text" },
        { fieldname: "certifications", label: "Certifications", fieldtype: "Small Text" },
        { fieldname: "initiatives", label: "Initiatives", fieldtype: "Small Text" },
        { fieldname: "strengths", label: "Strengths and Contributions", fieldtype: "Small Text" },
        { fieldname: "improvement_areas", label: "Areas for Improvement", fieldtype: "Small Text" },
        { fieldname: "training_needs", label: "Training and Development Needs", fieldtype: "Small Text" },
        { fieldname: "career_goals", label: "Career Development and Goals", fieldtype: "Small Text" },
        { fieldname: "manager_comments", label: "Manager's Comments", fieldtype: "Small Text" },
        { fieldname: "employee_comments", label: "Employee's Comments", fieldtype: "Small Text" },
        { fieldname: "pip_required", label: "Performance Improvement Plan Needed", fieldtype: "Check" },
        { fieldname: "pip_plan", label: "Improvement Plan", fieldtype: "Small Text" },
        { fieldname: "self_submitted_on", label: "Self Appraisal Submitted", fieldtype: "Datetime", read_only: 1 },
        { fieldname: "reviewed_on", label: "Reviewed On", fieldtype: "Datetime", read_only: 1 },
        { fieldname: "acknowledged_on", label: "Acknowledged On", fieldtype: "Datetime", read_only: 1 },
      ],
      permissions: HR_PERMS,
    }),
  },
];

/* ---- the two templates on Sheet9 ---- */
const row = (area, kra, weight, description, benchmark, target, na = 0) => ({ area, kra, weight, description, benchmark, target, not_applicable: na });
const CS = "1. Client extremely satisfied: CS > 100%\n2. No escalations, client satisfied: CS = 100%\n3. Max 2 escalations, but managed own, client satisfied: CS = 100%\n4. Even with 1 escalation, cannot manage on his own: CS < 100%\n5. No escalations, but client not satisfied: CS < 100%";
const HRC = "1. Timely submission of timesheets\n2. Following professional etiquettes (dress code, ID card, overall behaviour)\n3. Adherence to HR policies";
const [D, C, P, PD, H] = KRA_AREAS;
export const KRA_SEED_TEMPLATES = [
  {
    template_name: "Grade C1, C2",
    grades: "C1, C1.1, C1.2, C2, C2.1, C2.2",
    notes: "Performance review sheet for Grade C1, C2 (KRA sheet, Sheet9)",
    items: [
      row(D, "Delivery - On Time", 16, "Adherence based on Plan vs. Actual variance", 100, 100),
      row(D, "Delivery - On Budget", 0, "Adherence based on Plan vs. Actual variance", 100, 100, 1),
      row(D, "Delivery - Quality", 16, "Quality of deliverables", 100, 100),
      row(D, "Client Satisfaction (CS)", 8, CS, 100, 100),
      row(C, "Learning / Trainings Obtained", 8.75, "Learning / trainings obtained in new technologies, certifications - min 4", 4, 4),
      row(C, "Contribution to Knowledge Management", 8.75, "Conduct trainings or knowledge sharing sessions - min 4", 4, 4),
      row(C, "Publish Blogs", 2.5, "Minimum 2 blogs / year", 2, 2),
      row(C, "Publish White Papers in Famous Journals", 5, "Minimum 2 white papers / year", 2, 2),
      row(P, "Presales Activities", 5, "Proposal development, presentations, meetings, other pre-sales activities - number of instances / bids supported etc.", 2, 2),
      row(P, "Recruitment, Special Initiatives, Team Collaboration", 5, "Contribution in recruitment, participation in special initiatives, help given to other project teams etc.", 4, 4),
      row(PD, "Conduct Performance Reviews, Mentor Direct Reports", 7.5, "KRA setting, performance reviews, year end appraisal; mentoring, coaching, overall people management", 100, 100),
      row(PD, "Learning & Development", 7.5, "Team learning achieved vs. target score; completion of learning plans of direct reports, participating and conducting team training", 100, 100),
      row(H, "HR Process Compliance", 10, HRC, 100, 100),
    ],
  },
  {
    template_name: "Grade A1, A2, A3",
    grades: "A0, A1, A2, A3",
    notes: "Performance review sheet for Grade A1, A2 & A3 (KRA sheet, Sheet9)",
    items: [
      row(D, "Delivery - On Time", 32, "Adherence based on Plan vs. Actual variance", 100, 100),
      row(D, "Delivery - On Budget", 0, "Adherence based on Plan vs. Actual variance", 100, 100, 1),
      row(D, "Delivery - Quality", 32, "Quality of deliverables", 100, 100),
      row(D, "Client Satisfaction (CS)", 16, CS, 100, 100),
      row(C, "Learning / Trainings Obtained", 11.25, "Learning / trainings obtained in new technologies, certifications - min 4", 4, 4),
      row(C, "Contribution to Knowledge Management", 3.75, "Conduct trainings or knowledge sharing sessions - min 4", 4, 4),
      row(H, "HR Process Compliance", 5, HRC, 100, 100),
    ],
  },
];
KRA_DOCTYPES.find((d) => d.name === KRA_TEMPLATE).seed = KRA_SEED_TEMPLATES;

/* ---- scoring, on every save of a review ---- */
const SCORING = `
total = 0.0
weights = 0.0
for r in doc.items:
    if r.not_applicable or not r.weight:
        r.pct_achieved = 0
        r.rating = 0
        r.weighted = 0
        continue
    target = frappe.utils.flt(r.target)
    pct = (frappe.utils.flt(r.manager_achieved) / target * 100.0) if target > 0 else 0
    rating = 1
    if pct > 110:
        rating = 5
    elif pct > 100:
        rating = 4
    elif pct >= 100:
        rating = 3
    elif pct >= 70:
        rating = 2
    r.pct_achieved = round(pct, 1)
    r.rating = rating
    r.weighted = round(frappe.utils.flt(r.weight) / 100.0 * rating, 2)
    total += frappe.utils.flt(r.weight) / 100.0 * rating
    weights += frappe.utils.flt(r.weight)
final = round(total * 100.0 / weights, 2) if weights > 0 else 0
doc.final_score = final
labels = {5: "Exceeded All Expectations", 4: "Exceeded Some Expectations", 3: "Met All Expectations", 2: "Met Some Expectations", 1: "Below Expectations"}
band = int(final + 0.5) if final else 0
doc.rating_label = labels.get(max(1, min(5, band)), "") if final else ""
`;

/* ---- employee / manager API: who may change what, at which stage ---- */
const HR_CHECK = `
user = frappe.session.user
held = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
is_hr = user == "Administrator" or "System Manager" in held or "HR Manager" in held or "HR User" in held
`;

// The signed-in person's own reviews and the ones they review as people manager.
const MINE_API = `${HR_CHECK.trim()}
me = frappe.db.get_value("Employee", {"user_id": user, "status": "Active"}, "name")
names = []
if me:
    for n in frappe.get_all("${KRA_REVIEW}", filters={"employee": me}, pluck="name"):
        names.append(n)
for n in frappe.get_all("${KRA_REVIEW}", filters={"manager_user": user}, pluck="name"):
    if n not in names:
        names.append(n)
out = []
for n in names:
    d = frappe.get_doc("${KRA_REVIEW}", n)
    row = d.as_dict()
    row["role"] = "employee" if d.employee == me else "manager"
    out.append(row)
frappe.response["message"] = out
`;

const EMP_ITEM = ["self_remarks", "self_achieved"];
const MGR_TARGET_ITEM = ["target", "specific_kra"];
const MGR_REVIEW_ITEM = ["manager_remarks", "manager_achieved"];
const EMP_FIELDS = ["org_contribution", "trainings", "certifications", "initiatives", "career_goals", "training_needs"];
const MGR_FIELDS = ["strengths", "improvement_areas", "training_needs", "career_goals", "manager_comments", "pip_required", "pip_plan"];
const py = (list) => JSON.stringify(list);

const SAVE_API = `${HR_CHECK.trim()}
args = frappe.form_dict
doc = frappe.get_doc("${KRA_REVIEW}", args.get("review"))
action = args.get("action") or "save"
data = json.loads(args.get("data") or "{}")
me = frappe.db.get_value("Employee", {"user_id": user, "status": "Active"}, "name")
is_emp = bool(me) and doc.employee == me
is_mgr = bool(doc.manager_user) and doc.manager_user == user
stage = doc.status
item_fields = []
fields = []
if is_mgr and stage == "Draft":
    item_fields = ${py(MGR_TARGET_ITEM)}
elif is_emp and stage == "Self Appraisal":
    item_fields = ${py(EMP_ITEM)}
    fields = ${py(EMP_FIELDS)}
elif is_mgr and stage == "Manager Review":
    item_fields = ${py(MGR_REVIEW_ITEM)}
    fields = ${py(MGR_FIELDS)}
elif is_emp and stage == "Completed":
    fields = ["employee_comments"]
elif not is_hr:
    frappe.throw("This review isn't waiting for you right now (stage: " + stage + ").")
if is_hr and not (is_emp or is_mgr):
    frappe.throw("HR changes reviews from HR › Performance.")
rows = {}
for r in data.get("items") or []:
    rows[r.get("name")] = r
for r in doc.items:
    got = rows.get(r.name)
    if got:
        for f in item_fields:
            if f in got:
                r.set(f, got.get(f))
for f in fields:
    if f in data:
        doc.set(f, data.get(f))
now = frappe.utils.now_datetime()
if action == "submit":
    if is_mgr and stage == "Draft":
        doc.status = "Self Appraisal"
    elif is_emp and stage == "Self Appraisal":
        doc.status = "Manager Review"
        doc.self_submitted_on = now
    elif is_mgr and stage == "Manager Review":
        doc.status = "Completed"
        doc.reviewed_on = now
    elif is_emp and stage == "Completed":
        doc.status = "Acknowledged"
        doc.acknowledged_on = now
elif action == "return":
    if not (is_mgr and stage == "Manager Review"):
        frappe.throw("Only the manager can send a review back, during the manager review.")
    doc.status = "Self Appraisal"
doc.flags.ignore_permissions = True
doc.save()
frappe.response["message"] = {"status": doc.status, "final_score": doc.final_score}
`;

export const KRA_SCRIPTS = [
  { name: "ETHX - KRA scoring", script_type: "DocType Event", reference_doctype: KRA_REVIEW, doctype_event: "Before Save", script: SCORING, what: "KRA reviews: % achieved, rating, weighted rating and final rating are worked out on every save" },
  { name: "ETHX - My KRA reviews", script_type: "API", api_method: "ethx_kra_mine", script: MINE_API, what: "Employees see their own KRA reviews; managers see the reviews of their reports" },
  { name: "ETHX - Save KRA review", script_type: "API", api_method: "ethx_kra_save", script: SAVE_API, what: "Employees fill their self appraisal and managers their targets and review, each only at their stage" },
];
