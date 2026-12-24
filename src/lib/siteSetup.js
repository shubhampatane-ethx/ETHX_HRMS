// ERPNext setup for every module that needs more than standard ERPNext/HRMS: custom fields, change history
// (version tracking) and server-side rules as Server Scripts. Run by the Administrator from Admin › ERPNext Setup
// (or HR › Recruitment › Setup). Idempotent: running it again only adds or updates what is missing or outdated.
import { frappe } from "./api/frappeClient";
import { EMPLOYMENT_TYPE_RECORDS, RECRUITMENT_FIELDS, RECRUITMENT_PROPERTIES, RECRUITMENT_SCRIPTS, RECRUITMENT_TRACK, SOURCES } from "./recruitmentSetup";
import { TIMESHEET_FIELDS, TIMESHEET_SCRIPTS, TIMESHEET_TRACK } from "./timesheetSetup";
import { SECURITY_FIELDS, SECURITY_SCRIPTS, SECURITY_TRACK, SECURITY_PROPERTIES } from "./securitySetup";
import { INSURANCE_FIELDS, REQUEST_ROUTING_SCRIPTS, TEAM_PROPERTIES, TEAM_SCRIPTS } from "./teamSetup";
import { APPROVAL_FIELDS, APPROVAL_SCRIPTS, APPROVAL_TRACK } from "./approvalSetup";
import { ASSET_FIELDS, ASSET_ROLE_RECORDS, ASSET_SCRIPTS, ASSET_TRACK } from "./assetSetup";
import { OFFICE_FIELDS, OFFICE_SCRIPTS, OFFICE_TRACK } from "./officeSetup";
import { ATTENDANCE_FIELDS, ATTENDANCE_SCRIPTS } from "./attendanceSetup";
import { OFFICE_FIELDS as HOURS_FIELDS, OFFICE_SCRIPTS as HOURS_SCRIPTS } from "./officeHours";
import { ADVANCE_TRAVEL_FIELDS, ADVANCE_TRAVEL_SCRIPTS } from "./advanceTravelSetup";
import { COMMS_DOCTYPES, COMMS_FIELDS, COMMS_LEVEL_PERMS, COMMS_PROPERTIES, COMMS_SCRIPTS } from "./comms";
import { MODULE_DOCTYPES, MODULE_SCRIPTS } from "./modules";
import { ANALYTICS_DOCTYPES } from "./analytics";
import { INTEGRATION_RECORDS, INTEGRATION_SCRIPTS } from "./integrationSetup";
import { prepare as prepareDoctype } from "./doctypeSetup";
import { EMPLOYEE_LEVEL_PERMS, EMPLOYEE_RECORD_FIELDS, EMPLOYEE_RECORD_PROPERTIES, EMPLOYEE_RECORD_SCRIPTS, SIGNIN_FIELDS, SIGNIN_SCRIPTS } from "./peopleSetup";
import { CONTRACTOR_FIELDS, CONTRACTOR_PERMISSIONS, CONTRACTOR_RECORDS, CONTRACTOR_RETIRED_SCRIPTS, CONTRACTOR_SCRIPTS } from "./contractorSetup";
import { PAGE_ACCESS_FIELDS, PAGE_ACCESS_SCRIPTS } from "./pageAccessSetup";
import { FALLBACK_DOCTYPES } from "./doctypeSetup";
import { PRESETS } from "./rolePresets";
import { PROJECT_HR_PERMS, PROJECT_ROLE_DOCTYPES, PROJECT_ROLE_FIELDS, PROJECT_ROLE_SCRIPTS, PROJECT_ROLE_TRACK } from "./projectRoleSetup";
import { WEEKEND_SCRIPTS } from "./weekendSetup";
import { JOURNEY_DOCTYPES, JOURNEY_FIELDS, JOURNEY_SCRIPTS } from "./journeySetup";
import { KRA_DOCTYPES, KRA_SCRIPTS } from "./kraSetup";
import { LEAVE_TYPE_RECORDS, TRAINING_PROPERTIES, TRAINING_TRACK } from "./hrFixesSetup";
import { QA_PROPERTIES, QA_SCRIPTS } from "./qaFixesSetup";
import { PROJECT_FLOW_DOCTYPES, PROJECT_FLOW_FIELDS, PROJECT_FLOW_SCRIPTS } from "./projectFlowSetup";
import { PROJECT_WORK_DOCTYPES, PROJECT_WORK_FIELDS, PROJECT_WORK_SCRIPTS } from "./projectWorkSetup";
import { PROJECT_TIME_DOCTYPES, PROJECT_TIME_SCRIPTS } from "./projectTimeSetup";
import { PROJECT_CLOSE_SCRIPTS } from "./projectCloseSetup";
import { NOTIFY_SCRIPTS } from "./notifySetup";
import { PROFILE_DOCTYPES, PROFILE_FIELDS, PROFILE_SCRIPTS } from "./profileSetup";
import { RESIGNATION_DOCTYPES, RESIGNATION_FIELDS, RESIGNATION_SCRIPTS } from "./resignationSetup";
import { EXIT_CASE_MODULE } from "./exitCaseSetup";
import { LETTER_DOCTYPES, LETTER_FIELDS, LETTER_RECORDS } from "./offerLetter";
import { LEAVE_PLAN_DOCTYPES, LEAVE_PLAN_FIELDS } from "./leavePlanSetup";
import { HIERARCHY_SCRIPTS } from "./hierarchySetup";
import { EXPENSE_RUN_FIELDS, EXPENSE_RUN_SCRIPTS } from "./expenseRunSetup";

