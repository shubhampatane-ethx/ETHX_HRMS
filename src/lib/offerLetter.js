// Offer letters made from company templates: HR picks a template, the candidate / opening / offer details fill in its
// {{Placeholders}}, HR can change any detail or the wording, an HR Manager approves the offer with the letter, and the
// letter goes out as a PDF on the company letterhead with the offer email.
//
// - Templates: HRMS 360 Letter Template (one per company, or one for every company), holding the letterhead (logo,
//   header line, footer), the letter wording, the signatory, and the email that carries the letter.
// - Each offer keeps its own copy: the wording with placeholders (custom_letter_body), the details HR typed over
//   (custom_letter_values) and the finished letter (custom_letter_html) - exactly what was approved and is sent.
// - The PDF is the "HRMS 360 Offer Letter" print format, which prints custom_letter_html; the header and footer
//   repeat on every page.
import { frappe } from "./api/frappeClient";
import { money } from "./employeePortal";
import { getClientScope } from "./clientScope";
import ETHX_LOGO from "../assets/ethx-letterhead.jpg?inline";

export const LETTER_TEMPLATE = "HRMS 360 Letter Template";
export const PRINT_FORMAT = "HRMS 360 Offer Letter";
export const MAX_LOGO_KB = 300;

/** Placeholders the app fills in. Anything else in {{Double_Braces}} becomes a detail HR types in. */
export const PLACEHOLDERS = [
  { key: "Candidate_Name", label: "Candidate Name", group: "Candidate" },
  { key: "First_Name", label: "First Name", group: "Candidate" },
  { key: "Candidate_Email", label: "Candidate Email", group: "Candidate" },
  { key: "Candidate_Phone", label: "Candidate Phone", group: "Candidate" },
  { key: "Candidate_Location", label: "Candidate Location", group: "Candidate" },
  { key: "Designation", label: "Designation", group: "Role" },
  { key: "Department", label: "Department", group: "Role" },
  { key: "Employment_Type", label: "Employment Type", group: "Role" },
  { key: "Work_Mode", label: "Work Mode", group: "Role" },
  { key: "Work_Location", label: "Work Location", group: "Role" },
  { key: "Company", label: "Company", group: "Role" },
  { key: "CTC", label: "Annual CTC", group: "Offer" },
  { key: "CTC_In_Words", label: "Annual CTC in Words", group: "Offer" },
  { key: "Monthly_CTC", label: "Monthly CTC", group: "Offer" },
  { key: "Joining_Date", label: "Joining Date", group: "Offer" },
  { key: "Offer_Date", label: "Offer Date", group: "Offer" },
  { key: "Acceptance_Deadline", label: "Acceptance Deadline", group: "Offer" },
  { key: "Reference_No", label: "Reference No.", group: "Offer" },
  { key: "Probation_Period", label: "Probation Period", group: "Terms" },
  { key: "Notice_Period", label: "Notice Period", group: "Terms" },
  { key: "Signatory_Name", label: "Signatory Name", group: "Terms" },
  { key: "Signatory_Designation", label: "Signatory Designation", group: "Terms" },
];
const KNOWN = new Map(PLACEHOLDERS.map((p) => [p.key, p]));
export const placeholderLabel = (key) => KNOWN.get(key)?.label || key.replace(/_/g, " ");

/* ------------------------------ default wording ------------------------------ */

const ETHX_FOOTER = "S No. 75/1, Manjari, Near Karan Bella Vista, Pune - 411023 | hr@ethxsoftcon.com";

