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

Run these on the server, as the frappe user, inside the bench folder. Replace `<site>` with the site name.

```bash
bench new-app git_sync                 # answer the prompts; it creates the app skeleton
```

Copy the contents of this folder's `git_sync/` package over the generated one (overwrite `hooks.py` and `modules.txt`,
and add the rest), then:

```bash
bench --site <site> install-app git_sync
bench --site <site> migrate
bench restart
```

`install-app` creates the custom fields (Project, Task, Employee). `migrate` creates the Git Integration Settings page.

## Configure

In ERPNext, open **Git Integration Settings** and fill in:

1. **Webhook Secret**: a long random string. Use the same value in GitHub.
2. **GitHub Token**: a fine-grained token with Issues: Read and Metadata: Read on the repositories. Enter it here
   yourself; never paste it into chat or commit it.
3. **Sync User**: the integration user, with the Projects Manager role.

On each Project, set **GitHub Repository** (`owner/repo`) and tick **Sync GitHub Issues**.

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

A nightly job repeats this for every synced project, to catch anything a webhook missed.

## Notes and limits

- If an assignee isn't allocated to the project, the sync logs an error (Error Log, "Git sync: assignee not allocated")
  and leaves the task unassigned. Allocate them, then re-run the backfill.
- Synced tasks don't appear in the Timesheet grid until someone is assigned to them. Unassigned tasks can't take hours.
- Closing an issue sets the task to Completed, or Cancelled when closed as "not planned".
- Deleted issues keep their task, because timesheet rows may reference it.
- The code hasn't been run against a live ERPNext site yet. Test with a throwaway repository first.