export const MODULES = [
  // First, so later modules can add fields to doctypes created here.
  { id: "doctypes", label: "Doctypes", doctypes: FALLBACK_DOCTYPES, fields: [], scripts: [], track: [] },
  { id: "recruitment", label: "Recruitment", records: [{ doctype: "Role", name: "Interviewer", what: "Interviewer role (for interview panels)", doc: { role_name: "Interviewer", desk_access: 1 } }, ...EMPLOYMENT_TYPE_RECORDS], fields: RECRUITMENT_FIELDS, scripts: RECRUITMENT_SCRIPTS, track: RECRUITMENT_TRACK, properties: RECRUITMENT_PROPERTIES },
  { id: "timesheets", label: "Timesheet Review", fields: TIMESHEET_FIELDS, scripts: TIMESHEET_SCRIPTS, track: TIMESHEET_TRACK, migrate: "ethx_migrate_timesheet_reviews" },
  { id: "security", label: "Security & Audit", fields: SECURITY_FIELDS, scripts: SECURITY_SCRIPTS, track: SECURITY_TRACK, properties: SECURITY_PROPERTIES },
  { id: "team", label: "Employee & Manager Self-service", fields: INSURANCE_FIELDS, scripts: [...TEAM_SCRIPTS, ...REQUEST_ROUTING_SCRIPTS], track: [], properties: TEAM_PROPERTIES },
  { id: "approvals", label: "Leave & Expense Approvals", fields: APPROVAL_FIELDS, scripts: APPROVAL_SCRIPTS, track: APPROVAL_TRACK },
  { id: "hierarchy", label: "Reporting Lines", fields: [], scripts: HIERARCHY_SCRIPTS, track: [] },
  { id: "expenseRun", label: "Expense Monthly Run", fields: EXPENSE_RUN_FIELDS, scripts: EXPENSE_RUN_SCRIPTS, track: [] },
  { id: "assets", label: "Asset Register", records: ASSET_ROLE_RECORDS, fields: ASSET_FIELDS, scripts: ASSET_SCRIPTS, track: ASSET_TRACK },
  { id: "offices", label: "Office Locations & Holidays", fields: OFFICE_FIELDS, scripts: OFFICE_SCRIPTS, track: OFFICE_TRACK },
  { id: "attendance", label: "Attendance", fields: ATTENDANCE_FIELDS, scripts: ATTENDANCE_SCRIPTS, track: [] },
  { id: "officeHours", label: "Office Hours per Company", fields: HOURS_FIELDS, scripts: HOURS_SCRIPTS, track: [] },
  { id: "advanceTravel", label: "Advances & Travel", fields: ADVANCE_TRAVEL_FIELDS, scripts: ADVANCE_TRAVEL_SCRIPTS, track: [] },
  { id: "modules", label: "Product Modules", doctypes: MODULE_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: [], scripts: MODULE_SCRIPTS, track: [] },
  { id: "analytics", label: "Analytics", doctypes: ANALYTICS_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: [], scripts: [], track: [] },
  { id: "integrations", label: "Integrations", records: INTEGRATION_RECORDS, fields: [], scripts: INTEGRATION_SCRIPTS, track: [] },
  { id: "comms", label: "Communication", doctypes: COMMS_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: COMMS_FIELDS, scripts: COMMS_SCRIPTS, track: [], properties: COMMS_PROPERTIES, levelPerms: COMMS_LEVEL_PERMS },
  // levelPerms are granted before properties are set, so HR never loses sight of PAN / Aadhaar in between.
  { id: "employeeRecords", label: "Employee Records", fields: EMPLOYEE_RECORD_FIELDS, scripts: EMPLOYEE_RECORD_SCRIPTS, track: [], properties: EMPLOYEE_RECORD_PROPERTIES, levelPerms: EMPLOYEE_LEVEL_PERMS },
  { id: "signin", label: "Sign-in Page", fields: SIGNIN_FIELDS, scripts: SIGNIN_SCRIPTS, track: [] },
  { id: "weekends", label: "Weekend Rules", fields: [], scripts: WEEKEND_SCRIPTS, track: [] },
  { id: "kra", label: "KRA Reviews", doctypes: KRA_DOCTYPES, fields: [], scripts: KRA_SCRIPTS, track: [] },
  { id: "leavePlans", label: "Leave Plans", doctypes: LEAVE_PLAN_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: LEAVE_PLAN_FIELDS, scripts: [], track: [] },
  { id: "journey", label: "Probation and Contracts", doctypes: JOURNEY_DOCTYPES, fields: JOURNEY_FIELDS, scripts: JOURNEY_SCRIPTS, track: [] },
  { id: "projectRoles", label: "Project Roles", doctypes: PROJECT_ROLE_DOCTYPES, fields: PROJECT_ROLE_FIELDS, scripts: PROJECT_ROLE_SCRIPTS, track: PROJECT_ROLE_TRACK, levelPerms: PROJECT_HR_PERMS },
  { id: "projectFlow", label: "Project Setup & Approval", doctypes: PROJECT_FLOW_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: PROJECT_FLOW_FIELDS, scripts: PROJECT_FLOW_SCRIPTS, track: ["Project"] },
  { id: "projectWork", label: "Project Tasks & Allocation", doctypes: PROJECT_WORK_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: PROJECT_WORK_FIELDS, scripts: PROJECT_WORK_SCRIPTS, track: ["Task"] },
  { id: "projectTime", label: "Project Time: Caps & Adjustments", doctypes: PROJECT_TIME_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: [], scripts: PROJECT_TIME_SCRIPTS, track: [] },
  { id: "projectClose", label: "Project Review, Billing & Closure", fields: [], scripts: PROJECT_CLOSE_SCRIPTS, track: [] },
  { id: "notify", label: "Notifications & Reminders", fields: [], scripts: NOTIFY_SCRIPTS, track: [] },
  { id: "profile", label: "Employee Profile: Family, Education, Previous Employers", doctypes: PROFILE_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: PROFILE_FIELDS, scripts: PROFILE_SCRIPTS, track: [] },
  { id: "resignations", label: "Resignations", doctypes: RESIGNATION_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), fields: RESIGNATION_FIELDS, scripts: RESIGNATION_SCRIPTS, track: [] },
  EXIT_CASE_MODULE,
  { id: "offerLetters", label: "Offer Letters", doctypes: LETTER_DOCTYPES.map((d) => ({ ...d, prepare: prepareDoctype })), records: LETTER_RECORDS, fields: LETTER_FIELDS, scripts: [], track: [] },
  { id: "pageAccess", label: "Page Access", fields: PAGE_ACCESS_FIELDS, scripts: PAGE_ACCESS_SCRIPTS, track: [] },
  { id: "contractors", label: "Contractors", records: CONTRACTOR_RECORDS, permissions: CONTRACTOR_PERMISSIONS, fields: CONTRACTOR_FIELDS, scripts: CONTRACTOR_SCRIPTS, retiredScripts: CONTRACTOR_RETIRED_SCRIPTS, track: [] },
  { id: "training", label: "Training Changes", fields: [], scripts: [], track: TRAINING_TRACK, properties: TRAINING_PROPERTIES },
  { id: "leaveTypes", label: "Leave Types", records: LEAVE_TYPE_RECORDS, fields: [], scripts: [], track: [] },
  { id: "qaFixes", label: "Data checks (QA fixes)", fields: [], scripts: QA_SCRIPTS, track: [], properties: QA_PROPERTIES },
];

