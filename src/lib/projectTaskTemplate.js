// The default task list every new project starts with. The Administrator edits it (Admin › Settings › Default Task List);
// it is stored as JSON on the Project & Time Rules record. A project gets these tasks when it is created, and its
// managers can add, change or remove them on the project's Tasks page afterwards.
import { frappe } from "./api/frappeClient";
import { PROJECT_SETTINGS } from "./projectFlowSetup";
import { TASK_TYPES } from "./projectRoleSetup";

export const STANDARD_TASK_LIST = [
  { subject: "Requirements and planning", type: "Development", hours: 8 },
  { subject: "Design", type: "Development", hours: 16 },
  { subject: "Core development", type: "Development", hours: 80 },
  { subject: "Integration", type: "Development", hours: 16 },
  { subject: "Test cases and QA", type: "Testing", hours: 24 },
  { subject: "Regression testing", type: "Testing", hours: 16 },
  { subject: "Client acceptance testing", type: "Testing", hours: 8 },
  { subject: "Bug fixing and add-ons", type: "Bug Fixing & Add-ons", hours: 24 },
  { subject: "Deployment and handover", type: "Bug Fixing & Add-ons", hours: 8 },
];

/** Keeps only usable rows: a subject, a known task type and non-negative planned hours. */
export function cleanTaskList(list) {
  return (Array.isArray(list) ? list : [])
    .map((t) => ({ subject: String(t?.subject || "").trim().slice(0, 140), type: TASK_TYPES.includes(t?.type) ? t.type : "Development", hours: Math.max(0, Number(t?.hours) || 0) }))
    .filter((t) => t.subject);
}

/** The current default list (the standard one until the Administrator saves their own). */
export async function getDefaultTaskList() {
  try {
    const d = await frappe.getDoc(PROJECT_SETTINGS, PROJECT_SETTINGS);
    const saved = d?.default_task_list ? JSON.parse(d.default_task_list) : null;
    const list = cleanTaskList(saved);
    return list.length ? list : cleanTaskList(STANDARD_TASK_LIST);
  } catch {
    return cleanTaskList(STANDARD_TASK_LIST);
  }
}

export const saveDefaultTaskList = (list) => frappe.updateDoc(PROJECT_SETTINGS, PROJECT_SETTINGS, { default_task_list: JSON.stringify(cleanTaskList(list)) });

/** Creates the list as the project's tasks, in order. Returns how many were created and how many failed. */
export async function addDefaultTasks(project, list) {
  const items = cleanTaskList(list);
  let added = 0;
  for (const t of items) {
    try {
      await frappe.createDoc("Task", { project, subject: t.subject, custom_task_type: t.type, expected_time: t.hours, status: "Open", priority: "Medium" });
      added += 1;
    } catch {
      // counted below; the rest of the list is still added
    }
  }
  return { added, failed: items.length - added };
}