const OFFER_BODY = `<table style="width:100%;border-collapse:collapse"><tbody><tr><td style="padding:0">Ref: {{Reference_No}}</td><td style="padding:0;text-align:right">Date: {{Offer_Date}}</td></tr></tbody></table>
<p><br></p>
<p><b>{{Candidate_Name}}</b><br>{{Candidate_Location}}<br>{{Candidate_Email}}</p>
<p style="text-align:center"><b><u>OFFER OF EMPLOYMENT</u></b></p>
<p>Dear {{First_Name}},</p>
<p>Congratulations! Further to your recent interviews, we are pleased to offer you the position of <b>{{Designation}}</b> in the {{Department}} team at <b>{{Company}}</b> on the terms and conditions set out below.</p>
<ol>
<li><b>Date of Joining:</b> You are expected to join on or before <b>{{Joining_Date}}</b>. Please report to HR at 10:00 AM on your first day.</li>
<li><b>Place of Work:</b> {{Work_Location}} ({{Work_Mode}}). Depending on business needs, you may be asked to work from another office or a client location.</li>
<li><b>Employment Type:</b> {{Employment_Type}}.</li>
<li><b>Compensation:</b> Your annual Cost to Company (CTC) will be <b>{{CTC}}</b> ({{CTC_In_Words}}), i.e. {{Monthly_CTC}} per month, subject to applicable statutory deductions. Your detailed salary structure will be shared at joining.</li>
<li><b>Probation:</b> You will be on probation for {{Probation_Period}} from your date of joining. On successful completion your employment will be confirmed in writing.</li>
<li><b>Notice Period:</b> During probation either party may end the employment with 15 days' notice. After confirmation the notice period is {{Notice_Period}}, or salary in lieu of notice, at the company's discretion.</li>
<li><b>Working Hours and Leave:</b> Working hours, holidays and leave are as per the company's policies, which may be updated from time to time.</li>
<li><b>Confidentiality:</b> You will keep confidential all information about the company, its clients and its employees during and after your employment, and you will not take up any other employment or business while employed with us.</li>
<li><b>Documents at Joining:</b> Please bring the originals and one self-attested copy of your educational certificates, relieving and experience letters from previous employers, last three months' salary slips, PAN card, Aadhaar card and two passport-size photographs.</li>
<li><b>Background Verification:</b> This offer is subject to satisfactory verification of your documents, references and background. Any information found to be incorrect may lead to withdrawal of this offer or termination of employment.</li>
</ol>
<p>This offer is valid until <b>{{Acceptance_Deadline}}</b>. Please sign the acceptance below and share a signed copy with us by that date to confirm your acceptance.</p>
<p>We look forward to welcoming you to Team ETHX and wish you a successful and rewarding journey with us.</p>
<p><br></p>
<p>For <b>{{Company}}</b></p>
<p><br><br></p>
<p><b>{{Signatory_Name}}</b><br>{{Signatory_Designation}}</p>
<hr>
<p style="text-align:center"><b><u>ACCEPTANCE</u></b></p>
<p>I, {{Candidate_Name}}, have read and understood the terms of this offer and accept the position of {{Designation}} with {{Company}}. I will join on {{Joining_Date}}.</p>
<p><br></p>
<table style="width:100%;border-collapse:collapse"><tbody><tr><td style="padding:0">Signature: ______________________</td><td style="padding:0;text-align:right">Date: ______________________</td></tr></tbody></table>`;

const SIGNATURE = `<p>Best Regards,<br><b>HR Team</b><br>{{Company}}<br><a href="https://www.ethxsoftcon.com">www.ethxsoftcon.com</a><br><i>Learn. Grow. Innovate.</i></p>`;

const OFFER_EMAIL = `<p>Dear {{Candidate_Name}},</p>
<p>Congratulations!</p>
<p>We are pleased to offer you the position of {{Designation}} at {{Company}}.</p>
<p>Please find attached your offer letter outlining the terms and conditions of your employment, compensation and joining details.</p>
<p>Kindly review the offer letter and share a signed copy as confirmation of your acceptance by {{Acceptance_Deadline}}.</p>
<p>We look forward to welcoming you to Team ETHX and wish you a successful and rewarding journey with us.</p>
${SIGNATURE}`;

