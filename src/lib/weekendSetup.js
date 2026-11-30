// Weekends (Saturday and Sunday) are off: nothing is scheduled or recorded on them except timesheets. The forms check
// this too (lib/employeePortal.js > isWeekendDay); these rules make the server refuse it whichever way a record comes in.
// Employees' date of joining (peopleSetup.js) and a project's Monday start (projectRoleSetup.js) have their own rules.

const WEEKEND = "weekday() >= 5";

// A changed (or new) date on a weekend is refused; older records keep theirs while other fields change.
const dateRule = (field, what) => `
if doc.get("${field}") and (doc.is_new() or doc.has_value_changed("${field}")):
    if frappe.utils.getdate(doc.get("${field}")).${WEEKEND}:
        frappe.throw("${what} can't be on a Saturday or Sunday. Only timesheets are filled in at weekends.")
`;

const INTERVIEW = dateRule("scheduled_on", "An interview");

const JOB_OFFER = `
if frappe.get_meta("Job Offer").has_field("custom_joining_date"):
${dateRule("custom_joining_date", "The joining date").trim().split("\n").map((l) => `    ${l}`).join("\n")}
`;

const ONBOARDING = `${dateRule("date_of_joining", "The joining date")}${dateRule("boarding_begins_on", "Onboarding")}`;

// Project assignments (Tasks marked by the app) can't start on a weekend.
const ASSIGNMENT = `
if "[ETHX Assignment]" in (doc.description or ""):
${dateRule("exp_start_date", "An assignment's start date").trim().split("\n").map((l) => `    ${l}`).join("\n")}
`;

const TRAINING = `
if doc.start_time and (doc.is_new() or doc.has_value_changed("start_time")):
    if frappe.utils.getdate(doc.start_time).${WEEKEND}:
        frappe.throw("A training event can't be on a Saturday or Sunday. Only timesheets are filled in at weekends.")
`;

// Attendance marked by a person on a weekend is refused. Background jobs (auto attendance from punches) run as the
// Administrator and are left alone, as are records an approved attendance request creates.
const ATTENDANCE = `
if doc.is_new() and doc.attendance_date and frappe.session.user != "Administrator" and not doc.get("attendance_request"):
    if frappe.utils.getdate(doc.attendance_date).${WEEKEND} and doc.status != "On Leave":
        frappe.throw("Attendance isn't marked on a Saturday or Sunday. Only timesheets are filled in at weekends.")
`;

const ATTENDANCE_REQUEST = `
for f in ["from_date", "to_date"]:
    if doc.get(f) and (doc.is_new() or doc.has_value_changed(f)):
        if frappe.utils.getdate(doc.get(f)).${WEEKEND}:
            frappe.throw("An attendance request can't start or end on a Saturday or Sunday. Only timesheets are filled in at weekends.")
`;

const rule = (doctype, event, script, what) => ({ name: `ETHX - No weekends: ${doctype}`, script_type: "DocType Event", reference_doctype: doctype, doctype_event: event, script, what });

export const WEEKEND_SCRIPTS = [
  rule("Interview", "Before Save", INTERVIEW, "Interviews can't be scheduled on a Saturday or Sunday"),
  rule("Job Offer", "Before Save", JOB_OFFER, "An offer's joining date can't be a Saturday or Sunday"),
  rule("Employee Onboarding", "Before Save", ONBOARDING, "Joining and onboarding dates can't be a Saturday or Sunday"),
  rule("Task", "Before Save", ASSIGNMENT, "Project assignments can't start on a Saturday or Sunday"),
  rule("Training Event", "Before Save", TRAINING, "Training events can't be on a Saturday or Sunday"),
  rule("Attendance", "Before Save", ATTENDANCE, "Attendance isn't marked by hand on a Saturday or Sunday"),
  rule("Attendance Request", "Before Save", ATTENDANCE_REQUEST, "Attendance requests can't start or end on a Saturday or Sunday"),
];
