"""Creates draft Projects from project_import.csv, each linked to its GitHub repository with sync turned on.

Run on the server after git_sync is installed (copy the CSV to the server first):

    bench --site <site> execute git_sync.import_projects.run --kwargs "{'path': '/home/frappe/project_import.csv'}"

Rows that are blank in company, customer or billing type are skipped with a message, so nothing is created half-filled.
Projects are created as Draft; a manager approves them in the app as usual. Repos that already have a project are skipped.
"""
import csv

import frappe

BILLING_TYPES = ["Time & Material", "Fixed Price", "Non-Billable"]


def run(path):
    created, skipped = [], []
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            repo = (row.get("repo") or "").strip()
            name = (row.get("project_name") or "").strip()
            if not repo or not name:
                continue
            if frappe.db.exists("Project", {"custom_git_repo": repo}):
                skipped.append(f"{repo}: already has a project")
                continue
            company = (row.get("company") or "").strip()
            customer = (row.get("customer") or "").strip()
            billing = (row.get("billing_type") or "").strip()
            if not company or not billing:
                skipped.append(f"{repo}: company and billing_type are required")
                continue
            match = next((b for b in BILLING_TYPES if b.lower() == billing.lower()), None)
            if not match:
                skipped.append(f"{repo}: unknown billing type '{billing}'")
                continue
            if match != "Non-Billable" and not customer:
                skipped.append(f"{repo}: a billable project needs a customer")
                continue

            doc = frappe.get_doc({
                "doctype": "Project",
                "project_name": name,
                "company": company,
                "customer": customer or None,
                "custom_billing_type": match,
                "custom_project_manager": (row.get("manager_email") or "").strip() or None,
                "expected_start_date": (row.get("expected_start_date") or "").strip() or None,
                "expected_end_date": (row.get("expected_end_date") or "").strip() or None,
                "custom_budget_hours": float(row.get("budget_hours") or 0) or None,
                "custom_git_repo": repo,
                "custom_git_sync_enabled": 1,
                "custom_approval": "Draft",
            })
            doc.flags.ignore_permissions = True
            doc.insert()
            created.append(f"{doc.name}: {repo}")
    frappe.db.commit()
    return {"created": created, "skipped": skipped}
