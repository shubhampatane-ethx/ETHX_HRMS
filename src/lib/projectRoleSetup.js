// Project-based roles (installed from Admin › ERPNext Setup). Any employee can hold any role on a project:
//  - "ETHX Project Role" is the list of roles the company uses (Project Manager, Tech Lead, Developer...);
//  - a role marked "Manages the project" makes its holder the manager of that one project
//    (Project.custom_project_manager, which already decides who approves the project's timesheets);
//  - being a manager of a project gives the ERPNext "Projects Manager" role (needed for the workspace), and losing the
//    last project takes it away again, unless the Administrator gave that role directly;
//  - someone who is a manager only through their projects sees and changes only those projects and their assignments.
//
// RestrictedPython notes: no frappe.get_roles - roles are read from Has Role.

export const PROJECT_ROLE_DOCTYPE = "ETHX Project Role";

const perm = (role, write) => ({ role, read: 1, ...(write ? { write: 1, create: 1, delete: 1 } : {}) });

export const PROJECT_ROLE_DOCTYPES = [
  {
    name: PROJECT_ROLE_DOCTYPE,
    what: "List of roles employees can hold on a project",
    doc: {
      name: PROJECT_ROLE_DOCTYPE,
      module: "Custom",
      custom: 1,
      autoname: "field:role_name",
      naming_rule: "By fieldname",
      title_field: "role_name",
      track_changes: 1,
      fields: [
        { fieldname: "role_name", label: "Role Name", fieldtype: "Data", reqd: 1, unique: 1, in_list_view: 1 },
        { fieldname: "manages_project", label: "Manages the Project", fieldtype: "Check", in_list_view: 1, description: "The holder becomes the manager of that project: assigns its team and approves its timesheets" },
        { fieldname: "disabled", label: "Disabled", fieldtype: "Check", in_list_view: 1 },
        { fieldname: "description", label: "Description", fieldtype: "Small Text" },
      ],
      permissions: [perm("System Manager", true), perm("HR Manager", true), perm("HR User", true), perm("Projects Manager"), perm("Employee")],
    },
    seed: [
      { role_name: "Project Manager", manages_project: 1, description: "Runs the project: assigns its team and approves its timesheets" },
      ...["Tech Lead", "Senior Developer", "Developer", "Designer", "QA / Tester", "Business Analyst", "DevOps", "Support", "Project Coordinator"].map((role_name) => ({ role_name, manages_project: 0 })),
    ],
  },
];

/** A project's lifecycle stage (lib/projectLifecycle.js). Changes are kept in the project's version history. */
export const PROJECT_STAGES = ["Planning", "In Progress", "Testing", "Bug Fixing & Add-ons", "Delivered", "Closed", "On Hold", "Cancelled"];
// Every task has a type; the project's progress is weighted 70 / 20 / 10 across them (see projectLifecycle.js).
export const TASK_TYPES = ["Development", "Testing", "Bug Fixing & Add-ons"];
export const PROJECT_ROLE_FIELDS = [
  { dt: "Project", fieldname: "custom_stage", label: "Stage", fieldtype: "Select", options: PROJECT_STAGES.join("\n"), default: "Planning", in_list_view: 1, in_standard_filter: 1, insert_after: "status" },
  { dt: "Task", fieldname: "custom_task_type", label: "Task Type", fieldtype: "Select", options: TASK_TYPES.join("\n"), default: "Development", in_list_view: 1, insert_after: "subject" },
  { dt: "User", fieldname: "custom_pm_by_project", label: "Project Manager Through Projects", fieldtype: "Check", hidden: 1, read_only: 1, no_copy: 1, insert_after: "enabled" },
];

export const PROJECT_ROLE_TRACK = ["Project"];

const SEE_ALL = `
held = frappe.get_all("Has Role", filters={"parent": user, "parenttype": "User"}, pluck="role")
sees_all = user == "Administrator" or "System Manager" in held or "HR Manager" in held or "HR User" in held
`;

