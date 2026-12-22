# git_sync: GitHub issues as ERPNext sub-tasks

A Frappe app that turns each GitHub issue into a sub-task under its milestone (or a "Backlog" parent) in the linked
ERPNext project. Assignees on GitHub get an ETHX Task Assignment capped at the task's planned hours, when they are
allocated to the project. Billable follows the project's billing type. Follows the integration guide
(`git-issues-timesheet-integration-guide.html`), with these choices:

- One repository per project (the guide's multi-repo table is not used).
- GitHub only. GitLab is not built.
- Issues only. Milestone events are not subscribed; a milestone comes from its issue.
- Planned hours come from an `Estimate (hours): N` line in the issue body.

## Install on the ERPNext server

This folder is a complete Frappe app (the module folder `git_sync/git_sync/` holds the Git Integration Settings
doctype, where Frappe looks for the "Git Sync" module), so there is no `bench new-app` step.

**Docker ERPNext (erpnext2, what we run).** The apps live inside the image, not on a volume, and the workers and
scheduler need the app too, so it is baked into an image built on top of the current one. As root on the server:

```bash
cd ~/HRMS/ETHX_HRMS && git pull
bash server/git_sync/install_on_docker.sh
```

The script builds `ethx/erpnext-gitsync:<date>` from the image erpnext2 runs now, points every erpnext2 service that
uses it at the new image (`git_sync.override.yaml`, loaded through `COMPOSE_FILE` in the compose folder's `.env`, so
a later plain `docker compose up -d` keeps it), adds `git_sync` to `sites/apps.txt`, then runs `install-app` and
`migrate`. Re-run it after pulling a new version of the app. When the ERPNext image itself is upgraded, change the base
recorded in `.git_sync_base_image` and re-run it.

**A plain bench.** Copy this folder to `apps/git_sync`, then:

```bash
./env/bin/pip install -e apps/git_sync && echo git_sync >> sites/apps.txt
bench --site <site> install-app git_sync
bench --site <site> migrate
bench restart
```

`install-app` creates the custom fields (Project, Task, Employee). `migrate` creates the Git Integration Settings page.

## Automatic: every repository of an account

List organisations or users under **GitHub Accounts** in Git Integration Settings (one per line). Every hour:

- each repository there (not archived, not a fork) without a project gets one: named after the repository,
  Active, Non-Billable, linked with sync on, with an approval note asking a manager to set the client, billing type,
  manager and budget hours;
- every synced project's issues changed in the last run are imported (a new project gets all of them).

A nightly job re-reads every repository in full. Run it now with
`bench --site <site> execute git_sync.sync.hourly` (or `git_sync.api.sync_now` from the app). A GitHub token is
needed for private repositories and to stay under GitHub's limit (60 requests an hour without one). An organisation
webhook (Organisation > Settings > Webhooks) gives instant updates for all its repositories; without one, changes
arrive within the hour.

## Configure

In ERPNext, open **Git Integration Settings** and fill in:

1. **Webhook Secret**: a long random string. Use the same value in GitHub.
2. **GitHub Token**: a fine-grained token with Issues: Read and Metadata: Read on the repositories. Enter it here
   yourself; never paste it into chat or commit it.
3. **Sync User**: the user the sync runs as. It creates task assignments, which the project rules allow only for the
   Administrator, System Manager, HR Manager or HR User (or the project's own manager), so Projects Manager alone is
   not enough. Leave it blank to run as Administrator.

On each Project, set **GitHub Repository** (`owner/repo`) and tick **Sync GitHub Issues**.

Issues are only turned into tasks on **Active** projects (tasks can't be added to Draft or Pending Approval ones).
Webhooks for a project that isn't approved yet are ignored; approve it, then run the backfill.

## GitHub webhook

Repo > Settings > Webhooks > Add webhook:

- Payload URL: `https://<your-erpnext-host>/api/method/git_sync.api.webhook`
- Content type: `application/json`
- Secret: the Webhook Secret above
- Events: **Issues** only

After saving, open Recent Deliveries and confirm a `200` response.

## Load existing issues

Run once per project to import its open and closed issues:

```bash
bench --site <site> execute git_sync.sync.backfill --kwargs "{'project': 'Billing API'}"
```

A nightly job repeats this for every synced Active project, to catch anything a webhook missed. An issue that can't be
synced (for example its estimate would take the project over its budget hours) is skipped and logged as
"Git sync: owner/repo#N not synced"; the rest carry on.

## Notes and limits

- If an assignee isn't allocated to the project, the sync logs an error (Error Log, "Git sync: assignee not allocated")
  and leaves the task unassigned. Allocate them, then re-run the backfill.
- Assignees are matched by **GitHub Username** on the Employee record; fill it for everyone who works on the repos.
- Synced tasks don't appear in the Timesheet grid until someone is assigned to them. Unassigned tasks can't take hours.
- Closing an issue sets the task to Completed, or Cancelled when closed as "not planned".
- Deleted issues keep their task, because timesheet rows may reference it.
- The code hasn't been run against a live ERPNext site yet. Test with a throwaway repository first.
