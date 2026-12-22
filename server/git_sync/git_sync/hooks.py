app_name = "git_sync"
app_title = "Git Sync"
app_publisher = "ETHX Softcon"
app_description = "Syncs GitHub issues into ERPNext as project sub-tasks"
app_email = "it@ethxsoftcon.com"
app_license = "MIT"
app_version = "0.1.0"

after_install = "git_sync.install.after_install"
after_migrate = ["git_sync.install.after_install"]

scheduler_events = {
    # New repositories become projects, and issues changed since the last run are synced.
    "hourly_long": ["git_sync.sync.hourly"],
    # Full re-read of every repository, to repair anything missed.
    "daily_long": ["git_sync.sync.nightly"],
}
