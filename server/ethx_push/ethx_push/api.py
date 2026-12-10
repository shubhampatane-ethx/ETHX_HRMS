import json
import re

import frappe
from frappe import _


@frappe.whitelist()
def ethx_push_subscribe(subscription, device=None):
    """Save this browser's push subscription for the logged-in user (one row per browser endpoint)."""
    sub = json.loads(subscription) if isinstance(subscription, str) else subscription
    endpoint = (sub or {}).get("endpoint")
    if not endpoint:
        frappe.throw(_("This browser didn't give a valid push subscription."))
    existing = frappe.db.get_value("ETHX Push Subscription", {"endpoint": endpoint}, "name")
    doc = frappe.get_doc("ETHX Push Subscription", existing) if existing else frappe.new_doc("ETHX Push Subscription")
    doc.update({"user": frappe.session.user, "endpoint": endpoint, "subscription": json.dumps(sub), "device": (device or "")[:140]})
    doc.save(ignore_permissions=True)
    return {"ok": True}


@frappe.whitelist()
def ethx_push_unsubscribe(endpoint):
    name = frappe.db.get_value("ETHX Push Subscription", {"endpoint": endpoint, "user": frappe.session.user}, "name")
    if name:
        frappe.delete_doc("ETHX Push Subscription", name, ignore_permissions=True)
    return {"ok": True}


def queue_push(doc, method=None):
    """Runs after a Notification Log is created. The send happens in the background so the save isn't held up."""
    if doc.for_user:
        frappe.enqueue("ethx_push.api.send_now", notification=doc.name, queue="short", enqueue_after_commit=True)


def _link_for(doc):
    dt, dn = doc.get("document_type"), doc.get("document_name")
    if dt == "Job Applicant" and dn:
        return f"/hr/recruitment/candidates/{dn}"
    if dt == "Job Offer" and dn:
        return f"/hr/recruitment/offers?offer={dn}"
    if dt == "Interview":
        return "/hr/recruitment/interviews"
    return "/"


def _plain(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html or "")).strip()[:240]


def send_now(notification):
    """Push one notification to every device of the person it is for. Dead subscriptions are removed."""
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        frappe.log_error("pywebpush is not installed on this bench. Run: bench pip install pywebpush", "ETHX push")
        return
    private_key = frappe.conf.get("ethx_vapid_private_key")
    if not private_key:
        frappe.log_error("ethx_vapid_private_key is missing in site_config.json", "ETHX push")
        return
    doc = frappe.get_doc("Notification Log", notification)
    payload = json.dumps({
        "title": doc.subject or "ETHX HRMS",
        "body": _plain(doc.get("email_content")),
        "url": _link_for(doc),
        "tag": doc.name,
    })
    contact = frappe.conf.get("ethx_vapid_contact") or "mailto:admin@ethxsoftcon.com"
    rows = frappe.get_all("ETHX Push Subscription", filters={"user": doc.for_user}, fields=["name", "subscription"])
    for row in rows:
        try:
            webpush(
                subscription_info=json.loads(row.subscription),
                data=payload,
                vapid_private_key=private_key,
                vapid_claims={"sub": contact},
            )
        except WebPushException as e:
            status = getattr(getattr(e, "response", None), "status_code", None)
            if status in (404, 410):
                frappe.delete_doc("ETHX Push Subscription", row.name, ignore_permissions=True)
            else:
                frappe.log_error(str(e), "ETHX push send")
