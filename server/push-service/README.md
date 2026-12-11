# Push service – desktop / phone alerts for HRMS 360

```
ERPNext Notification Log (the bell) ──signed webhook──► push-service (/push/webhook)
   ──Web Push (VAPID)──► browser push service ──► public/sw.js ──► system notification panel
```

Every bell notification also reaches the person's devices where they turned on **Desktop Alerts** (bell menu),
even with HRMS 360 closed. Runs as its own small container next to ERPNext, so the ERPNext image doesn't change.

| Endpoint | |
|---|---|
| `POST /push/webhook` | ERPNext webhook on Notification Log (HMAC-signed with `WEBHOOK_SECRET`) |
| `GET /push/key` | VAPID public key the browser subscribes with |
| `POST /push/subscribe` · `/unsubscribe` · `/test` | from the app; the user is checked against ERPNext with their session |
| `GET /push/health` | status |

## Set up on the server (once)

Run from the repo folder on the server (`~/HRMS/ETHX_HRMS`, after the deploy has pulled this code):

```bash
# 1. Build and start (listens on 127.0.0.1:8097 only)
docker build -t ethx-push server/push-service
[ -f /root/ethx-push.env ] || { echo "WEBHOOK_SECRET=$(openssl rand -hex 32)" > /root/ethx-push.env; chmod 600 /root/ethx-push.env; }
docker run -d --name ethx-push --restart unless-stopped --env-file /root/ethx-push.env \
  -e ERP_URL=http://45.195.159.86:8280 -e APP_URL=https://hr.ethxsoftcon.com -e VAPID_SUBJECT=mailto:admin@ethxsoftcon.com \
  -p 127.0.0.1:8097:8097 -v ethx-push-data:/data ethx-push
curl -s http://127.0.0.1:8097/push/health

# 2. nginx: paste deploy/push/nginx-push.conf into the hr.ethxsoftcon.com server block (the one with proxy_pass :8095), above the first "location"
nano /etc/nginx/sites-available/hrms.ethxsoftcon.com
nginx -t && systemctl reload nginx
curl -s https://hr.ethxsoftcon.com/push/health

# 3. ERPNext webhook with the same secret
docker exec -i -e WEBHOOK_SECRET="$(cut -d= -f2 /root/ethx-push.env)" erpnext2-backend \
  bash -lc 'cd /home/frappe/frappe-bench/sites && ../env/bin/python -' < deploy/push/create_webhook.py
```

Update later: `docker build -t ethx-push server/push-service && docker rm -f ethx-push` and run step 1's `docker run` again
(the keys and devices stay in the `ethx-push-data` volume - don't delete it, or everyone has to turn alerts on again).

## Test

Bell → **Desktop Alerts** → Allow: a test alert appears. Close the tab, have someone approve your leave or post an
announcement: it arrives within seconds. Logs: `docker logs -f ethx-push`. Failed webhook calls also show under
**Admin › Integrations › Webhooks › Recent Deliveries**.

Chrome, Edge, Firefox, Safari (Mac), Android. iPhone/iPad: only after **Share → Add to Home Screen** (iOS 16.4+).