// Python: the projects this user manages, and the two ways a task shows it is theirs. (str.format isn't allowed in the sandbox.)
const SCOPE = `
    u = frappe.db.escape(user)
    a = frappe.db.escape('%"' + user + '"%')
    b = frappe.db.escape("%Assignee: " + user + "%")
    managed = "SELECT \`name\` FROM \`tabProject\` WHERE \`custom_project_manager\` = " + u + " OR FIND_IN_SET(" + u + ", IFNULL(\`custom_other_managers\`, '')) OR ((\`custom_project_manager\` IS NULL OR \`custom_project_manager\` = '') AND \`owner\` = " + u + ")"
`;

// Only people with the Projects Manager role are limited: plain employees keep what the Employee role gives them.
const PROJECT_QUERY = `${SEE_ALL.trim()}
if "Projects Manager" in held and not sees_all:${SCOPE.trimEnd()}
    conditions = "\`tabProject\`.\`name\` IN (" + managed + ") OR \`tabProject\`.\`name\` IN (SELECT \`project\` FROM \`tabTask\` WHERE \`_assign\` LIKE " + a + " OR \`description\` LIKE " + b + ")"
elif "Contractor" in held and not sees_all:${SCOPE.trimEnd()}
    conditions = "\`tabProject\`.\`name\` IN (SELECT \`project\` FROM \`tabTask\` WHERE \`_assign\` LIKE " + a + " OR \`description\` LIKE " + b + ")"
`;

const TASK_QUERY = `${SEE_ALL.trim()}
if "Projects Manager" in held and not sees_all:${SCOPE.trimEnd()}
    conditions = "\`tabTask\`.\`project\` IN (" + managed + ") OR \`tabTask\`.\`_assign\` LIKE " + a + " OR \`tabTask\`.\`description\` LIKE " + b
elif "Contractor" in held and not sees_all:${SCOPE.trimEnd()}
    conditions = "\`tabTask\`.\`_assign\` LIKE " + a + " OR \`tabTask\`.\`description\` LIKE " + b
`;

// Timesheets also save tasks (hours, status "Working"), so only real changes to an assignment are checked.
const ASSIGNMENT_GUARD = `
if doc.project and "[ETHX Assignment]" in (doc.description or ""):
    changed = doc.is_new() or doc.has_value_changed("description") or doc.has_value_changed("project") or doc.has_value_changed("exp_end_date") or doc.has_value_changed("exp_start_date")
    if not changed and doc.status in ("Completed", "Cancelled") and doc.has_value_changed("status"):
        changed = True
    if changed:
        user = frappe.session.user
${SEE_ALL.trim().split("\n").map((l) => `        ${l}`).join("\n")}
        if not sees_all:
            row = frappe.db.get_value("Project", doc.project, ["custom_project_manager", "owner", "custom_other_managers"], as_dict=True)
            if not row or ((row.custom_project_manager or row.owner) != user and user not in (row.custom_other_managers or "").split(",")):
                frappe.throw("Only the manager of this project, HR or the Administrator can change its team.")
    # Nobody can be put on a project before they join.
    if doc.exp_start_date and (doc.is_new() or doc.has_value_changed("exp_start_date") or doc.has_value_changed("description")):
        text = doc.description or ""
        who = ""
        i = text.find("Assignee:")
        if i >= 0:
            who = text[i + 9:].split("\\n")[0].split("<")[0].strip()
        if who:
            if "@" in who:
                doj = frappe.db.get_value("Employee", {"user_id": who, "status": "Active"}, "date_of_joining") or frappe.db.get_value("Employee", {"user_id": who}, "date_of_joining")
            else:
                doj = frappe.db.get_value("Employee", who, "date_of_joining")
            if doj and frappe.utils.getdate(doc.exp_start_date) < frappe.utils.getdate(doj):
                frappe.throw("This person joins on " + frappe.utils.formatdate(doj) + ". An assignment can't start before their date of joining.")
`;