const CONVERSION_BODY = OFFER_BODY
  .replace("<u>OFFER OF EMPLOYMENT</u>", "<u>CONFIRMATION OF PERMANENT EMPLOYMENT</u>")
  .replace(/<p>Congratulations! Further to your recent interviews[^<]*<b>\{\{Designation\}\}<\/b>[^<]*<b>\{\{Company\}\}<\/b>[^<]*<\/p>/, "<p>Congratulations! Your contribution and commitment during the internship programme have been appreciated, and we are pleased to offer you permanent employment as <b>{{Designation}}</b> in the {{Department}} team at <b>{{Company}}</b>, effective from <b>{{Joining_Date}}</b>, on the terms and conditions set out below.</p>")
  .replace("You are expected to join on or before <b>{{Joining_Date}}</b>. Please report to HR at 10:00 AM on your first day.", "Your permanent employment is effective from <b>{{Joining_Date}}</b>. Your service with the company continues without a break.")
  .replace(/<li><b>Documents at Joining:<\/b>[^]*?<\/li>\n/, "");

const CONVERSION_EMAIL = `<p>Dear {{Candidate_Name}},</p>
<p>Congratulations!</p>
<p>We are delighted to confirm your permanent employment with {{Company}}, effective from {{Joining_Date}}.</p>
<p>Your contribution and commitment during the internship programme have been appreciated, and we are happy to have you continue your journey with us as a permanent member of the team.</p>
<p>Please find your offer letter attached. Kindly review the details, sign the acknowledgment section and share the signed copy by {{Acceptance_Deadline}}.</p>
<p>Congratulations once again. We look forward to seeing you learn, grow and contribute further at {{Company}}.</p>
${SIGNATURE}`;

const letterhead = { logo: ETHX_LOGO, header_text: "STRICTLY PRIVATE & CONFIDENTIAL", footer_text: ETHX_FOOTER, signatory_designation: "HR Manager", probation_period: "6 months", notice_period: "60 days" };
export const DEFAULT_TEMPLATES = [
  { template_name: "Offer Letter", is_default: 1, ...letterhead, body: OFFER_BODY, email_subject: "Offer of Employment - {{Designation}} | {{Company}}", email_body: OFFER_EMAIL },
  { template_name: "Permanent Employment After Internship", is_default: 0, ...letterhead, body: CONVERSION_BODY, email_subject: "Congratulations and Welcome to {{Company}}!", email_body: CONVERSION_EMAIL },
];

/* ---------------------------------- setup ---------------------------------- */

const perm = (role, extra = {}) => ({ role, read: 1, write: 1, create: 1, print: 1, ...extra });

export const LETTER_DOCTYPES = [{
  name: LETTER_TEMPLATE,
  what: "Offer letter templates (letterhead, wording and email)",
  doc: {
    name: LETTER_TEMPLATE, module: "Custom", custom: 1, track_changes: 1, autoname: "field:template_name",
    permissions: [perm("System Manager", { delete: 1 }), perm("HR Manager", { delete: 1 }), perm("HR User")],
    fields: [
      { fieldname: "template_name", label: "Template Name", fieldtype: "Data", reqd: 1, unique: 1, in_list_view: 1 },
      { fieldname: "company", label: "Company (Blank = All Companies)", fieldtype: "Link", options: "Company", in_list_view: 1, in_standard_filter: 1 },
      { fieldname: "is_default", label: "Default for the Company", fieldtype: "Check", in_list_view: 1 },
      { fieldname: "letterhead_section", label: "Letterhead", fieldtype: "Section Break" },
      { fieldname: "logo", label: "Logo (Image Data)", fieldtype: "Long Text" },
      { fieldname: "header_text", label: "Header Text", fieldtype: "Data" },
      { fieldname: "footer_text", label: "Footer Text", fieldtype: "Small Text" },
      { fieldname: "terms_section", label: "Terms and Signatory", fieldtype: "Section Break" },
      { fieldname: "probation_period", label: "Probation Period", fieldtype: "Data" },
      { fieldname: "notice_period", label: "Notice Period", fieldtype: "Data" },
      { fieldname: "signatory_name", label: "Signatory Name", fieldtype: "Data" },
      { fieldname: "signatory_designation", label: "Signatory Designation", fieldtype: "Data" },
      { fieldname: "body_section", label: "Letter", fieldtype: "Section Break" },
      { fieldname: "body", label: "Letter Wording", fieldtype: "Code", options: "HTML", ignore_xss_filter: 1 },
      { fieldname: "email_section", label: "Email", fieldtype: "Section Break" },
      { fieldname: "email_subject", label: "Email Subject", fieldtype: "Data" },
      { fieldname: "email_body", label: "Email Message", fieldtype: "Code", options: "HTML", ignore_xss_filter: 1 },
    ],
  },
  seed: DEFAULT_TEMPLATES,
}];

