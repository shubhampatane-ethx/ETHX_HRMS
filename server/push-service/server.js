// HRMS 360 push service: ERPNext webhook -> Web Push -> the browser's service worker -> the system notification panel.
//
//   POST /push/webhook      ERPNext "Notification Log" webhook (signed with WEBHOOK_SECRET)
//   GET  /push/key          VAPID public key the browser subscribes with
//   POST /push/subscribe    save this browser for the signed-in user (checked against ERPNext with their session)
//   POST /push/unsubscribe  forget this browser
//   POST /push/test         send a test notification to the signed-in user
//   GET  /push/health       status
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import webpush from "web-push";

const PORT = Number(process.env.PORT) || 8097;
const ERP_URL = (process.env.ERP_URL || "http://45.195.159.86:8280").replace(/\/$/, "");
const APP_URL = (process.env.APP_URL || "https://hr.ethxsoftcon.com").replace(/\/$/, "");
const SECRET = process.env.WEBHOOK_SECRET || "";
const DATA_DIR = process.env.DATA_DIR || "/data";
const SUBJECT = process.env.VAPID_SUBJECT || "mailto:admin@ethxsoftcon.com";
const SKIP_TYPES = new Set((process.env.SKIP_TYPES || "Energy Point").split(",").map((s) => s.trim()).filter(Boolean));

if (!SECRET) { console.error("WEBHOOK_SECRET is not set - refusing to start."); process.exit(1); }

const log = (...a) => console.log(new Date().toISOString(), ...a);
const subsFile = `${DATA_DIR}/subscriptions.json`;
const vapidFile = `${DATA_DIR}/vapid.json`;

/* ---------- keys and storage ---------- */
let vapid;
try { vapid = JSON.parse(await fs.readFile(vapidFile, "utf8")); } catch {
  vapid = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
    : webpush.generateVAPIDKeys();
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(vapidFile, JSON.stringify(vapid), { mode: 0o600 });
  log("VAPID keys created in", vapidFile, "- keep this file (losing it means everyone must re-enable notifications)");
}
webpush.setVapidDetails(SUBJECT, vapid.publicKey, vapid.privateKey);

