// One way to show files everywhere in the app (employee documents, policies, lifecycle attachments, offer formats,
// register files): a clear title, the document type, format, size, date and who uploaded it, an in-app preview,
// download and delete, a search box for long lists, and copies of the same file flagged as duplicates.
import { useMemo, useState } from "react";
import { Copy, Download, Eye, File, FileImage, FileSpreadsheet, FileText, Globe, Lock, Search, Trash2 } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { dmy, dmyHm, errMsg, useAsync } from "../../lib/employeePortal";
import { Modal } from "../employee/EmployeeShell";
import { confirmDialog, notify } from "./dialogs";

export const fileExt = (name) => (String(name || "").match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toLowerCase();
const IMAGE = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg"];
const SHEET = ["xls", "xlsx", "csv", "ods"];
const WORD = ["doc", "docx", "odt", "rtf", "txt"];
const KIND = (ext) => (ext === "pdf" ? ["PDF", FileText, "#dc2626"] : IMAGE.includes(ext) ? ["Image", FileImage, "#2563eb"] : SHEET.includes(ext) ? ["Sheet", FileSpreadsheet, "#16a34a"] : WORD.includes(ext) ? ["Word", FileText, "#1d4ed8"] : ["File", File, "#64748b"]);

/** "PAN Card - 65666 (1).pdf" -> { type: "PAN Card", title: "65666 (1)" }; a name without a type prefix keeps its title. */
export function splitFileName(name) {
  const base = String(name || "").replace(/\.[^.]+$/, "");
  const m = base.match(/^(.{2,40}?) - (.+)$/);
  return m ? { type: TYPE_FIX[m[1].trim().toLowerCase()] || m[1].trim(), title: m[2].trim() } : { type: "", title: base };
}
// Types saved before accented letters and brackets were kept in file names.
const TYPE_FIX = { rsum: "Résumé", "identity proof aadhaar": "Identity Proof (Aadhaar)", "appointment offer letter": "Appointment / Offer Letter", "experience relieving letter": "Experience / Relieving Letter" };
/** A readable title: underscores as spaces, without the " (1)" a browser adds to a re-downloaded file. */
export const readable = (s) => String(s || "").replace(/_+/g, " ").replace(/\s*\(\d+\)$/, "").replace(/\s+/g, " ").trim();
export const fileSize = (b) => { const n = Number(b) || 0; return !n ? "" : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`; };
/** Two uploads are the same file when the size and format match (names often differ by a "(1)"). */
const sameKey = (f) => (Number(f.file_size) ? `${f.file_size}.${fileExt(f.file_name)}` : `n:${String(f.file_name).toLowerCase()}`);

/** Later copies of a file already in the list. The copy in use (inUse = its URL, e.g. the profile photo) or else the first upload is kept as the original. */
export function duplicatesOf(files, inUse) {
  const seen = new Map(); const dup = new Map();
  const order = (f) => (inUse && f.file_url === inUse ? "0" : "1") + String(f.creation);
  for (const f of [...files].sort((a, b) => order(a).localeCompare(order(b)))) {
    const k = sameKey(f);
    if (seen.has(k)) dup.set(f.name, seen.get(k)); else seen.set(k, f);
  }
  return dup; // name -> original
}

/** Names for the uploaders' emails (employees' names where this account can read them). */
function usePeople(owners) {
  const key = [...new Set(owners.filter(Boolean))].sort().join(",");
  const q = useAsync(() => (key ? frappe.getList("Employee", { filters: [["user_id", "in", key.split(",")]], fields: ["user_id", "employee_name"], limit: 0 }).catch(() => []) : Promise.resolve([])), [key]);
  return useMemo(() => new Map((q.data || []).map((e) => [String(e.user_id).toLowerCase(), e.employee_name])), [q.data]);
}
const personOf = (people, email) => (email === "Administrator" ? "Administrator" : people.get(String(email || "").toLowerCase()) || String(email || "").split("@")[0].replace(/[._]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));

/** View an image or PDF inside the app; other formats download. */
export function FilePreview({ file, onClose }) {
  const ext = fileExt(file.file_name);
  const { type, title } = splitFileName(file.file_name);
  return (
    <Modal title={[type, readable(title)].filter(Boolean).join(" · ")} onClose={onClose} wide>
      <div className="space-y-3">
        <div className="flex max-h-[70vh] min-h-[300px] items-center justify-center overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)]">
          {IMAGE.includes(ext) ? <img src={file.file_url} alt={title} className="max-h-[68vh] max-w-full object-contain" />
            : ext === "pdf" ? <iframe title={title} src={file.file_url} className="h-[68vh] w-full rounded-lg" />
              : <p className="p-8 text-center text-[13px] text-[var(--color-text-muted)]">This format can't be shown here. Download it to open it.</p>}
        </div>
        <div className="flex justify-end"><a href={file.file_url} download={file.file_name} className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-red)] px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-[var(--color-red-hover)]"><Download size={14} /> Download</a></div>
      </div>
    </Modal>
  );
}

const ACTION = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2.5 text-[12px] font-medium text-[var(--color-text)] transition-colors hover:border-[var(--color-red-deep)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-red)]/40";
const DANGER = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-2.5 text-[12px] font-medium text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-red-hover)] hover:bg-[var(--color-red-wash)] hover:text-[var(--color-red-hover)] disabled:opacity-50";

/**
 * The file list. files: File records (name, file_name, file_url, creation, and where known file_size, owner, is_private).
 * onDelete(file) deletes one (the list asks first); canDelete(file) hides Delete for files the user may not remove.
 * titleOf(file) overrides the shown title; extra(file) adds content on the right (e.g. an acknowledgement).
 */
export function FileList({ files, inUse, onDelete, canDelete = () => true, showBy = true, showAccess = true, empty = "No files yet.", titleOf, extra, dateLabel = "" }) {
  const [q, setQ] = useState("");
  const [viewing, setViewing] = useState(null);
  const [busy, setBusy] = useState("");
  const people = usePeople(showBy ? files.map((f) => f.owner) : []);
  const dups = useMemo(() => duplicatesOf(files, inUse), [files, inUse]);
  const rows = files.map((f) => {
    const { type, title } = splitFileName(f.file_name);
    return { f, type, title: titleOf ? titleOf(f) : readable(title) || f.file_name, ext: fileExt(f.file_name) };
  });
  const needle = q.trim().toLowerCase();
  const shown = needle ? rows.filter((r) => `${r.title} ${r.type} ${r.f.file_name} ${r.ext}`.toLowerCase().includes(needle)) : rows;
  const removable = [...dups.keys()].map((n) => files.find((f) => f.name === n)).filter((f) => f && onDelete && canDelete(f));

  async function remove(f, ask = true) {
    if (ask && !(await confirmDialog({ title: "Delete File", message: `Delete ${f.file_name}? It can't be recovered.`, confirmLabel: "Delete", danger: true }))) return false;
    setBusy(f.name);
    try { await onDelete(f); return true; }
    catch (x) { notify({ tone: "error", title: "Couldn't Delete the File", message: errMsg(x) }); return false; }
    finally { setBusy(""); }
  }
  async function removeDuplicates() {
    if (!(await confirmDialog({ title: "Delete Duplicates", message: `Delete ${removable.length} duplicate cop${removable.length === 1 ? "y" : "ies"}? The first upload of each file is kept.`, confirmLabel: "Delete Duplicates", danger: true }))) return;
    let n = 0;
    for (const f of removable) if (await remove(f, false)) n += 1;
    if (n) notify({ tone: "success", title: "Duplicates Deleted", message: `${n} cop${n === 1 ? "y" : "ies"} removed.` });
  }

  if (!files.length) return <p className="py-4 text-[12.5px] text-[var(--color-text-muted)]">{empty}</p>;
  return (
    <div className="space-y-3">
      {(files.length > 5 || removable.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {files.length > 5 ? (
            <label className="relative block w-full sm:w-72">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-faint)]" />
              <input aria-label="Search Files" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files" className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] py-1.5 pl-8 pr-3 text-[12.5px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]" />
            </label>
          ) : <span />}
          {removable.length > 0 && <button type="button" onClick={removeDuplicates} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-amber)]/50 bg-[var(--color-surface-2)] px-3 text-[12px] font-medium text-[var(--color-amber)] hover:bg-[var(--color-amber)]/10"><Copy size={13} /> Delete {removable.length} Duplicate{removable.length === 1 ? "" : "s"}</button>}
        </div>
      )}
      {shown.length === 0 ? <p className="py-3 text-[12.5px] text-[var(--color-text-muted)]">No files match "{q}".</p> : (
        <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {shown.map(({ f, type, title, ext }) => {
            const [kind, Icon, color] = KIND(ext);
            const original = dups.get(f.name);
            const meta = [ext ? ext.toUpperCase() : kind, fileSize(f.file_size), dateLabel ? `${dateLabel} ${dmy(f.creation)}` : dmyHm(f.creation), showBy && f.owner ? `by ${personOf(people, f.owner)}` : ""].filter(Boolean);
            return (
              <li key={f.name} className="flex flex-wrap items-center gap-3 px-3 py-2.5 hover:bg-[var(--color-surface-2)]/50">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: `color-mix(in srgb, ${color} 12%, transparent)`, color }}><Icon size={17} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => setViewing(f)} title={f.file_name} className="max-w-full truncate text-left text-[13.5px] font-semibold text-[var(--color-text)] hover:text-[var(--color-red-hover)] hover:underline">{title}</button>
                    {type && !titleOf && <span className="rounded-full bg-[var(--color-red-wash)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--color-red-hover)]">{type}</span>}
                    {original && <span title={`Same file as the one uploaded ${dmyHm(original.creation)}`} className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold text-[var(--color-amber)]" style={{ background: "color-mix(in srgb, var(--color-amber) 14%, transparent)" }}>Duplicate</span>}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-[var(--color-text-muted)]">
                    {meta.map((m, i) => <span key={i}>{i ? "· " : ""}{m}</span>)}
                    {showAccess && f.is_private !== undefined && <span className="inline-flex items-center gap-1">· {Number(f.is_private) ? <><Lock size={11} /> Private</> : <><Globe size={11} /> Public</>}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {extra?.(f)}
                  <button type="button" onClick={() => setViewing(f)} className={ACTION}><Eye size={13} /> View</button>
                  <a href={f.file_url} download={f.file_name} className={ACTION}><Download size={13} /> Download</a>
                  {onDelete && canDelete(f) && <button type="button" disabled={busy === f.name} onClick={() => remove(f)} className={DANGER}><Trash2 size={13} /> {busy === f.name ? "Deleting…" : "Delete"}</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {viewing && <FilePreview file={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** Before uploading: the same file (size and format) already in `existing`, so it isn't stored twice. */
export function sameFileIn(file, existing) {
  const ext = fileExt(file.name);
  return (existing || []).find((f) => Number(f.file_size) === file.size && fileExt(f.file_name) === ext) || null;
}
export const duplicateError = (copy) => {
  const e = new Error("duplicate");
  e.userMessage = `This file is already uploaded as "${copy.file_name}"${copy.creation ? ` (${dmy(copy.creation)})` : ""}. Delete that one first if you want to upload it again.`;
  return e;
};