const ALL_FIELDS = MODULES.flatMap((m) => m.fields);
const ALL_SCRIPTS = MODULES.flatMap((m) => m.scripts);
const ALL_TRACK = [...new Set(MODULES.flatMap((m) => m.track))];
const ALL_PROPS = MODULES.flatMap((m) => m.properties || []);
const PERM_API = "frappe.core.page.permission_manager.permission_manager";

/** Permissions at a higher permission level (field-level access) still missing: [{ ...grant, hasRow, missing }]. */
async function missingLevelPerms(grants) {
  const out = [];
  const byDoctype = {};
  for (const g of grants) {
    byDoctype[g.doctype] ||= await frappe.callMethod(`${PERM_API}.get_permissions`, { doctype: g.doctype }).catch(() => null);
    const mine = (byDoctype[g.doctype] || []).filter((r) => r.role === g.role && Number(r.permlevel) === g.permlevel && !Number(r.if_owner));
    const missing = g.perms.filter((ptype) => !mine.some((r) => Number(r[ptype]) === 1));
    if (missing.length) out.push({ ...g, hasRow: mine.length > 0, missing });
  }
  return out;
}

/** What a role still lacks from its preset: [{ doctype, hasRow, missing }]. */
async function missingRolePerms(role, preset) {
  const out = [];
  for (const p of preset) {
    const rows = await frappe.callMethod(`${PERM_API}.get_permissions`, { doctype: p.doctype }).catch(() => null);
    const mine = (rows || []).filter((r) => r.role === role && Number(r.permlevel) === 0 && !Number(r.if_owner));
    const missing = p.perms.filter((ptype) => !mine.some((r) => Number(r[ptype]) === 1));
    if (missing.length) out.push({ doctype: p.doctype, hasRow: mine.length > 0, missing });
  }
  return out;
}

