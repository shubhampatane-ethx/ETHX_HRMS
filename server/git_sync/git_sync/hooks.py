app_name = "git_sync"
app_title = "Git Sync"
app_publisher = "ETHX Softcon"
app_description = "Syncs GitHub issues into ERPNext as project sub-tasks"
app_email = "it@ethxsoftcon.com"
app_license = "MIT"
app_version = "0.1.0"

after_install = "git_sync.install.after_install"

scheduler_events = {
    "daily": ["git_sync.sync.nightly"],
}
