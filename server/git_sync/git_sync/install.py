import frappe

# Custom fields the sync writes to. Created once on install; existing fields are left alone.
CUSTOM_FIELDS = {
    "Project": [
        {"fieldname": "custom_git_repo", "label": "GitHub Repository", "fieldtype": "Data", "unique": 1, "description": "owner/repo, e.g. acme/billing-api"},
        {"fieldname": "custom_git_sync_enabled", "label": "Sync GitHub Issues", "fieldtype": "Check", "default": "0"},
        {"fieldname": "custom_git_last_sync", "label": "Last GitHub Sync", "fieldtype": "Datetime", "read_only": 1},
    ],
    "Task": [
        {"fieldname": "custom_git_repo", "label": "Git Repository", "fieldtype": "Data", "read_only": 1},
        {"fieldname": "custom_git_issue_number", "label": "Issue Number", "fieldtype": "Int", "read_only": 1},
        {"fieldname": "custom_git_issue_url", "label": "Issue Link", "fieldtype": "Data", "read_only": 1},
        {"fieldname": "custom_git_key", "label": "Git Key", "fieldtype": "Data", "unique": 1, "read_only": 1},
        {"fieldname": "custom_git_milestone", "label": "Milestone", "fieldtype": "Data", "read_only": 1},
    ],
    "Employee": [
        {"fieldname": "custom_git_username", "label": "GitHub Username", "fieldtype": "Data", "unique": 1},
    ],
}


def after_install():
    create_custom_fields()
    frappe.db.commit()


def create_custom_fields():
    for dt, fields in CUSTOM_FIELDS.items():
        for f in fields:
            if not frappe.db.exists("Custom Field", {"dt": dt, "fieldname": f["fieldname"]}):
                frappe.get_doc({"doctype": "Custom Field", "dt": dt, **f}).insert(ignore_permissions=True)
