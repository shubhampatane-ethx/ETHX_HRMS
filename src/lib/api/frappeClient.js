import axios from "axios";
import { COMPANY_DOCTYPES, filtersMentionCompany, getClientScope } from "../clientScope";

/**
 * Thin client around the Frappe/ERPNext REST API.
 *
 * ERPNext (built on the Frappe framework) exposes:
 *   POST /api/method/login                    -> session-cookie login
 *   GET  /api/method/frappe.auth.get_logged_user
 *   GET  /api/method/frappe.client.get_list    -> generic doctype list
 *   GET/POST/PUT/DELETE /api/resource/<DocType>[/<name>]
 *
 * We use session-cookie auth (not API key/secret) because this is a
 * browser-based frontend with real logged-in users, not a server-to-server
 * integration. Frappe issues an httpOnly `sid` cookie on login and expects
 * the `X-Frappe-CSRF-Token` header on mutating requests thereafter.
 *
 * In dev, vite.config.js proxies /api -> your ERPNext site so the cookie is
 * same-origin. In production, deploy this frontend behind the same domain
 * as your ERPNext site (or a reverse proxy) for the same reason - Frappe's
 * session cookies do not play well with cross-site requests.
 */

const client = axios.create({
  baseURL: "/api",
  withCredentials: true,
  // Never wait forever on a slow/unreachable ERPNext server - fail with a clear error instead.
  timeout: 20000,
  headers: {
    "Content-Type": "application/json",
    // Belt-and-braces: tell any cache (browser, proxy) never to reuse a
    // response. GET requests here have no per-user query param, so after
    // switching accounts in the same tab a cached response for the PREVIOUS
    // user could otherwise be served back for the new session - this is
    // what caused "logged in as Administrator but app shows HR data".
    "Cache-Control": "no-store, no-cache, must-revalidate",
    Pragma: "no-cache",
  },
});

let csrfToken = null;
let csrfPromise = null;

const MUTATING = ["post", "put", "patch", "delete"];
const isLoginCall = (url = "") => url.includes("/method/login");

client.interceptors.request.use(async (config) => {
  if (MUTATING.includes(config.method) && !isLoginCall(config.url)) {
    // The token lives only in memory, so after a page refresh it is gone even though the
    // session cookie is still valid. Fetch it lazily before the first write.
    if (!csrfToken) await refreshCsrfToken();
    if (csrfToken) config.headers["X-Frappe-CSRF-Token"] = csrfToken;
  }
  // Cache-bust every request with a unique query param as a second layer of
  // defense on top of the Cache-Control header above (some intermediary
  // proxies/browsers ignore no-store for GETs unless the URL itself changes).
  config.params = { ...(config.params || {}), _: Date.now() };
  return config;
});

client.interceptors.response.use(
  (res) => res,
  async (err) => {
    const cfg = err.config;
    // Stale token (session rotated, other tab logged in again): refresh once and retry.
    if (err.response?.data?.exc_type === "CSRFTokenError" && cfg && !cfg._csrfRetried) {
      cfg._csrfRetried = true;
      csrfToken = null;
      await refreshCsrfToken();
      return client(cfg);
    }
    // Don't treat every 403 as "session expired" - a logged-in user can get
    // a 403 from a specific doctype's permission rules (e.g. HR/Employee
    // users lacking access to some field/doctype) without their session
    // being invalid. Only bounce to /login for a true auth failure.
    const isPermissionError = err.response?.data?.exc_type === "PermissionError";
    if (err.response?.status === 403 && !isPermissionError) {
      window.dispatchEvent(new CustomEvent("frappe:unauthorized"));
    }
    return Promise.reject(err);
  }
);

