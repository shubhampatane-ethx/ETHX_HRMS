// The ETHX recruitment process (ETHX Softcon / HRMS › Recruitment Process Flowchart), step by step.
//
//   Receive requirement & select hiring type → Review & approve requirement and JD → Source CVs & check duplicates
//   → Screen & shortlist → then one of two paths:
//     Internal · ETHX:  ETHX interview → HR round & negotiation → Final selection & approval → Release offer & record
//                       acceptance → Employment documentation → Confirm joining → ETHX orientation & onboarding
//     External · Client: ETHX internal interview → Submit profile to client → Client interview round(s) → Review client
//                       decision (Hold / Selected / Rejected) → Client confirmation & commercial approval → SOW / NDA
//                       → Offer / engagement & acceptance → Documents / verification / BGV → Confirm joining
//                       → Client / project onboarding
//   → Update requirement status (keep open for unfilled positions, close when all are filled).
//
// The hiring type lives on the requisition and the opening (custom_hiring_type). Each candidate's progress is kept in
// custom_flow on the Job Applicant (JSON: step id → { on, by, note, ...details }), and the coarse pipeline stage
// (custom_ethx_stage) is moved along with it so boards, reports and ERPNext stay in step. Steps that the app already
// does elsewhere (interviews, offers, hiring, onboarding) are read from those records instead of being ticked by hand.
import { frappe } from "./api/frappeClient";
import { isoDate, nowStamp } from "./employeePortal";
import { addComment, moveStage, stageOf } from "./recruitment";

export const HIRING_TYPES = ["Internal - ETHX", "External - Client"];
export const isExternal = (rec) => String(rec?.custom_hiring_type || "").startsWith("External");
export const hiringTypeLabel = (rec) => (isExternal(rec) ? "External · Client" : "Internal · ETHX");
export const PATH_TONE = { internal: "#a8203a", external: "#1f4e79" };
export const pathOf = (opening) => (isExternal(opening) ? "external" : "internal");

// Requirement-level steps (done on the requisition / opening, shown on every candidate for context).
export const REQUIREMENT_STEPS = [
  { id: "requirement", label: "Receive requirement & select hiring type", sub: "Internal – ETHX / External – Client" },
  { id: "approve", label: "Review & approve requirement and JD", sub: "Validate role, skills, budget and openings" },
];

// Candidate-level steps shared by both paths.
const COMMON = [
  { id: "source", label: "Source CVs & check for duplicates", sub: "Assign recruiter and link CVs to the requirement" },
  { id: "screen", label: "Screen & shortlist candidates", sub: "Check JD fit and confirm interest", stage: "Shortlisted" },
];

export const INTERNAL_STEPS = [
  ...COMMON,
  { id: "ethx_interview", label: "ETHX interview", sub: "Technical / functional rounds and feedback" },
  { id: "hr_round", label: "HR round & negotiation", sub: "Confirm compensation, notice period and joining date" },
  { id: "final_selection", label: "Final selection & required approval", sub: "Approve selection and offer terms", stage: "Selected", approval: true },
  { id: "offer", label: "Release offer & record acceptance", sub: "Track candidate response" },
  { id: "documentation", label: "Employment documentation", sub: "Contractual: SOW / NDA where applicable · Permanent: collect and verify documents / BGV" },
  { id: "joining", label: "Confirm joining", sub: "Record actual joining date and create HRMS employee record" },
  { id: "onboarding", label: "ETHX orientation & onboarding" },
];

export const EXTERNAL_STEPS = [
  ...COMMON,
  { id: "ethx_interview", label: "ETHX internal interview", sub: "Record feedback and clear profile for client submission" },
  { id: "submit_client", label: "Submit profile to client", sub: "Confirm candidate consent and record submission" },
  { id: "client_interview", label: "Client interview round(s)", sub: "Capture client interview feedback" },
  { id: "client_decision", label: "Review client decision", sub: "Hold / Feedback pending · Selected · Rejected" },
  { id: "client_confirmation", label: "Client confirmation & commercial approval", sub: "Confirm engagement terms and required approvals", approval: true },
  { id: "agreements", label: "Complete SOW / NDA or required agreements" },
  { id: "offer", label: "Offer / engagement & acceptance", sub: "Record HR negotiation and candidate response as applicable" },
  { id: "documents", label: "Candidate documents / verification / BGV", sub: "Apply the relevant employment checklist" },
  { id: "joining", label: "Confirm joining", sub: "Record actual joining date" },
  { id: "onboarding", label: "Client / project onboarding" },
];

export const FINAL_STEP = { id: "requirement_status", label: "Update requirement status", sub: "Keep open for unfilled positions. Close when all openings are filled." };
export const stepsFor = (path) => (path === "external" ? EXTERNAL_STEPS : INTERNAL_STEPS);

