// Reporting lines (installed from Admin › ERPNext Setup). An employee can't report to themselves, or to anyone who reports
// (directly or through others) to them, so a promotion, transfer or hierarchy edit can't create a loop. The rule runs
// on every Employee save, so it covers the Hierarchy page, promotions and transfers alike.
const NO_REPORTING_LOOPS = `
boss = doc.get("reports_to")
if boss:
    cur = boss
    for i in range(200):
        if not cur:
            break
        if cur == doc.name:
            frappe.throw("That reporting manager reports to " + (doc.get("employee_name") or doc.name) + " (directly or through others), which would make a reporting loop. Pick someone else as the reporting manager.")
        cur = frappe.db.get_value("Employee", cur, "reports_to")
`;

export const HIERARCHY_SCRIPTS = [
  { name: "ETHX - No reporting loops", script_type: "DocType Event", reference_doctype: "Employee", doctype_event: "Before Save", script: NO_REPORTING_LOOPS, what: "No one can report to themselves or to someone who reports to them (directly or through others)" },
];
