"""Turns GitHub issues into ERPNext tasks.

One issue = one leaf Task under its project phase (from a "phase N" label or milestone), else its milestone, else
"Backlog". Keyed by "owner/repo#number" so repeated events never
duplicate it. Assignees on GitHub get an ETHX Task Assignment capped at the task's planned hours, but only when they
are allocated to the project (the same rule the timesheet uses). Billable follows the project's billing type.
"""
import re

import frappe
from frappe.utils import flt

TASK_ASSIGNMENT = "ETHX Task Assignment"
BACKLOG = "Backlog"
PRIORITY = {"type:bug": "High", "type:feature": "Medium", "type:docs": "Low"}
ESTIMATE = re.compile(r"estimate\s*\(hours\)\s*[:\-]?\s*([0-9]+(?:\.[0-9]+)?)", re.I)

# The project's phases (same list as src/lib/projectPhases.js). An issue joins a phase when one of its labels or its
# milestone says "phase 0" to "phase 5" (e.g. "phase-2", "Phase 2: Development"). Each phase is a group task.
PHASES = [
    "Phase 0 - Requirement Gathering & Planning",
    "Phase 1 - Solution Design & Architecture",
    "Phase 2 - Development & Execution",
    "Phase 3 - Testing & Quality Assurance",
    "Phase 4 - Deployment & Go-Live",
    "Phase 5 - Services & Maintenance",
]
PHASE_WORD = re.compile(r"phase\s*[-_ ]?\s*([0-5])\b", re.I)

# When an issue has no phase label or milestone, its title and description are read for these words. The first phase
# whose words appear wins; an issue that matches none is development work, Phase 2.
PHASE_WORDS = [
    (4, r"\b(deploy\w*|go-live|go live|release|migration|production|rollout)\b"),
    (3, r"\b(testing|test cases?|regression|qa|uat|verify|validation)\b"),
    (1, r"\b(design|architecture|schema|blueprint|diagram)\b"),
    (0, r"\b(requirements?|scope|estimate|proposal|feasibility)\b"),
    (5, r"\b(maintenance|monitor\w*|support|optimi[sz]\w*)\b"),
]
DEFAULT_PHASE = 2


def phase_of(labels, milestone, title="", body=""):
    """The phase an issue belongs to: its label, then its milestone, then its words, else Phase 2."""
    for text in list(labels) + [milestone or ""]:
        m = PHASE_WORD.search(text or "")
        if m:
            return PHASES[int(m.group(1))]
    words = f"{title or ''} {body or ''}".lower()
    for number, pattern in PHASE_WORDS:
        if re.search(pattern, words):
            return PHASES[number]
    return PHASES[DEFAULT_PHASE]


def ensure_phases(project):
    """Creates the six phase group tasks on a project that doesn't have them yet."""
    for subject in PHASES:
        if not frappe.db.exists("Task", {"project": project, "is_group": 1, "subject": subject}):
            group = frappe.get_doc({"doctype": "Task", "project": project, "subject": subject, "is_group": 1})
            group.flags.ignore_permissions = True
            group.insert()


def _settings():
    return frappe.get_single("Git Integration Settings")


def upsert_from_payload(payload):
    """Entry point for the queued webhook job. Runs as the sync user, not Guest."""
    frappe.set_user(_settings().sync_user or "Administrator")
    issue = payload.get("issue") or {}
    repo = (payload.get("repository") or {}).get("full_name", "")
    if not repo or not issue or issue.get("pull_request"):
        return
    upsert_issue(repo, issue)
    frappe.db.commit()


def upsert_issue(repo, issue):
    labels = [l.get("name", "") for l in issue.get("labels", [])]
    if "no-timesheet" in labels:
        return
    project = frappe.db.get_value(
        "Project", {"custom_git_repo": repo, "custom_git_sync_enabled": 1},
        ["name", "custom_billing_type"], as_dict=True,
    )
    if not project:
        return  # repo isn't linked to an active sync project

    number = issue.get("number")
    key = f"{repo}#{number}"
    body = issue.get("body") or ""
    milestone = (issue.get("milestone") or {}).get("title")
    logins = [a.get("login") for a in issue.get("assignees", []) if a.get("login")]
    closed = issue.get("state") == "closed"
    reason = issue.get("state_reason")

    name = frappe.db.get_value("Task", {"custom_git_key": key})
    task = frappe.get_doc("Task", name) if name else frappe.new_doc("Task")
    m = ESTIMATE.search(body)
    expected = flt(m.group(1)) if m else flt(task.expected_time)

    task.update({
        "subject": f"#{number} {issue.get('title', '')}"[:140],
        "project": project.name,
        "parent_task": parent_for(project.name, phase_of(labels, milestone, issue.get("title", ""), body)),
        "is_group": 0,
        "status": _status(closed, reason, logins),
        "priority": next((PRIORITY[l] for l in labels if l in PRIORITY), "Medium"),
        "description": f"{body}\n\n{issue.get('html_url', '')}".strip(),
        "expected_time": expected,
        "custom_billable": 0 if project.custom_billing_type == "Non-Billable" else 1,
        "custom_git_repo": repo,
        "custom_git_issue_number": number,
        "custom_git_issue_url": issue.get("html_url", ""),
        "custom_git_key": key,
        "custom_git_milestone": milestone or "",
    })
    task.flags.ignore_permissions = True
    task.save()
    sync_assignments(task, project.name, logins, expected)