// Document checklists (Employment documentation / Candidate documents / BGV).
export const DOC_CHECKLISTS = {
  Permanent: ["Identity proof (Aadhaar / Passport)", "PAN card", "Address proof", "Education certificates", "Previous employment - relieving / experience letters", "Last 3 payslips", "Bank details", "Photograph", "Background verification (BGV) initiated", "BGV cleared"],
  Contractual: ["Identity proof (Aadhaar / Passport)", "PAN card", "SOW signed", "NDA signed", "Bank details", "Background verification (BGV) cleared, if required"],
};
export const AGREEMENTS = ["SOW signed", "NDA signed", "Client-specific agreements (if any)"];

/* --------------------------------- reading --------------------------------- */

export function readFlow(applicant) {
  try {
    const f = JSON.parse(applicant?.custom_flow || "{}");
    return f && typeof f === "object" ? f : {};
  } catch {
    return {};
  }
}
/** Has the Administrator installed the flow fields yet? (getDoc returns every field, null when empty.) */
export const flowInstalled = (applicant) => Boolean(applicant) && Object.prototype.hasOwnProperty.call(applicant, "custom_flow");

/**
 * Where a candidate stands: every step with done / current / upcoming, plus the path, the client decision and
 * whether the process has ended (rejected / withdrawn / hired-and-onboarded).
 * ctx = { opening, requisition, interviews, offers, employee, onboarding }
 */
export function flowState(applicant, ctx = {}) {
  const path = pathOf(ctx.opening);
  const flow = readFlow(applicant);
  const steps = stepsFor(path);
  const stage = stageOf(applicant);
  const ints = ctx.interviews || [];
  const offer = (ctx.offers || []).find((o) => o.docstatus === 1 && o.status === "Accepted") || (ctx.offers || []).find((o) => o.docstatus < 2);
  const req = ctx.requisition;
  const past = (s) => ["Shortlisted", "Interview", "Selected", "Offer", "Hired"].indexOf(stage) >= ["Shortlisted", "Interview", "Selected", "Offer", "Hired"].indexOf(s);

  // Steps the app already knows about from other records.
  const auto = {
    source: true,
    screen: ["Shortlisted", "Interview", "Selected", "Offer", "Hired"].includes(stage),
    ethx_interview: ints.some((i) => i.docstatus === 1 && i.status === "Cleared"),
    final_selection: path === "internal" && past("Selected") && flow.final_selection?.on,
    offer: offer?.docstatus === 1 && offer.status === "Accepted",
    joining: Boolean(ctx.employee),
    onboarding: ctx.onboarding?.boarding_status === "Completed",
    client_decision: flow.client_decision?.decision === "Selected",
  };
  // A step recorded further along means everything before it was passed (e.g. a candidate on client hold was screened).
  const furthest = steps.reduce((n, s, i) => (flow[s.id]?.on || auto[s.id] ? i : n), -1);
  steps.forEach((s, i) => { if (i < furthest && !auto[s.id]) auto[s.id] = true; });
  const done = (id) => Boolean(flow[id]?.on) || Boolean(auto[id]);
  const ended = ["Rejected", "Withdrawn"].includes(stage) ? stage : null;
  const onHold = stage === "Hold" || flow.client_decision?.decision === "Hold";
  let current = null;
  const rows = steps.map((s) => {
    const d = done(s.id);
    if (!d && !current && !ended) current = s.id;
    return { ...s, done: d, data: flow[s.id] || null, auto: !flow[s.id]?.on && Boolean(auto[s.id]) };
  });
  rows.forEach((r) => { r.state = r.done ? "done" : r.id === current ? "current" : "upcoming"; });
  const requirement = [
    { ...REQUIREMENT_STEPS[0], state: ctx.opening ? "done" : "upcoming", data: ctx.opening ? { note: hiringTypeLabel(ctx.opening) + (ctx.opening.custom_client ? ` · ${ctx.opening.custom_client}` : "") } : null },
    { ...REQUIREMENT_STEPS[1], state: !req || req.status === "Open & Approved" || req.status === "Filled" ? "done" : "current", data: req ? { note: `${req.name} · ${req.status}${req.custom_approved_by ? ` by ${req.custom_approved_by}` : ""}` } : { note: "Approved project - opening created directly" } },
  ];
  return { path, flow, steps: rows, requirement, current, currentStep: rows.find((r) => r.id === current) || null, ended, onHold, offer, followUp: flow.client_decision?.follow_up || applicant?.custom_follow_up_on || null, complete: !ended && !current };
}

/* --------------------------------- writing --------------------------------- */

const STEP_STAGE = { screen: "Shortlisted", ethx_interview: "Interview", submit_client: "Interview", client_interview: "Interview", final_selection: "Selected", client_confirmation: "Selected" };

/**
 * Record a step as done (with its details), note it on the candidate's timeline and move the pipeline stage on
 * when the step implies it. `details` is kept as-is in custom_flow (e.g. { decision, follow_up } or { checklist }).
 */