const propKey = (p) => `${p.doc_type}:${p.field_name || ""}:${p.property}`;

export async function setupStatus() {
  const doctypeNames = MODULES.flatMap((m) => (m.doctypes || []).map((d) => d.name));
  // Every doctype a role preset needs: the ones the app can't create are reported (they come with ERPNext / HRMS).
  const required = [...new Set(Object.values(PRESETS).flat().map((p) => p.doctype))].filter((n) => !doctypeNames.includes(n));
  const [fields, setters, props, scripts, sources, doctypes] = await Promise.all([
    frappe.getList("Custom Field", { filters: [["dt", "in", [...new Set(ALL_FIELDS.map((f) => f.dt))]], ["fieldname", "in", ALL_FIELDS.map((f) => f.fieldname)]], fields: ["dt", "fieldname"], limit: 0 }).catch(() => null),
    frappe.getList("Property Setter", { filters: [["doc_type", "in", ALL_TRACK], ["property", "=", "track_changes"]], fields: ["doc_type", "value"], limit: 0 }).catch(() => null),
    ALL_PROPS.length ? frappe.getList("Property Setter", { filters: [["doc_type", "in", [...new Set(ALL_PROPS.map((p) => p.doc_type))]], ["property", "in", [...new Set(ALL_PROPS.map((p) => p.property))]]], fields: ["doc_type", "field_name", "property", "value"], limit: 0 }).catch(() => null) : Promise.resolve([]),
    frappe.getList("Server Script", { filters: [["name", "in", ALL_SCRIPTS.map((s) => s.name)]], fields: ["name", "disabled", "script"], limit: 0 }).catch(() => null),
    frappe.getList("Job Applicant Source", { fields: ["name"], limit: 0 }).catch(() => null),
    frappe.getList("DocType", { filters: [["name", "in", [...doctypeNames, ...required]]], fields: ["name"], limit: 0 }).catch(() => null),
  ]);
  const recordExists = {};
  for (const r of MODULES.flatMap((m) => m.records || [])) {
    recordExists[`${r.doctype}:${r.name}`] = await frappe.getList(r.doctype, { filters: [["name", "=", r.name]], fields: ["name"], limit: 1 }).then((x) => x.length > 0).catch(() => false);
  }
  const permGaps = {};
  for (const g of MODULES.flatMap((m) => m.permissions || [])) permGaps[g.role] = await missingRolePerms(g.role, g.preset);
  const levelGaps = {};
  for (const m of MODULES.filter((x) => x.levelPerms?.length)) levelGaps[m.id] = await missingLevelPerms(m.levelPerms);
  const have = new Set((fields || []).map((f) => `${f.dt}:${f.fieldname}`));
  const haveProps = new Map((props || []).map((p) => [propKey(p), String(p.value)]));
  // Compare the code ignoring line endings and trailing spaces: the server can store the same code with different ones.
  const norm = (code) => String(code || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).join("\n").trim();
  const scriptOk = (s) => Boolean((scripts || []).find((x) => x.name === s.name && !Number(x.disabled) && norm(x.script) === norm(s.script)));
  return {
    canRead: fields !== null,
    scriptsReadable: scripts !== null,
    modules: MODULES.map((m) => ({
      ...m,
      missingDoctypes: (m.doctypes || []).filter((d) => !(doctypes || []).some((x) => x.name === d.name || (d.skipIfPresent && x.name === d.skipIfPresent))),
      missingPermissions: (m.permissions || []).filter((g) => permGaps[g.role].length),
      missingLevelPerms: levelGaps[m.id] || [],
      missingRecords: (m.records || []).filter((r) => !recordExists[`${r.doctype}:${r.name}`]),
      missingFields: m.fields.filter((f) => !have.has(`${f.dt}:${f.fieldname}`)),
      untracked: setters === null ? m.track : m.track.filter((d) => !(setters || []).some((s) => s.doc_type === d && String(s.value) === "1")),
      missingProps: (m.properties || []).filter((p) => haveProps.get(propKey(p)) !== String(p.value)),
      scripts: m.scripts.map((s) => ({ ...s, installed: scriptOk(s) })),
    })),
    missingAppDoctypes: doctypes === null ? [] : required.filter((n) => !doctypes.some((d) => d.name === n)),
    missingSources: sources === null ? SOURCES : SOURCES.filter((s) => !(sources || []).some((x) => x.name === s)),
  };
}

