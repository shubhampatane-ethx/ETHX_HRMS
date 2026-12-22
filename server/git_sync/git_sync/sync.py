"""Turns GitHub issues into ERPNext tasks.

One issue = one leaf Task under its milestone (or "Backlog"), keyed by "owner/repo#number" so repeated events never
duplicate it. Assignees on GitHub get an ETHX Task Assignment capped at the task's planned hours, but only when they
are allocated to the project (the same rule the timesheet uses). Billable follows the project's billing type.
"""
import re
from datetime import timedelta

import frappe
from frappe.utils import flt, get_datetime, now_datetime

TASK_ASSIGNMENT = "ETHX Task Assignment"
GIT_NOTE = "Assigned on GitHub"  # marks the assignments the sync made; the ones made in the app are never touched
BACKLOG = "Backlog"
PRIORITY = {"type:bug": "High", "type:feature": "Medium", "type:docs": "Low"}
API = "https://api.github.com"
AUTO_NOTE = "Created automatically from GitHub {repo}. Set the client, billing type, manager and budget hours."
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
        ["name", "custom_billing_type", "custom_approval"], as_dict=True,
    )
    if not project:
        return  # repo isn't linked to an active sync project
    if project.custom_approval in ("Draft", "Pending Approval"):
        # Tasks can only be added to Active projects; the nightly run picks the issues up once it is approved.
        return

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
        "status": _status(closed, reason, logins, task.status if name else None),
        "priority": next((PRIORITY[l] for l in labels if l in PRIORITY), task.priority if name else "Medium") or "Medium",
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


def _status(closed, reason, logins, current=None):
    """Closing on GitHub closes the task. While the issue is open the app owns the status."""
    if closed:
        return "Cancelled" if reason == "not_planned" else "Completed"
    if not current or current in ("Completed", "Cancelled"):
        return "Working" if logins else "Open"
    if logins and current == "Open":
        return "Working"
    return current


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
    for a in frappe.get_all(TASK_ASSIGNMENT, filters={"task": task.name, "status": "Active", "note": GIT_NOTE}, fields=["name", "assignee"]):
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
            "assignee": assignee, "employee_name": emp.employee_name, "max_hours": share, "status": "Active", "note": GIT_NOTE,
        }).insert(ignore_permissions=True)


def _headers():
    token = _settings().get_password("github_token", raise_exception=False)
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _get_all(url):
    """Every item of a paginated GitHub list."""
    import requests

    headers = _headers()
    while url:
        r = requests.get(url, headers=headers, timeout=30)
        r.raise_for_status()
        yield from r.json()
        url = r.links.get("next", {}).get("url")


def list_repos(account):
    """The live repositories of an organisation or user (archived ones and forks left out)."""
    import requests

    headers = _headers()
    is_org = requests.get(f"{API}/orgs/{account}", headers=headers, timeout=30).status_code == 200
    if is_org:
        url = f"{API}/orgs/{account}/repos?type=all&per_page=100"
    else:
        # The token's own account: list its private repositories too (the public listing leaves them out).
        me = requests.get(f"{API}/user", headers=headers, timeout=30) if "Authorization" in headers else None
        if me is not None and me.ok and me.json().get("login", "").lower() == account.lower():
            url = f"{API}/user/repos?affiliation=owner,collaborator&visibility=all&per_page=100"
        else:
            url = f"{API}/users/{account}/repos?type=owner&per_page=100"
    return [r for r in _get_all(url) if not r.get("archived") and not r.get("fork")]


def _company():
    return (
        _settings().default_company
        or frappe.db.get_value("Company", {"abbr": "ESPL"}, "name")
        or frappe.db.get_single_value("Global Defaults", "default_company")
    )


def _weekday(stamp):
    """The repository's creation date, moved to the next Monday if it fell on a weekend (projects can't start then)."""
    if not stamp:
        return None
    day = get_datetime(stamp[:10]).date()
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return str(day)