export const LETTER_FIELDS = [
  { dt: "Job Offer", fieldname: "custom_letter_section", label: "Offer Letter", fieldtype: "Section Break", insert_after: "custom_joining_status", collapsible: 1 },
  { dt: "Job Offer", fieldname: "custom_letter_template", label: "Letter Template", fieldtype: "Link", options: LETTER_TEMPLATE, insert_after: "custom_letter_section" },
  { dt: "Job Offer", fieldname: "custom_letter_body", label: "Letter Wording", fieldtype: "Code", options: "HTML", ignore_xss_filter: 1, hidden: 1, insert_after: "custom_letter_template" },
  { dt: "Job Offer", fieldname: "custom_letter_values", label: "Letter Details Changed by HR", fieldtype: "Code", options: "JSON", hidden: 1, insert_after: "custom_letter_body" },
  { dt: "Job Offer", fieldname: "custom_letter_html", label: "Offer Letter", fieldtype: "Code", options: "HTML", ignore_xss_filter: 1, hidden: 1, insert_after: "custom_letter_values" },
];

const PRINT_HTML = `{%- if doc.get("custom_letter_html") -%}
{{ doc.custom_letter_html }}
{%- else -%}
<p>No offer letter has been prepared for {{ doc.applicant_name }} yet. Prepare it from HRMS 360 &rsaquo; Offers.</p>
{%- endif -%}`;

export const LETTER_RECORDS = [{
  doctype: "Print Format",
  name: PRINT_FORMAT,
  what: "Offer letter PDF (prints the letter prepared in HRMS 360 on the company letterhead)",
  doc: { name: PRINT_FORMAT, __newname: PRINT_FORMAT, doc_type: "Job Offer", module: "HR", standard: "No", custom_format: 1, print_format_type: "Jinja", disabled: 0, html: PRINT_HTML },
}];

/* --------------------------------- values --------------------------------- */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** 2026-10-01 → 01 October 2026 */
export function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const twoDigits = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const threeDigits = (n) => [n >= 100 && `${ONES[Math.floor(n / 100)]} Hundred`, n % 100 && twoDigits(n % 100)].filter(Boolean).join(" ");