async function login(usr, pwd) {
  // This ERPNext site's login endpoint accepts form data (resource endpoints
  // continue to use JSON). Sending JSON results in Frappe's "Invalid request
  // body" response, even with valid credentials.
  const res = await client.post("/method/login", new URLSearchParams({ usr, pwd }), {
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  await refreshCsrfToken();
  return res.data;
}

async function logout() {
  try {
    await client.post("/method/logout");
  } finally {
    csrfToken = null;
  }
}

const CSRF_PATTERNS = [/"csrf_token":\s*"([a-f0-9]+)"/i, /csrf_token\s*=\s*"([a-f0-9]+)"/i, /name="csrf_token"\s+value="([a-f0-9]+)"/i];

/**
 * Frappe doesn't reliably expose a dedicated whitelisted "give me a CSRF
 * token" API endpoint across versions - the token normally only travels
 * embedded in a full page's boot script. So once logged in, we fetch a
 * server-rendered page (same session cookie applies) and pull the token out of
 * it. /app is the desk (System Users); /me is the website page every logged-in
 * user can open, so portal-only Employee logins still get a token.
 * Concurrent callers share one in-flight fetch.
 */
function refreshCsrfToken() {
  if (csrfPromise) return csrfPromise;
  csrfPromise = (async () => {
    let token = null;
    for (const path of ["/app", "/me"]) {
      try {
        const res = await fetch(`${path}?_=${Date.now()}`, { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(8000) });
        const html = await res.text();
        for (const re of CSRF_PATTERNS) {
          const m = html.match(re);
          if (m) { token = m[1]; break; }
        }
        if (token) break;
      } catch {
        /* try the next page */
      }
    }
    csrfToken = token;
    return token;
  })().finally(() => { csrfPromise = null; });
  return csrfPromise;
}

async function getLoggedUser() {
  const res = await client.get("/method/frappe.auth.get_logged_user");
  return res.data.message; // e.g. "priya@company.com" or "Guest"
}

/**
 * Roles for the given user, read off their own User document's "roles"
 * child table rather than querying the Has Role doctype directly - regular
 * (non-admin) users don't have list permission on Has Role, but every user
 * can read their own User doc.
 */
async function getUserRoles(user) {
  const doc = await getDoc("User", user);
  return (doc.roles || []).map((r) => r.role);
}

/** Generic doctype list, e.g. getList("Employee", { filters, fields, limit }) */
// Newer ERPNext refuses the whole list when one column isn't readable for this login ("Field not permitted in query:
// interview_round"). The column is dropped and the list asked for again, so the page still loads without it.
const refusedField = (e) => {
  const d = e?.response?.data || {};
  const m = String(d._server_messages || d.exception || d.message || "").match(/Field not permitted in query:\s*([\w`.]+)/);
  return m ? m[1].replace(/`/g, "").split(".").pop() : "";
};

// Doctypes that turned out not to have a company field on this site, so the client scope is left off them.
const unscoped = new Set();

// The super admin's chosen client narrows lists of company records to that company (lib/clientScope.js). Pass
// allCompanies: true for the few views that compare clients. If a site's doctype has no company field, the list is
// asked for again without it and the doctype is remembered.
async function getList(doctype, opts = {}) {
  const client = opts.allCompanies ? null : getClientScope();
  if (!client || !COMPANY_DOCTYPES.has(doctype) || unscoped.has(doctype) || filtersMentionCompany(opts.filters)) return getListFields(doctype, opts);
  const filters = Array.isArray(opts.filters) || !opts.filters ? [...(opts.filters || []), ["company", "=", client]] : { ...opts.filters, company: client };
  try {
    return await getListFields(doctype, { ...opts, filters });
  } catch (e) {
    const rows = await getListFields(doctype, opts);
    unscoped.add(doctype);
    if (import.meta.env.DEV) console.warn(`[client scope] ${doctype} can't be narrowed to a company`, e);
    return rows;
  }
}

async function getListFields(doctype, opts = {}) {
  let fields = opts.fields || ["name"];
  for (;;) {
    try {
      return await getListOnce(doctype, { ...opts, fields });
    } catch (e) {
      const field = refusedField(e);
      if (!field || !fields.includes(field) || fields.length < 2) throw e;
      fields = fields.filter((f) => f !== field);
    }
  }
}

// The server refuses request lines over 4094 bytes (gunicorn's default), so a list whose filters don't fit comfortably
// in the URL (e.g. setup checking ~150 custom fields by name) is sent as a POST instead.
const MAX_QUERY = 3000;

async function getListOnce(doctype, { filters = [], fields = ["name"], limit = 20, orderBy, parent, groupBy }) {
  const params = {
    doctype,
    filters: JSON.stringify(filters),
    fields: JSON.stringify(fields),
    limit_page_length: limit,
    // totals per value, e.g. fields ["status as k", "count(name) as n"] with groupBy "status" (analytics)
    ...(orderBy ? { order_by: orderBy } : {}),
    ...(groupBy ? { group_by: groupBy } : {}),
    // child tables (e.g. Training Event Employee) need their parent doctype for non-admin users
    ...(parent ? { parent } : {}),
  };
  const long = new URLSearchParams(params).toString().length > MAX_QUERY;
  const res = long
    ? await client.post("/method/frappe.client.get_list", params)
    : await client.get("/method/frappe.client.get_list", { params });
  return res.data.message;
}

async function getDoc(doctype, name) {
  const res = await client.get(`/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`);
  return res.data.data;
}

// Background activity. Every save runs through tracked(): it counts as busy for at least MIN_BUSY_MS (so a quick
// save never flickers), and once it finishes the screens that show data reload themselves (see onDataChanged).
// Nothing is drawn for it here.
const MIN_BUSY_MS = 200;
let busyCount = 0;
let changeTimer = null;
const changeListeners = new Set();
const busyListeners = new Set();

/** Call fn after a save has finished (bursts of saves are merged into one call). Returns an unsubscribe function. */
export function onDataChanged(fn) {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

/** Call fn(true) when saving starts and fn(false) when nothing is saving any more. Returns an unsubscribe function. */
export function onBusyChange(fn) {
  busyListeners.add(fn);
  return () => busyListeners.delete(fn);
}

function announceChange() {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => changeListeners.forEach((fn) => fn()), MIN_BUSY_MS);
}

async function tracked(work) {
  if (busyCount === 0) busyListeners.forEach((fn) => fn(true));
  busyCount += 1;
  const started = Date.now();
  try {
    return await work();
  } finally {
    const wait = Math.max(0, MIN_BUSY_MS - (Date.now() - started));
    setTimeout(() => {
      busyCount -= 1;
      if (busyCount === 0) busyListeners.forEach((fn) => fn(false));
      announceChange();
    }, wait);
  }
}

async function createDoc(doctype, doc) {
  return tracked(async () => {
    const res = await client.post(`/resource/${encodeURIComponent(doctype)}`, doc);
    return res.data.data;
  });
}

async function updateDoc(doctype, name, doc) {
  return tracked(async () => {
    const res = await client.put(`/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`, doc);
    return res.data.data;
  });
}

async function deleteDoc(doctype, name) {
  return tracked(async () => {
    await client.delete(`/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`);
  });
}

/** Call a whitelisted server method, e.g. custom app APIs under my_hrms.api.* */
async function callMethod(method, params = {}) {
  const res = await client.post(`/method/${method}`, params);
  return res.data.message;
}

/** Submit a (draft) document: pass the full doc as returned by getDoc. */
async function submitDoc(doc) {
  return tracked(async () => {
    const res = await client.post("/method/frappe.client.submit", { doc });
    return res.data.message;
  });
}

/** Cancel a submitted document (docstatus 1 -> 2). */
async function cancelDoc(doctype, name) {
  return tracked(async () => {
    const res = await client.post("/method/frappe.client.cancel", { doctype, name });
    return res.data.message;
  });
}

// Large photos and scans (JPEG / WebP over 1 MB) are resized to at most 2400 px and re-encoded before they are sent,
// which usually cuts them to a fraction of the size and makes uploading and opening them much quicker. PDFs, Word files,
// PNGs (logos, screenshots) and small images are sent as they are. If shrinking fails or doesn't help, the original goes.
const SHRINKABLE = /^image\/(jpeg|webp)$/i;
const SHRINK_MIN_BYTES = 1024 * 1024;
const SHRINK_MAX_SIDE = 2400;

export async function shrinkImage(file) {
  if (!(file instanceof Blob) || !file.name || !SHRINKABLE.test(file.type) || file.size < SHRINK_MIN_BYTES || typeof createImageBitmap !== "function") return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, SHRINK_MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
    canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.(jpe?g|webp)$/i, "")}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}

/** Upload a browser File and (optionally) attach it to a document. */
async function uploadFile(file, { doctype, docname, isPrivate = true, folder, allowDuplicate = false } = {}) {
  return tracked(() => uploadFileNow(file, { doctype, docname, isPrivate, folder, allowDuplicate }));
}

async function uploadFileNow(file, { doctype, docname, isPrivate = true, folder, allowDuplicate = false } = {}) {
  file = await shrinkImage(file);
  // The same file (size and format) already on this record or in this folder isn't stored a second time.
  if (!allowDuplicate && ((doctype && docname) || folder)) {
    const ext = (String(file.name).match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toLowerCase();
    const where = doctype && docname ? [["attached_to_doctype", "=", doctype], ["attached_to_name", "=", docname]] : [["folder", "=", folder]];
    const same = await getList("File", { filters: [...where, ["file_size", "=", file.size], ["is_folder", "=", 0]], fields: ["file_name", "creation"], limit: 20 }).catch(() => []);
    const copy = same.find((f) => (String(f.file_name).match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toLowerCase() === ext);
    if (copy) {
      const [y, m, d] = String(copy.creation || "").slice(0, 10).split("-");
      const err = new Error("duplicate file");
      err.userMessage = `This file is already uploaded as "${copy.file_name}"${d ? ` (${d}/${m}/${y})` : ""}. Delete that one first if you want to upload it again.`;
      err.duplicate = true;
      throw err;
    }
  }
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("is_private", isPrivate ? "1" : "0");
  if (folder) form.append("folder", folder);
  if (doctype && docname) {
    form.append("doctype", doctype);
    form.append("docname", docname);
  }
  const res = await client.post("/method/upload_file", form, { headers: { "Content-Type": "multipart/form-data" } });
  return res.data.message;
}

/**
 * Upload several files at the same time (a few in parallel instead of one after another). Never throws: returns
 * { ok: [uploaded File records], failed: [{ file, error }] } so the caller decides what a failure means.
 */
async function uploadFiles(files, options = {}, concurrency = 3) {
  const list = [...(files || [])];
  const ok = [];
  const failed = [];
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const file = list[next];
      next += 1;
      try { ok.push(await uploadFile(file, options)); } catch (error) { failed.push({ file, error }); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return { ok, failed };
}

/**
 * Ask ERPNext to email a password reset link (works signed out). Returns ERPNext's answer: "not found" or "disabled"
 * for an unknown / disabled account, otherwise the link was sent.
 */
async function resetPassword(user) {
  const res = await client.post("/method/frappe.core.doctype.user.user.reset_password", { user });
  return res.data.message;
}

/** Change the signed-in user's own password (needs the current password). */
async function changePassword(oldPassword, newPassword) {
  const res = await client.post("/method/frappe.core.doctype.user.user.update_password", {
    old_password: oldPassword,
    new_password: newPassword,
    logout_all_sessions: 0,
  });
  return res.data.message;
}

export const frappe = {
  client,
  refreshCsrfToken,
  login,
  logout,
  getLoggedUser,
  getUserRoles,
  getList,
  getDoc,
  createDoc,
  updateDoc,
  deleteDoc,
  callMethod,
  submitDoc,
  cancelDoc,
  uploadFile,
  uploadFiles,
  resetPassword,
  changePassword,
};