// Who manages a project: Project.custom_project_manager (the main one) plus custom_other_managers (comma-separated
// logins). Pass "managers" (JSON list, the main one first) to set them all, "add" / "remove" for one person, or "user"
// to replace the main one (empty = remove the main one; the next one takes over). Managing a project gives the
// Projects Manager role; losing the last project takes it away again, unless the Administrator gave it directly.
const SET_MANAGER_API = `
user = frappe.session.user
${SEE_ALL.trim()}
args = frappe.form_dict
project = args.get("project")
if not project:
    frappe.throw("Project not found.")
row = frappe.db.get_value("Project", project, ["custom_project_manager", "owner", "custom_other_managers"], as_dict=True)
if not row:
    frappe.throw("Project not found.")
others = [x.strip() for x in (row.custom_other_managers or "").split(",") if x.strip()]
current = []
if row.custom_project_manager:
    current.append(row.custom_project_manager)
for x in others:
    if x not in current:
        current.append(x)
if not sees_all and user not in current and not (not current and row.owner == user):
    frappe.throw("Only a manager of this project, HR or the Administrator can change who manages it.")
if args.get("managers") is not None:
    wanted = frappe.parse_json(args.get("managers") or "[]") or []
elif args.get("add"):
    wanted = current + [args.get("add").strip()]
elif args.get("remove"):
    gone = args.get("remove").strip()
    wanted = []
    for x in current:
        if x != gone:
            wanted.append(x)
else:
    new = (args.get("user") or "").strip()
    wanted = [new] if new else []
    for x in current[1:]:
        if x != new:
            wanted.append(x)
clean = []
for x in wanted:
    x = (x or "").strip()
    if x and x not in clean:
        if not frappe.db.get_value("User", {"name": x, "enabled": 1}, "name"):
            frappe.throw("The login " + x + " doesn't exist or is disabled.")
        clean.append(x)
frappe.db.set_value("Project", project, {"custom_project_manager": clean[0] if clean else None, "custom_other_managers": ",".join(clean[1:]) or None})
granted = []
for x in clean:
    if x in current:
        continue
    x_roles = frappe.get_all("Has Role", filters={"parent": x, "parenttype": "User"}, pluck="role")
    if "Projects Manager" not in x_roles:
        u = frappe.get_doc("User", x)
        u.append("roles", {"role": "Projects Manager"})
        u.flags.ignore_permissions = True
        u.save()
        frappe.db.set_value("User", x, "custom_pm_by_project", 1)
        granted.append(x)
        # ERPNext limits employee logins to their own Employee record; a manager has to see who they can assign.
        for up in frappe.get_all("User Permission", filters={"user": x, "allow": "Employee"}, pluck="name"):
            frappe.delete_doc("User Permission", up, ignore_permissions=True)
revoked = []
for x in current:
    if x in clean or not frappe.db.get_value("User", x, "custom_pm_by_project"):
        continue
    still = frappe.db.count("Project", {"custom_project_manager": x})
    if not still:
        for p in frappe.get_all("Project", filters={"custom_other_managers": ["like", "%" + x + "%"]}, fields=["custom_other_managers"]):
            if x in (p.custom_other_managers or "").split(","):
                still = 1
    if not still:
        u = frappe.get_doc("User", x)
        u.roles = [r for r in u.roles if r.role != "Projects Manager"]
        u.flags.ignore_permissions = True
        u.save()
        frappe.db.set_value("User", x, "custom_pm_by_project", 0)
        revoked.append(x)
        emp = frappe.db.get_value("Employee", {"user_id": x}, "name")
        if emp:
            frappe.get_doc({"doctype": "User Permission", "user": x, "allow": "Employee", "for_value": emp, "apply_to_all_doctypes": 1}).insert(ignore_permissions=True)
if clean != current:
    frappe.get_doc({"doctype": "Comment", "comment_type": "Info", "reference_doctype": "Project", "reference_name": project, "content": "Project managers changed from " + (", ".join(current) or "none") + " to " + (", ".join(clean) or "none") + " by " + user}).insert(ignore_permissions=True)
frappe.response["message"] = {"manager": clean[0] if clean else "", "managers": clean, "granted": granted, "revoked": revoked}
`;