/** 1250000 → "Rupees Twelve Lakh Fifty Thousand Only" (Indian numbering). */
export function rupeesInWords(amount) {
  let n = Math.round(Number(amount) || 0);
  if (!n) return "";
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${crore >= 100 ? threeDigits(crore) : twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return `Rupees ${parts.join(" ")} Only`;
}

const wholeMoney = (n) => money(n).replace(/\.00$/, "");
// "Engineering - ETHX" → "Engineering"
const stripAbbr = (s) => String(s || "").replace(/\s+-\s+[^-]+$/, "");

/** Details worked out from the offer, candidate, opening and template, before HR changes any of them. */
export function computedValues({ offer, applicant, opening, template }) {
  const name = offer?.applicant_name || applicant?.applicant_name || "";
  const ctc = Number(offer?.custom_ctc) || 0;
  const mode = opening?.custom_work_mode || "";
  return {
    Candidate_Name: name,
    First_Name: name.split(" ")[0] || "",
    Candidate_Email: offer?.applicant_email || applicant?.email_id || "",
    Candidate_Phone: applicant?.phone_number || "",
    Candidate_Location: applicant?.custom_location || "",
    Designation: offer?.designation || opening?.designation || "",
    Department: stripAbbr(opening?.department),
    Employment_Type: opening?.employment_type || "",
    Work_Mode: mode,
    Work_Location: mode === "Remote" ? "Remote" : opening?.location || "",
    Company: offer?.company || opening?.company || "",
    CTC: ctc ? wholeMoney(ctc) : "",
    CTC_In_Words: rupeesInWords(ctc),
    Monthly_CTC: ctc ? wholeMoney(Math.round(ctc / 12)) : "",
    Joining_Date: longDate(offer?.custom_joining_date),
    Offer_Date: longDate(offer?.offer_date),
    Acceptance_Deadline: longDate(offer?.custom_valid_till),
    Reference_No: offer?.name || "",
    Probation_Period: template?.probation_period || "",
    Notice_Period: template?.notice_period || "",
    Signatory_Name: template?.signatory_name || "HR Team",
    Signatory_Designation: template?.signatory_designation || "",
  };
}

/** Placeholders used in some text, in order of first use. */
export function placeholdersIn(...texts) {
  const out = [];
  for (const t of texts) for (const m of String(t || "").matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export const escapeHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Details a letter can do without: when empty they're dropped, with the line break after them. */
export const OPTIONAL = new Set(["Candidate_Location", "Candidate_Phone"]);
const has = (values, k) => values[k] !== undefined && String(values[k]).trim() !== "";

/** Fill placeholders; ones without a value are left as {{Name}} so they stand out (optional ones are dropped). */
export function fill(html, values) {
  return String(html || "").replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}(\s*<br\s*\/?>)?/g, (m, k, br = "", at, all) => {
    if (has(values, k)) {
      // "Pvt. Ltd." before a full stop in the wording: don't print "Ltd.."
      const v = String(values[k]).trim();
      return escapeHtml(!br && v.endsWith(".") && all[at + m.length] === "." ? v.slice(0, -1) : v) + br;
    }
    return OPTIONAL.has(k) ? "" : `{{${k}}}${br}`;
  });
}
export const missingIn = (html, values) => placeholdersIn(html).filter((k) => !OPTIONAL.has(k) && !has(values, k));

/* ------------------------------ editor content ------------------------------ */

const ALLOWED = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "SPAN", "DIV", "A", "HR", "FONT"]);
const STYLE_OK = /^(text-align|font-weight|font-style|text-decoration|width|border-collapse|padding|margin|vertical-align)$/;

/** Keep only simple formatting from the editor (no scripts, images, event handlers or pasted page styles). */
export function cleanHtml(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
  const walk = (node) => {
    for (const el of [...node.children]) {
      if (!ALLOWED.has(el.tagName)) {
        if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "IMG", "SVG", "VIDEO", "AUDIO", "LINK", "META", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT"].includes(el.tagName)) el.remove();
        else { walk(el); el.replaceWith(...el.childNodes); }
        continue;
      }
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n === "style") {
          const kept = a.value.split(";").map((d) => d.trim()).filter((d) => { const [p, v = ""] = d.split(":"); return p && STYLE_OK.test(p.trim().toLowerCase()) && !/url\(|expression|javascript/i.test(v); });
          if (kept.length) el.setAttribute("style", kept.join(";")); else el.removeAttribute("style");
        } else if (n === "href" && el.tagName === "A" && /^(https?:|mailto:)/i.test(a.value.trim())) {
          // keep
        } else if (!(n === "colspan" || n === "rowspan")) el.removeAttribute(a.name);
      }
      walk(el);
    }
  };
  walk(doc.body.firstChild);
  return doc.body.firstChild.innerHTML;
}

/* ------------------------------ the letter page ------------------------------ */

const safeLogo = (s) => (/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(String(s || "")) ? s : "");

/**
 * The finished letter for printing. The header and footer use HRMS's PDF header / footer blocks so they repeat on
 * every page; ".print-format" margins set the PDF page margins (and are cancelled on screen).
 */