export async function completeStep(applicant, stepId, details = {}, { label } = {}) {
  const fresh = await frappe.getDoc("Job Applicant", applicant.name);
  const flow = readFlow(fresh);
  flow[stepId] = { ...(flow[stepId] || {}), ...details, on: details.on || nowStamp() };
  const patch = { custom_flow: JSON.stringify(flow) };
  if (details.follow_up !== undefined) patch.custom_follow_up_on = details.follow_up || null;
  await frappe.updateDoc("Job Applicant", applicant.name, patch);
  const text = `Process: ${label || stepId} ✓${details.note ? ` · ${details.note}` : ""}`;
  try { await addComment("Job Applicant", applicant.name, text); } catch { /* the version history still has it */ }
  const target = STEP_STAGE[stepId];
  const order = ["Applied", "Screening", "Shortlisted", "Interview", "Selected", "Offer", "Hired"];
  const now = stageOf(fresh);
  if (target && order.indexOf(target) > order.indexOf(now) && !["Hired", "Rejected", "Withdrawn"].includes(now)) {
    try { await moveStage({ ...fresh, custom_flow: patch.custom_flow }, target, { note: `${label || stepId} done` }); } catch { /* the step is saved */ }
  }
  return flow;
}

/** Re-open a step (undo a tick). */
export async function reopenStep(applicant, stepId, label) {
  const fresh = await frappe.getDoc("Job Applicant", applicant.name);
  const flow = readFlow(fresh);
  delete flow[stepId];
  await frappe.updateDoc("Job Applicant", applicant.name, { custom_flow: JSON.stringify(flow), ...(stepId === "client_decision" ? { custom_follow_up_on: null } : {}) });
  try { await addComment("Job Applicant", applicant.name, `Process: ${label || stepId} reopened`); } catch { /* ignore */ }
}

/** The client's decision: Hold (with a follow-up date), Selected or Rejected. */
export async function recordClientDecision(applicant, { decision, follow_up, note, reason }) {
  await completeStep(applicant, "client_decision", { decision, follow_up: decision === "Hold" ? follow_up : null, note }, { label: `Client decision: ${decision}` });
  const fresh = await frappe.getDoc("Job Applicant", applicant.name);
  if (decision === "Hold") await moveStage(fresh, "Hold", { reason: reason || note || "Client feedback pending", note: follow_up ? `Follow up on ${follow_up}` : "" });
  if (decision === "Selected") await moveStage(fresh, "Selected", { note: note || "Selected by the client" });
  if (decision === "Rejected") await moveStage(fresh, "Rejected", { reason: reason || "Rejected by the client", note });
}

/* --------------------------- requirement status --------------------------- */

/**
 * How full a requirement is: vacancies, joined (employee created / joining confirmed), accepted but not yet joined,
 * and whether it can be closed. Keep open for unfilled positions; close when all openings are filled.
 */
export async function requirementStatus(opening) {
  const vacancies = Number(opening?.vacancies || opening?.planned_vacancies || 0);
  const apps = await frappe.getList("Job Applicant", { filters: [["job_title", "=", opening.name]], fields: ["name", "custom_ethx_stage", "status"], limit: 0 }).catch(() => []);
  const names = apps.map((a) => a.name);
  let joined = 0;
  let accepted = 0;
  if (names.length) {
    const [emps, offers] = await Promise.all([
      frappe.getList("Employee", { filters: [["job_applicant", "in", names]], fields: ["name", "job_applicant"], limit: 0 }).catch(() => []),
      frappe.getList("Job Offer", { filters: [["job_applicant", "in", names], ["docstatus", "=", 1], ["status", "=", "Accepted"]], fields: ["name", "job_applicant", "custom_joining_status"], limit: 0 }).catch(() => []),
    ]);
    const joinedSet = new Set([...emps.map((e) => e.job_applicant), ...apps.filter((a) => a.custom_ethx_stage === "Hired").map((a) => a.name)]);
    joined = joinedSet.size;
    accepted = offers.filter((o) => !joinedSet.has(o.job_applicant) && !["No-show", "Withdrawn"].includes(o.custom_joining_status)).length;
  }
  const open = Math.max(vacancies - joined, 0);
  return { vacancies, joined, accepted, open, filled: vacancies > 0 && joined >= vacancies, candidates: apps.length };
}

/** Close the opening and mark its requisition Filled (step "Update requirement status"). */
export async function closeRequirement(opening, note) {
  await frappe.updateDoc("Job Opening", opening.name, { status: "Closed", closed_on: isoDate() });
  if (opening.job_requisition) {
    try { await frappe.updateDoc("Job Requisition", opening.job_requisition, { status: "Filled", completed_on: isoDate(), custom_decision_note: note || "All openings filled" }); } catch { /* requisition may be locked */ }
  }
}
