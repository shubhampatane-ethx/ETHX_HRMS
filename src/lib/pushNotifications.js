// Desktop (system) notifications. The browser shows them in the Windows / macOS notification panel through the
// service worker in public/sw.js. The server sends them; this file only asks permission and registers the device.
import { frappe } from "./api/frappeClient";

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || "";

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(base64Url) {
  const padded = base64Url.padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), "=").replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** "unsupported" | "blocked" | "on" | "off" for this browser and this user's device. */
export async function pushState() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub ? "on" : "off";
}

/** Ask for permission, register the service worker and save this device's subscription on the server. */
export async function enablePush() {
  if (!pushSupported()) throw new Error("This browser doesn't support desktop notifications.");
  if (!VAPID_PUBLIC_KEY) throw new Error("Desktop notifications aren't set up yet. The VITE_VAPID_PUBLIC_KEY setting is missing.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked. Allow them in the browser's site settings and try again.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  await frappe.callMethod("ethx_push.api.ethx_push_subscribe", { subscription: JSON.stringify(sub), device: navigator.userAgent.slice(0, 140) });
  return sub;
}

/** Stop desktop notifications on this device. */
export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;
  await frappe.callMethod("ethx_push.api.ethx_push_unsubscribe", { endpoint: sub.endpoint }).catch(() => null);
  await sub.unsubscribe();
}
