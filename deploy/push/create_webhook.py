# Creates (or updates) the ERPNext webhook that sends every new bell notification to the push service.
# Run from the repo folder: docker exec -i -e WEBHOOK_SECRET="$SECRET" erpnext2-backend bash -lc 'cd /home/frappe/frappe-bench/sites && ../env/bin/python -' < deploy/push/create_webhook.py
import os, frappe
frappe.init(site="erp2.local", sites_path="."); frappe.connect(); frappe.set_user("Administrator")
NAME, URL = "HRMS 360 Push Notifications", "https://hr.ethxsoftcon.com/push/webhook"
secret = os.environ["WEBHOOK_SECRET"]
existing = frappe.db.get_value("Webhook", {"request_url": URL})
d = frappe.get_doc("Webhook", existing) if existing else frappe.new_doc("Webhook")
d.update({"webhook_doctype": "Notification Log", "webhook_docevent": "after_insert", "request_url": URL, "request_method": "POST",
          "request_structure": "Form URL-Encoded", "condition": "doc.for_user and doc.type != 'Energy Point'",
          "enable_security": 1, "webhook_secret": secret, "enabled": 1, "timeout": 10})
if d.meta.has_field("background_jobs_queue"):
    d.background_jobs_queue = "short"
d.set("webhook_data", [{"fieldname": f, "key": f} for f in ("name", "for_user", "from_user", "type", "subject", "email_content", "document_type", "document_name")])
d.set("webhook_headers", [])
d.flags.ignore_permissions = True
d.save()
frappe.db.commit()
print(("Updated" if existing else "Created"), "webhook", d.name, "->", URL)
frappe.destroy()
