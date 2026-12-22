// The project lifecycle phases every project's tasks are filed under. The same names are in
// server/git_sync/git_sync/sync.py (PHASES): an issue joins a phase through its GitHub label or milestone.
import { frappe } from "./api/frappeClient";

export const PROJECT_PHASES = [
  "Phase 0 - Requirement Gathering & Planning",
  "Phase 1 - Solution Design & Architecture",
  "Phase 2 - Development & Execution",
  "Phase 3 - Testing & Quality Assurance",
  "Phase 4 - Deployment & Go-Live",
  "Phase 5 - Services & Maintenance",
];

/** Creates the phase group tasks a project doesn't have yet. `tasks` is the project's current task list. */
export async function ensureProjectPhases(projectName, tasks) {
  const have = new Set((tasks || []).filter((t) => Number(t.is_group) === 1).map((t) => t.subject));
  for (const subject of PROJECT_PHASES) {
    if (have.has(subject)) continue;
    await frappe.createDoc("Task", { subject, project: projectName, is_group: 1 });
  }
}