// The live projects the signed-in person manages or works on, with who is on each: name, role and dates.
// Hours and notes aren't returned: teammates don't need them, and the manager has them under Assignments.
const MY_PROJECT_TEAMS_API = `
user = frappe.session.user
fields = ["name", "project_name", "status", "custom_project_manager", "owner", "custom_other_managers"]
found = {}
for p in frappe.get_all("Project", filters={"custom_project_manager": user}, fields=fields):
    found[p.name] = p
for p in frappe.get_all("Project", filters={"custom_other_managers": ["like", "%" + user + "%"]}, fields=fields):
    if user in (p.custom_other_managers or "").split(","):
        found[p.name] = p
for p in frappe.get_all("Project", filters={"owner": user, "custom_project_manager": ["is", "not set"]}, fields=fields):
    found[p.name] = p
mine = frappe.get_all("ToDo", filters={"reference_type": "Task", "allocated_to": user, "status": "Open"}, pluck="reference_name")
if mine:
    ids = frappe.get_all("Task", filters={"name": ["in", mine], "status": ["not in", ["Completed", "Cancelled"]]}, pluck="project")
    if ids:
        for p in frappe.get_all("Project", filters={"name": ["in", ids]}, fields=fields):
            found[p.name] = p
emp_fields = ["name", "employee_name", "designation", "user_id", "custom_is_contractor"]
out = []
for pname in found:
    p = found[pname]
    if p.status in ("Completed", "Cancelled"):
        continue
    manager = p.custom_project_manager or p.owner
    co = [x for x in (p.custom_other_managers or "").split(",") if x]
    members = []
    seen = []
    tasks = frappe.get_all("Task", filters={"project": pname, "status": ["not in", ["Completed", "Cancelled"]], "description": ["like", "%[ETHX Assignment]%"]}, fields=["name", "description", "exp_start_date", "exp_end_date"], order_by="exp_start_date asc")
    for t in tasks:
        text = t.description or ""
        for tag in ["<br>", "<br/>", "<br />", "</p>", "</div>", "</li>"]:
            text = text.replace(tag, "\\n")
        role = ""
        for line in frappe.utils.strip_html(text).split("\\n"):
            if line.strip().startswith("Role:"):
                role = line.strip()[5:].strip()
        for email in frappe.get_all("ToDo", filters={"reference_type": "Task", "reference_name": t.name, "status": "Open"}, pluck="allocated_to"):
            e = frappe.db.get_value("Employee", {"user_id": email}, emp_fields, as_dict=True)
            seen.append(email)
            members.append({"key": t.name + email, "name": e.employee_name if e else email, "designation": e.designation if e else "", "role": role, "start": str(t.exp_start_date or ""), "eta": str(t.exp_end_date or ""), "is_manager": email == manager or email in co, "is_contractor": bool(e and e.custom_is_contractor)})
    if manager and manager != "Administrator" and manager not in seen:
        e = frappe.db.get_value("Employee", {"user_id": manager}, emp_fields, as_dict=True)
        members.insert(0, {"key": manager, "name": e.employee_name if e else manager, "designation": e.designation if e else "", "role": "Project Manager", "start": "", "eta": "", "is_manager": True, "is_contractor": False})
    out.append({"project": pname, "label": p.project_name or pname, "can_manage": manager == user or user in co, "members": members})
frappe.response["message"] = out
`;