def parent_for(project, milestone):
    subject = milestone or BACKLOG
    name = frappe.db.get_value("Task", {"project": project, "is_group": 1, "subject": subject})
    if not name:
        group = frappe.get_doc({
            "doctype": "Task", "project": project, "subject": subject, "is_group": 1,
            "custom_git_milestone": milestone or "",
        })
        group.flags.ignore_permissions = True
        group.insert()
        name = group.name
    return name


def _status(closed, reason, logins):
    if closed:
        return "Cancelled" if reason == "not_planned" else "Completed"
    return "Working" if logins else "Open"


def _employees(logins):
    found = []
    for login in logins:
        emp = frappe.db.get_value(
            "Employee", {"custom_git_username": login},
            ["name", "user_id", "employee_name"], as_dict=True,
        )
        if emp:
            found.append(emp)
    return found


def _allocation(project, emp):
    """The person's allocation to the project (the "[ETHX Assignment]" task the timesheet checks against)."""
    rows = frappe.get_all(
        "Task",
        filters={"project": project, "status": ["not in", ["Completed", "Cancelled"]],
                 "description": ["like", "%[ETHX Assignment]%"]},
        fields=["name", "description"],
        limit=0,
    )
    for who in [emp.user_id, emp.name]:
        if not who:
            continue
        for r in rows:
            if f"Assignee: {who}" in (r.description or ""):
                return r.name
    return None


def sync_assignments(task, project, logins, expected):
    """Makes the GitHub assignees the task's assignees, each capped at an even share of the planned hours."""
    people = _employees(logins)
    wanted = {(e.user_id or e.name) for e in people}

    # People no longer assigned on GitHub are released, which frees their hours on the task.
    for a in frappe.get_all(TASK_ASSIGNMENT, filters={"task": task.name, "status": "Active"}, fields=["name", "assignee"]):
        if a.assignee not in wanted:
            frappe.db.set_value(TASK_ASSIGNMENT, a.name, "status", "Released")

    if not people or expected <= 0:
        return
    share = round(expected / len(people), 2)
    for emp in people:
        assignee = emp.user_id or emp.name
        if frappe.db.exists(TASK_ASSIGNMENT, {"task": task.name, "assignee": assignee, "status": ["!=", "Released"]}):
            continue
        alloc = _allocation(project, emp)
        if not alloc:
            frappe.log_error(
                title="Git sync: assignee not allocated",
                message=f"{emp.employee_name} is assigned on GitHub to {task.name} but has no allocation on {project}. "
                        "Allocate them to the project, then re-run the sync.",
            )
            continue
        frappe.get_doc({
            "doctype": TASK_ASSIGNMENT, "project": project, "task": task.name, "allocation": alloc,
            "assignee": assignee, "employee_name": emp.employee_name, "max_hours": share, "status": "Active",
        }).insert(ignore_permissions=True)


def backfill(project):
    """Imports every existing issue (open and closed) of a project's repository. Run once per repository."""
    import requests

    repo = frappe.db.get_value("Project", project, "custom_git_repo")
    if not repo:
        frappe.throw(f"{project} has no GitHub repository set.")
    ensure_phases(project)
    token = _settings().get_password("github_token", raise_exception=False)
    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    url = f"https://api.github.com/repos/{repo}/issues?state=all&per_page=100"
    while url:
        r = requests.get(url, headers=headers, timeout=30)
        r.raise_for_status()
        for issue in r.json():
            if "pull_request" not in issue:
                upsert_issue(repo, issue)
                frappe.db.commit()
        url = r.links.get("next", {}).get("url")


def nightly():
    """Repairs anything a webhook missed, for every project with sync turned on."""
    frappe.set_user(_settings().sync_user or "Administrator")
    for p in frappe.get_all("Project", filters={"custom_git_sync_enabled": 1, "custom_git_repo": ["!=", ""]}, pluck="name"):
        try:
            backfill(p)
        except Exception:
            frappe.log_error(title="Git sync: nightly backfill failed", message=frappe.get_traceback())
