// Desktop (system) notifications. The browser shows them in the Windows / macOS / Android notification panel through
// the service worker in public/sw.js. The push service (server/push-service, served at /push/) sends them: ERPNext
// calls it through a webhook whenever a bell notification (Notification Log) is created.
const API = "/push";

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;

function keyBytes(base64Url) {
  const padded = base64Url.padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), "=").replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function call(path, body) {
  const r = await fetch(`${API}${path}`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? "Your session has ended - sign in again." : j.error || "The notification service isn't reachable right now.");
  return j;
}

const registration = () => navigator.serviceWorker.getRegistration("/sw.js");

/** "unsupported" | "blocked" | "on" | "off" for this browser and this user's device. */
export async function pushState() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await registration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/** Ask for permission, register the service worker and save this device for the signed-in person. */
export async function enablePush() {
  if (!pushSupported()) throw new Error("This browser doesn't support desktop notifications. On iPhone, add HRMS 360 to the Home Screen first.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked. Allow them in the browser's site settings and try again.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const r = await fetch(`${API}/key`).catch(() => null);
    const { publicKey } = r?.ok ? await r.json() : {};
    if (!publicKey) throw new Error("Desktop notifications aren't set up on the server yet.");
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  await call("/subscribe", { subscription: sub.toJSON() });
  return sub;
}

/** Stop desktop notifications on this device. */
export async function disablePush() {
  const reg = pushSupported() ? await registration() : null;
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;
  await call("/unsubscribe", { endpoint: sub.endpoint }).catch(() => null);
  await sub.unsubscribe();
}

/** Send a test notification to every device the signed-in person turned alerts on for. */
export const sendTestPush = () => call("/test");

/** After sign-in: if this browser already has alerts on, register it to whoever is signed in now. */
export async function syncPush() {
  try { if ((await pushState()) === "on") await enablePush(); } catch { /* not critical */ }
}

/** On sign-out: this browser stops getting the previous person's alerts (shared computers). */
export async function pushSignOut() {
  try {
    const reg = pushSupported() ? await registration() : null;
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) await call("/unsubscribe", { endpoint: sub.endpoint });
  } catch { /* not critical */ }
}
