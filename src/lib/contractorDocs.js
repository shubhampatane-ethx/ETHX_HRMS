// Contractor paperwork kept once for the company: the Statement of Work, the NDA and the Contractor Information Form.
// The SOW goes to a contractor by email with the NDA and the form attached. The NDA and the form are never sent alone.
import { frappe } from "./api/frappeClient";
import { CONTRACTOR_DOC_FOLDER, ensureContractorDocFolder } from "./employeePortal";
import { emailDocument } from "./recruitment";

export const CONTRACTOR_DOCS = [
  { key: "sow", label: "Statement of Work", short: "SOW" },
  { key: "nda", label: "Non-Disclosure Agreement", short: "NDA" },
  { key: "form", label: "Contractor Information Form", short: "Contractor Form" },
];

const prefixOf = (doc) => `ETHX - ${doc.label}`;

/** The stored file for each document (the newest one when there are several), by key. */
export async function listContractorDocs() {
  const files = await frappe.getList("File", {
    filters: [["folder", "=", CONTRACTOR_DOC_FOLDER], ["is_folder", "=", 0]],
    fields: ["name", "file_name", "file_url", "creation"],
    orderBy: "creation desc",
    limit: 0,
  }).catch(() => []);
  const out = {};
  for (const doc of CONTRACTOR_DOCS) {
    out[doc.key] = files.find((f) => String(f.file_name || "").startsWith(prefixOf(doc))) || null;
  }
  return out;
}

/** Store (or replace) one of the three documents. The stored name keeps the document's label. */
export async function uploadContractorDoc(doc, file) {
  await ensureContractorDocFolder();
  const old = (await frappe.getList("File", {
    filters: [["folder", "=", CONTRACTOR_DOC_FOLDER], ["is_folder", "=", 0]],
    fields: ["name", "file_name"],
    limit: 0,
  }).catch(() => [])).filter((f) => String(f.file_name || "").startsWith(prefixOf(doc)));
  const ext = (file.name.match(/\.[A-Za-z0-9]+$/) || [""])[0];
  const renamed = new File([file], `${prefixOf(doc)}${ext}`, { type: file.type });
  const saved = await frappe.uploadFile(renamed, { isPrivate: true, folder: CONTRACTOR_DOC_FOLDER, allowDuplicate: true });
  for (const f of old) await frappe.deleteDoc("File", f.name).catch(() => null);
  return saved;
}

/** Email the SOW to a contractor with the NDA and the Contractor Information Form attached. */
export async function sendSowPack(applicant, { subject, message }) {
  const docs = await listContractorDocs();
  if (!docs.sow) throw new Error("Upload the Statement of Work first.");
  const attached = [docs.sow, docs.nda, docs.form].filter(Boolean).map((f) => f.name);
  return emailDocument({
    doctype: "Job Applicant",
    name: applicant.name,
    to: applicant.email_id,
    subject,
    message,
    printFormat: false,
    files: attached,
  });
}