export function letterDocument(template, filledBody) {
  const logo = safeLogo(template?.logo);
  return `<style>
.print-format { margin-top: 34mm; margin-bottom: 22mm; margin-left: 18mm; margin-right: 18mm; }
body .print-format { margin: 0 !important; padding: 0 !important; max-width: none !important; }
.hl-body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1f2328; }
.hl-body p { margin: 0 0 7pt; }
.hl-body ol, .hl-body ul { margin: 0 0 7pt; padding-left: 18pt; }
.hl-body li { margin: 0 0 5pt; }
.hl-body table { width: 100%; border-collapse: collapse; }
.hl-body td, .hl-body th { vertical-align: top; }
.hl-body hr { border: 0; border-top: 1px dashed #9aa0a6; margin: 12pt 0; }
.hl-body a { color: #1f2328; }
</style>
<div id="header-html" class="visible-pdf"><table style="width:100%;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif"><tr><td style="vertical-align:bottom;padding:0">${logo ? `<img src="${logo}" style="height:14mm;width:auto" alt="">` : ""}</td><td style="vertical-align:bottom;text-align:right;padding:0;color:#60646C;font-size:8.5pt;font-weight:bold;letter-spacing:.3pt">${escapeHtml(template?.header_text || "")}</td></tr></table><div style="border-bottom:1px solid #c9ccd1;margin-top:2.5mm"></div></div>
<div class="hl-body">${filledBody}</div>
<div id="footer-html" class="visible-pdf"><div style="border-top:1px solid #c9ccd1;padding-top:2mm;text-align:center;color:#60646C;font-family:Arial,Helvetica,sans-serif;font-size:8pt">${escapeHtml(template?.footer_text || "")}</div></div>`;
}

