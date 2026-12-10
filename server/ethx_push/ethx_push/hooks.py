app_name = "ethx_push"
app_title = "ETHX Push"
app_publisher = "ETHX Softcon"
app_description = "Desktop (system) notifications for HRMS 360"
app_email = "admin@ethxsoftcon.com"
app_license = "MIT"

# Every in-app notification (Notification Log) is also pushed to the devices the person has turned alerts on for.
doc_events = {
    "Notification Log": {"after_insert": "ethx_push.api.queue_push"},
}