// Everything that happened to a project: its version history (stage, status, dates, manager, progress) and its
// comments (stage notes, manager handovers). Version isn't readable by project managers, so it's read here, for
// people who may see the project: HR, the Administrator, its manager, or someone working on it.
const PROJECT_TIMELINE_API = `
user = frappe.session.user
${SEE_ALL.trim()}
project = frappe.form_dict.get("project")
row = frappe.db.get_value("Project", project, ["name", "custom_project_manager", "owner", "creation", "custom_other_managers"], as_dict=True) if project else None
if not row:
    frappe.throw("Project not found.")
allowed = sees_all or (row.custom_project_manager or row.owner) == user or user in (row.custom_other_managers or "").split(",")
if not allowed:
    tasks = frappe.get_all("Task", filters={"project": project}, pluck="name")
    allowed = bool(tasks) and frappe.db.count("ToDo", {"reference_type": "Task", "reference_name": ["in", tasks], "allocated_to": user}) > 0
if not allowed:
    frappe.throw("You can't see this project's history.")
versions = frappe.get_all("Version", filters={"ref_doctype": "Project", "docname": project}, fields=["owner", "creation", "data"], order_by="creation asc", limit_page_length=500)
comments = frappe.get_all("Comment", filters={"reference_doctype": "Project", "reference_name": project, "comment_type": ["in", ["Comment", "Info"]]}, fields=["owner", "creation", "content", "comment_type"], order_by="creation asc", limit_page_length=500)
people = list(set([v.owner for v in versions] + [c.owner for c in comments] + [row.owner]))
names = {}
for u in frappe.get_all("User", filters={"name": ["in", people]}, fields=["name", "full_name"]):
    names[u.name] = u.full_name or u.name
frappe.response["message"] = {"created": row.creation, "created_by": row.owner, "versions": versions, "comments": comments, "names": names}
`;

// HR has full access to projects, so both HR roles get the project doctypes in ERPNext too.
const PROJECT_DOCTYPE_PERMS = [
  ["Project", ["read", "write", "create", "delete", "report", "export"]],
  ["Task", ["read", "write", "create", "delete", "report", "export"]],
  ["Timesheet", ["read", "write", "create", "delete", "submit", "cancel", "report", "export"]],
  ["Activity Type", ["read", "write", "create", "report"]],
];
export const PROJECT_HR_PERMS = ["HR Manager", "HR User"].flatMap((role) => PROJECT_DOCTYPE_PERMS.map(([doctype, perms]) => ({ doctype, role, permlevel: 0, perms, what: `${role} gets full access to ${doctype}` })));

// Projects start on a weekday (Monday to Friday): a new or changed start date on a weekend is refused.
const PROJECT_MONDAY_START = `
if doc.expected_start_date and (doc.is_new() or doc.has_value_changed("expected_start_date")):
    if frappe.utils.getdate(doc.expected_start_date).weekday() >= 5:
        frappe.throw("A project can't start on a Saturday or Sunday.")
`;

export const PROJECT_ROLE_SCRIPTS = [
  { name: "ETHX - Project starts on Monday", script_type: "DocType Event", reference_doctype: "Project", doctype_event: "Before Save", script: PROJECT_MONDAY_START, what: "A project's start date must be a Monday" },
  { name: "ETHX - Project timeline", script_type: "API", api_method: "ethx_project_timeline", script: PROJECT_TIMELINE_API, what: "A project's history: stage, status, dates, manager and notes, for the people who may see it" },
  { name: "ETHX - My project teams", script_type: "API", api_method: "ethx_my_project_teams", script: MY_PROJECT_TEAMS_API, what: "My Team shows the team of each project you manage or work on" },
  { name: "ETHX - Set project manager", script_type: "API", api_method: "ethx_set_project_manager", script: SET_MANAGER_API, what: "Any employee can be made manager of a project, with access to that project only" },
  { name: "ETHX - Projects: own only", script_type: "Permission Query", reference_doctype: "Project", script: PROJECT_QUERY, what: "Project managers see only their own projects" },
  { name: "ETHX - Tasks: own projects only", script_type: "Permission Query", reference_doctype: "Task", script: TASK_QUERY, what: "Project managers see tasks of their own projects and their own tasks" },
  { name: "ETHX - Assignment guard", script_type: "DocType Event", reference_doctype: "Task", doctype_event: "Before Validate", script: ASSIGNMENT_GUARD, what: "Only a project's manager, HR or the Administrator change its team, and nobody is assigned before their date of joining" },
];