/** The letter as an A4 page for on-screen preview; unfilled placeholders are highlighted. */
export function previewDocument(letterHtml) {
  const marked = String(letterHtml || "").replace(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g, '<mark class="hl-missing">{{$1}}</mark>');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
html { background: #e9ebef; } body { margin: 0; padding: 20px 0; }
.sheet { width: 210mm; min-height: 297mm; margin: 0 auto; background: #fff; box-shadow: 0 1px 8px rgba(0,0,0,.18); padding: 10mm 18mm 10mm; box-sizing: border-box; display: flex; flex-direction: column; }
#header-html { margin-bottom: 9mm; } .hl-body { flex: 1; } #footer-html { margin-top: 12mm; }
.hl-missing { background: #fff1c2; color: #8a5a00; border-radius: 2px; padding: 0 2px; }
@media (max-width: 840px) { body { padding: 8px; } .sheet { width: auto; min-height: 0; padding: 18px; } }
</style></head><body><div class="sheet">${marked}</div></body></html>`;
}

/** Open the letter preview in a new browser tab (for a full-size look or printing). */
export function openPreviewTab(letterHtml) {
  const url = URL.createObjectURL(new Blob([previewDocument(letterHtml)], { type: "text/html" }));
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* --------------------------------- records --------------------------------- */

const TEMPLATE_FIELDS = ["name", "template_name", "company", "is_default", "logo", "header_text", "footer_text", "probation_period", "notice_period", "signatory_name", "signatory_designation", "body", "email_subject", "email_body", "modified"];

/** Templates usable for a company: its own and the all-company ones, the company's default first. */
export async function listLetterTemplates(company) {
  const rows = await frappe.getList(LETTER_TEMPLATE, { fields: TEMPLATE_FIELDS, limit: 0, orderBy: "template_name asc" });
  const usable = company ? rows.filter((t) => !t.company || t.company === company) : rows;
  const rank = (t) => (Number(t.is_default) ? 0 : 2) + (t.company ? 0 : 1);
  return usable.sort((a, b) => rank(a) - rank(b));
}

// Checked by reading the templates themselves: HR accounts can't read the DocType list, so asking it always said "not set up".
export const templatesReady = () => frappe.getList(LETTER_TEMPLATE, { fields: ["name"], limit: 1 }).then(() => true).catch((e) => e?.response?.status === 403);

/** Whose templates to show: the company given, else the super admin's chosen client, else the only company the person can see. */
export async function templateCompany(company) {
  if (company) return company;
  if (getClientScope()) return getClientScope();
  const rows = await frappe.getList("Company", { fields: ["name"], limit: 2 }).catch(() => []);
  return rows.length === 1 ? rows[0].name : null;
}

export async function saveLetterTemplate(existing, data) {
  const doc = { ...data, body: cleanHtml(data.body), email_body: cleanHtml(data.email_body), logo: safeLogo(data.logo), is_default: data.is_default ? 1 : 0 };
  // One default per company (or one for all companies).
  if (doc.is_default) {
    const others = await frappe.getList(LETTER_TEMPLATE, { filters: [["is_default", "=", 1], ["company", doc.company ? "=" : "is", doc.company || "not set"]], fields: ["name"], limit: 0 });
    for (const o of others) if (o.name !== existing?.name) await frappe.updateDoc(LETTER_TEMPLATE, o.name, { is_default: 0 });
  }
  if (existing) {
    delete doc.template_name; // the name is the record's id
    return frappe.updateDoc(LETTER_TEMPLATE, existing.name, doc);
  }
  return frappe.createDoc(LETTER_TEMPLATE, doc);
}

/** Read a picked logo as image data kept with the template (so the PDF never depends on a file link). */
export function readLogo(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) return reject(new Error("Use a PNG, JPG, GIF or WebP image."));
    if (file.size > MAX_LOGO_KB * 1024) return reject(new Error(`The logo must be ${MAX_LOGO_KB} KB or smaller.`));
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read the image."));
    r.readAsDataURL(file);
  });
}

/* ------------------------------ an offer's letter ------------------------------ */

export const parseOverrides = (s) => { try { const v = s ? JSON.parse(s) : {}; return v && typeof v === "object" ? v : {}; } catch { return {}; } };

/** Everything needed to prepare, check or send an offer's letter. */
export async function loadLetterContext(offerName) {
  const offer = await frappe.getDoc("Job Offer", offerName);
  const applicant = await frappe.getDoc("Job Applicant", offer.job_applicant).catch(() => null);
  const openingName = offer.custom_job_opening || applicant?.job_title;
  const opening = openingName ? await frappe.getDoc("Job Opening", openingName).catch(() => null) : null;
  const templates = await listLetterTemplates(offer.company).catch(() => []);
  const template = templates.find((t) => t.name === offer.custom_letter_template) || templates[0] || null;
  return { offer, applicant, opening, templates, template };
}

/** The values for a letter: worked out from the records, with HR's changes on top. */
export function letterValues(ctx, template, overrides) {
  return { ...computedValues({ ...ctx, template }), ...Object.fromEntries(Object.entries(overrides || {}).filter(([, v]) => String(v ?? "").trim() !== "")) };
}

/** The letter as it would be now from the offer's saved wording and details (to spot a letter gone stale). */
export function currentLetter(ctx) {
  const { offer, template } = ctx;
  if (!offer.custom_letter_body || !template) return null;
  return letterDocument(template, fill(offer.custom_letter_body, letterValues(ctx, template, parseOverrides(offer.custom_letter_values))));
}

export function saveOfferLetter(offer, { template, body, overrides, html }) {
  return frappe.updateDoc("Job Offer", offer.name, { custom_letter_template: template, custom_letter_body: body, custom_letter_values: JSON.stringify(overrides || {}), custom_letter_html: html });
}

/** The offer email from the template, filled in. */
export function letterEmail(template, values) {
  return {
    subject: fill(template?.email_subject || "Offer of Employment - {{Designation}}", values).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'),
    message: fill(template?.email_body || OFFER_EMAIL, values),
  };
}

export const offerPdfUrl = (o) => `/api/method/frappe.utils.print_format.download_pdf?doctype=Job%20Offer&name=${encodeURIComponent(o.name)}&format=${encodeURIComponent(PRINT_FORMAT)}&no_letterhead=1`;
