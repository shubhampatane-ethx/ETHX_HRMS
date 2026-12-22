import hashlib
import hmac
import json

import frappe


@frappe.whitelist(allow_guest=True, methods=["POST"])
def webhook():
    """GitHub calls this for issue events. The signature is checked before anything is queued."""
    settings = frappe.get_single("Git Integration Settings")
    secret = (settings.get_password("webhook_secret", raise_exception=False) or "").encode()
    if not secret:
        frappe.throw("The webhook secret isn't set in Git Integration Settings.", frappe.PermissionError)

    event = frappe.request.headers.get("X-GitHub-Event")
    if not event:
        frappe.throw("Unknown sender", frappe.PermissionError)

    raw = frappe.request.get_data()
    expected = "sha256=" + hmac.new(secret, raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, frappe.request.headers.get("X-Hub-Signature-256", "")):
        frappe.throw("Invalid signature", frappe.PermissionError)

    if event == "issues":
        frappe.enqueue(
            "git_sync.sync.upsert_from_payload",
            queue="short",
            payload=json.loads(raw),
            enqueue_after_commit=True,
        )
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def sync_now():
    """Runs the hourly job now: new repositories become projects, recent issue changes are synced."""
    frappe.only_for(("System Manager", "Projects Manager", "HR Manager"))
    frappe.enqueue("git_sync.sync.hourly", queue="long", timeout=3600, job_id="git_sync_hourly", deduplicate=True)
    return {"queued": True}