let subs = {}; // endpoint -> { user, subscription, ua, at }
try { subs = JSON.parse(await fs.readFile(subsFile, "utf8")); } catch { /* first run */ }
let saving = Promise.resolve();
function save() {
  saving = saving.then(async () => {
    const tmp = `${subsFile}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(subs, null, 1), { mode: 0o600 });
    await fs.rename(tmp, subsFile);
  }).catch((e) => log("save failed", e.message));
  return saving;
}

/* ---------- helpers ---------- */
const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
function readBody(req, limit = 200_000) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
const strip = (html = "") => String(html).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

/** The ERPNext user behind this request's session cookie, or null. */
async function whoami(req) {
  const sid = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || "")?.[1];
  if (!sid || sid === "Guest") return null;
  try {
    const r = await fetch(`${ERP_URL}/api/method/frappe.auth.get_logged_user`, { headers: { cookie: `sid=${sid}`, accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = (await r.json()).message;
    return u && u !== "Guest" ? u : null;
  } catch { return null; }
}
// Only our own app may (un)subscribe with the user's cookie - blocks other sites from attaching their browser to someone's account.
const sameOrigin = (req) => { const o = req.headers.origin || req.headers.referer || ""; return o === APP_URL || o.startsWith(`${APP_URL}/`); };

// Where a click on the notification goes - same rules as the bell (notificationLink in src/components/NotificationBell.jsx).
const enc = encodeURIComponent;
function linkFor(n) {
  const subject = strip(n.subject);
  const sent = n.from_user && n.from_user === n.for_user;
  const own = /^your |^congratulations/i.test(subject) || (sent && !/^you /i.test(subject));
  switch (n.document_type) {
    case "Leave Application": return own ? "/employee/leave" : "/employee/approvals";
    case "Expense Claim": return own ? "/employee/expenses" : "/employee/approvals";
    case "Attendance Request": return own ? "/employee/attendance" : "/employee/approvals";
    case "Attendance": return "/employee/attendance";
    case "Timesheet": return own ? "/employee/timesheet" : "/pm/approvals";
    case "Project": return `/pm/projects/${enc(n.document_name || "")}`;
    case "ETHX Cap Request": return own ? "/employee/tasks" : "/pm/approvals";
    case "ETHX Time Adjustment": return own ? "/employee/timesheet" : "/pm/approvals";
    case "ETHX Task Assignment":
    case "Task": return "/employee/tasks";
    case "Job Applicant": return `/hr/recruitment/candidates/${enc(n.document_name || "")}`;
    case "Job Offer": return "/hr/recruitment/offers";
    case "Interview":
    case "Interview Feedback": return "/hr/recruitment/interviews";
    case "Issue": return own ? "/employee/help" : "/hr/requests";
    case "ETHX Resignation": return own ? "/employee/resignation" : "/hr/lifecycle?tab=resignations";
    case "Employee Promotion": return "/employee/profile";
    case "Event": return "/employee/calendar";
    case "Employee Advance":
    case "Travel Request": return own ? "/employee/expenses" : "/hr/expenses";
    case "Employee Grievance": return "/hr/requests";
    case "Employee Performance Feedback": return "/employee/goals";
    case "Training Feedback": return "/hr/training";
    case "Note": return "/employee/notifications";
    default:
      if (/punch/i.test(subject)) return "/employee/attendance";
      if (/birthday|anniversary/i.test(subject)) return "/employee";
      if (/timesheet/i.test(subject)) return "/employee/timesheet";
      if (/approval/i.test(subject)) return "/employee/approvals";
      return "/employee/notifications";
  }
}

async function pushTo(user, payload) {
  const mine = Object.entries(subs).filter(([, s]) => s.user === user);
  let sent = 0, dropped = 0;
  await Promise.all(mine.map(async ([endpoint, s]) => {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 24 * 3600, urgency: "high" });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { delete subs[endpoint]; dropped++; } // browser unsubscribed / expired
      else log("push failed", user, e.statusCode || "", e.body || e.message);
    }
  }));
  if (dropped) await save();
  return { sent, dropped, devices: mine.length };
}

/* ---------- routes ---------- */
async function handle(req, res) {
  const path = new URL(req.url, "http://x").pathname.replace(/^\/push/, "") || "/";

  if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true, devices: Object.keys(subs).length, users: new Set(Object.values(subs).map((s) => s.user)).size });
  if (req.method === "GET" && path === "/key") return send(res, 200, { publicKey: vapid.publicKey });

  if (req.method === "POST" && path === "/webhook") {
    const raw = await readBody(req);
    const sig = String(req.headers["x-frappe-webhook-signature"] || "");
    const expected = crypto.createHmac("sha256", SECRET).update(raw).digest("base64");
    if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      log("webhook rejected: bad signature");
      return send(res, 401, { error: "bad signature" });
    }
    let n;
    try { n = JSON.parse(raw.toString("utf8")); } catch { n = Object.fromEntries(new URLSearchParams(raw.toString("utf8"))); }
    if (!n.for_user || SKIP_TYPES.has(n.type)) return send(res, 200, { skipped: true });
    const title = strip(n.subject).slice(0, 120) || "ETHX HRMS";
    const content = strip(n.email_content);
    const payload = { title, body: content && content !== title ? content.slice(0, 240) : "", url: linkFor(n), tag: n.name || undefined };
    const r = await pushTo(n.for_user, payload);
    log("webhook", n.for_user, n.document_type || "", JSON.stringify(r));
    return send(res, 200, r);
  }

  if (req.method === "POST" && ["/subscribe", "/unsubscribe", "/test"].includes(path)) {
    if (!sameOrigin(req)) return send(res, 403, { error: "wrong origin" });
    let body = {};
    try { body = JSON.parse((await readBody(req, 20_000)).toString("utf8") || "{}"); } catch { return send(res, 400, { error: "bad json" }); }

    if (path === "/unsubscribe") {
      if (body.endpoint && subs[body.endpoint]) { delete subs[body.endpoint]; await save(); }
      return send(res, 200, { ok: true });
    }
    const user = await whoami(req);
    if (!user) return send(res, 401, { error: "not signed in" });

    if (path === "/subscribe") {
      const s = body.subscription;
      if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return send(res, 400, { error: "bad subscription" });
      subs[s.endpoint] = { user, subscription: { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }, ua: String(req.headers["user-agent"] || "").slice(0, 160), at: new Date().toISOString() };
      await save();
      log("subscribed", user);
      return send(res, 200, { ok: true, user });
    }
    // /test
    const r = await pushTo(user, { title: "Desktop alerts are working ✔", body: "New HRMS 360 notifications will appear here.", url: "/employee/notifications", tag: "ethx-test" });
    return send(res, 200, r);
  }

  return send(res, 404, { error: "not found" });
}

http.createServer((req, res) => handle(req, res).catch((e) => { log("error", e.message); if (!res.headersSent) send(res, 500, { error: "server error" }); }))
  .listen(PORT, () => log(`push service on :${PORT} (ERPNext ${ERP_URL}, app ${APP_URL}, ${Object.keys(subs).length} devices)`));