def create_project(repo):
    """An Active project for a repository, so its issues can become tasks straight away. Starts Non-Billable with no
    manager or budget; the approval note asks a manager to fill those in."""
    full = repo["full_name"]
    title = re.sub(r"[-_]+", " ", repo["name"]).strip()
    if title == title.lower():
        title = title[:1].upper() + title[1:]
    if frappe.db.exists("Project", {"project_name": title}) or frappe.db.exists("Project", title):
        title = f"{title} ({full.split('/')[0]})"
    doc = frappe.get_doc({
        "doctype": "Project",
        "project_name": title,
        "company": _company(),
        "custom_billing_type": "Non-Billable",
        "expected_start_date": _weekday(repo.get("created_at")),
        "custom_git_repo": full,
        "custom_git_sync_enabled": 1,
        "custom_approval": "Draft",
    })
    doc.flags.ignore_permissions = True
    doc.insert()
    # Straight to Active (the approval rule would otherwise hold the issues back until a manager approves it).
    frappe.db.set_value("Project", doc.name, {
        "custom_approval": "Active",
        "custom_approval_note": AUTO_NOTE.format(repo=full),
    }, update_modified=False)
    return doc.name


def discover():
    """Creates a project for every repository of the listed accounts that doesn't have one yet."""
    accounts = [a.strip() for a in (_settings().github_accounts or "").splitlines() if a.strip()]
    created = []
    for account in accounts:
        try:
            repos = list_repos(account)
        except Exception:
            frappe.log_error(title=f"Git sync: can't list the repositories of {account}", message=frappe.get_traceback())
            continue
        for repo in repos:
            if frappe.db.exists("Project", {"custom_git_repo": repo["full_name"]}):
                continue
            try:
                created.append(create_project(repo))
                frappe.db.commit()
            except Exception:
                frappe.db.rollback()
                frappe.log_error(title=f"Git sync: no project created for {repo['full_name']}", message=frappe.get_traceback())
    frappe.db.set_single_value("Git Integration Settings", "last_discovery", now_datetime())
    frappe.db.commit()
    return created


def backfill(project, since=None):
    """Imports the issues (open and closed) of a project's repository; with since, only those changed after it."""
    repo, approval = frappe.db.get_value("Project", project, ["custom_git_repo", "custom_approval"]) or (None, None)
    if not repo:
        frappe.throw(f"{project} has no GitHub repository set.")
    if approval in ("Draft", "Pending Approval"):
        frappe.throw(f"{project} is {approval}. Approve it (Active) first; tasks can only be added to Active projects.")
    ensure_phases(project)
    started = now_datetime()
    url = f"{API}/repos/{repo}/issues?state=all&per_page=100" + (f"&since={since}" if since else "")
    count = 0
    for issue in _get_all(url):
        if "pull_request" in issue:
            continue
        try:
            upsert_issue(repo, issue)
            frappe.db.commit()
            count += 1
        except Exception:
            # One bad issue (say its estimate is over the budget) mustn't stop the rest.
            frappe.db.rollback()
            frappe.log_error(title=f"Git sync: {repo}#{issue.get('number')} not synced", message=frappe.get_traceback())
    frappe.db.set_value("Project", project, "custom_git_last_sync", started, update_modified=False)
    frappe.db.commit()
    return count


def _synced_projects():
    return frappe.get_all(
        "Project",
        filters={"custom_git_sync_enabled": 1, "custom_git_repo": ["!=", ""],
                 "custom_approval": ["not in", ["Draft", "Pending Approval"]]},
        fields=["name", "custom_git_last_sync"],
    )


def _run(full):
    frappe.set_user(_settings().sync_user or "Administrator")
    created = discover()
    for p in _synced_projects():
        since = None
        if not full and p.custom_git_last_sync:
            # A day's overlap covers the server's timezone and anything a run missed; re-syncing is harmless.
            since = (get_datetime(p.custom_git_last_sync) - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        try:
            backfill(p.name, since=since)
        except Exception:
            frappe.log_error(title=f"Git sync: {p.name} sync failed", message=frappe.get_traceback())
    return created


def hourly():
    """New repositories become projects; issues changed since the last run are synced (a new project gets all)."""
    return _run(full=False)


def nightly():
    """Full re-read of every synced repository, to repair anything a webhook or hourly run missed."""
    return _run(full=True)