const why = (e) => String(e?.response?.data?.exception || e?.response?.data?._server_messages || e?.message || "").replace(/\berpnext\b/gi, "HRMS").slice(0, 220);

export async function runSetup(onStep = () => {}) {
  const log = [];
  const step = (text, ok = true) => { log.push({ text, ok }); onStep([...log]); };
  const status = await setupStatus();
  let scriptsBlocked = false;

  for (const m of status.modules) {
    for (const d of m.missingDoctypes) {
      try {
        await frappe.createDoc("DocType", d.prepare ? await d.prepare(d.doc, frappe) : d.doc);
        step(`${m.label}: added - ${d.what}`);
        for (const row of d.seed || []) await frappe.createDoc(d.name, row);
      } catch (e) {
        step(`${m.label}: couldn't add ${d.name}: ${why(e)}`, false);
      }
    }
    for (const r of m.missingRecords) {
      try {
        await frappe.createDoc(r.doctype, r.doc);
        step(`${m.label}: added - ${r.what}`);
      } catch (e) {
        step(`${m.label}: couldn't add ${r.what}: ${why(e)}`, false);
      }
    }
    for (const g of m.missingPermissions) {
      try {
        for (const gap of await missingRolePerms(g.role, g.preset)) {
          if (!gap.hasRow) await frappe.callMethod(`${PERM_API}.add`, { parent: gap.doctype, role: g.role, permlevel: 0 });
          for (const ptype of gap.missing) await frappe.callMethod(`${PERM_API}.update`, { doctype: gap.doctype, role: g.role, permlevel: 0, ptype, value: 1 });
        }
        step(`${m.label}: ${g.what} granted`);
      } catch (e) {
        step(`${m.label}: couldn't grant ${g.what}: ${why(e)}`, false);
      }
    }
    for (const g of m.missingLevelPerms || []) {
      try {
        if (!g.hasRow) await frappe.callMethod(`${PERM_API}.add`, { parent: g.doctype, role: g.role, permlevel: g.permlevel });
        for (const ptype of g.missing) await frappe.callMethod(`${PERM_API}.update`, { doctype: g.doctype, role: g.role, permlevel: g.permlevel, ptype, value: 1 });
        step(`${m.label}: ${g.what}`);
      } catch (e) {
        step(`${m.label}: couldn't grant ${g.what}: ${why(e)}`, false);
      }
    }
    for (const f of m.missingFields) {
      try {
        await frappe.createDoc("Custom Field", f);
        step(`${m.label}: field added - ${f.dt} › ${f.label || f.fieldname}`);
      } catch (e) {
        step(`${m.label}: couldn't add ${f.dt} › ${f.fieldname}: ${why(e)}`, false);
      }
    }
    for (const dt of m.untracked) {
      try {
        await frappe.callMethod("frappe.client.insert", { doc: { doctype: "Property Setter", doctype_or_field: "DocType", doc_type: dt, property: "track_changes", property_type: "Check", value: "1" } });
        step(`${m.label}: change history switched on for ${dt}`);
      } catch (e) {
        step(`${m.label}: couldn't switch on change history for ${dt}: ${why(e)}`, false);
      }
    }
    for (const p of m.missingProps) {
      try {
        const existing = await frappe.getList("Property Setter", { filters: [["doc_type", "=", p.doc_type], ["field_name", "=", p.field_name || ""], ["property", "=", p.property]], fields: ["name"], limit: 1 });
        if (existing.length) await frappe.updateDoc("Property Setter", existing[0].name, { value: String(p.value) });
        else await frappe.callMethod("frappe.client.insert", { doc: { doctype: "Property Setter", doctype_or_field: p.field_name ? "DocField" : "DocType", doc_type: p.doc_type, field_name: p.field_name, property: p.property, property_type: p.property_type || "Int", value: String(p.value) } });
        step(`${m.label}: ${p.what}`);
      } catch (e) {
        step(`${m.label}: couldn't set ${p.doc_type}.${p.field_name} ${p.property}: ${why(e)}`, false);
      }
    }
    // Rules from an earlier design: without this they would keep running on the site.
    for (const name of m.retiredScripts || []) {
      try {
        if ((await frappe.getList("Server Script", { filters: [["name", "=", name]], fields: ["name"], limit: 1 })).length) {
          await frappe.deleteDoc("Server Script", name);
          step(`${m.label}: old rule removed - ${name}`);
        }
      } catch (e) {
        step(`${m.label}: couldn't remove the old rule "${name}": ${why(e)}`, false);
      }
    }
    for (const s of m.scripts.filter((x) => !x.installed)) {
      if (scriptsBlocked) break;
      try {
        const exists = await frappe.getList("Server Script", { filters: [["name", "=", s.name]], fields: ["name"], limit: 1 });
        const body = s.script_type === "API"
          ? { script_type: "API", api_method: s.api_method, allow_guest: s.allow_guest ? 1 : 0, script: s.script.trim(), disabled: 0 }
          : s.script_type === "Scheduler Event"
            ? { script_type: "Scheduler Event", event_frequency: s.event_frequency || "Daily", ...(s.cron_format ? { cron_format: s.cron_format } : {}), script: s.script.trim(), disabled: 0 }
            : s.script_type === "Permission Query"
              ? { script_type: "Permission Query", reference_doctype: s.reference_doctype, script: s.script.trim(), disabled: 0 }
              : { script_type: "DocType Event", reference_doctype: s.reference_doctype, doctype_event: s.doctype_event, script: s.script.trim(), disabled: 0 };
        if (exists.length) await frappe.updateDoc("Server Script", s.name, body);
        else await frappe.createDoc("Server Script", { name: s.name, __newname: s.name, ...body });
        step(`${m.label}: server rule installed - ${s.what}`);
      } catch (e) {
        const msg = why(e);
        if (/server script/i.test(msg) && /disabled|enable/i.test(msg)) {
          scriptsBlocked = true;
          step("Server-side rules are disabled. Ask your administrator to enable them, restart the service, and run setup again.", false);
        } else step(`${m.label}: couldn't install "${s.name}": ${msg}`, false);
      }
    }
    if (m.migrate && !scriptsBlocked) {
      try {
        const r = await frappe.callMethod(m.migrate);
        if (r && (r.timesheets || r.projects)) step(`${m.label}: migrated ${r.timesheets} timesheet(s) to the new review fields; ${r.projects} project(s) given their creator as project manager`);
      } catch (e) {
        step(`${m.label}: migration didn't run: ${why(e)}`, false);
      }
    }
  }
  for (const s of status.missingSources) {
    try {
      await frappe.createDoc("Job Applicant Source", { source_name: s });
      step(`Recruitment: candidate source added - ${s}`);
    } catch { /* already exists under another case, or no permission */ }
  }
  if (!log.length) step("Everything was already set up.");
  return log;
}

/** Are a module's custom fields installed? Screens use this to fall back or show a setup hint. */
export async function fieldsReady(doctype, fieldname) {
  try {
    await frappe.getList(doctype, { fields: ["name", fieldname], limit: 1 });
    return true;
  } catch {
    return false;
  }
}
