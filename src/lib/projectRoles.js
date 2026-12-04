// Roles an employee can hold on a project, and who manages each project. See projectRoleSetup.js for the server side.
import { frappe } from "./api/frappeClient";
import { PROJECT_ROLE_DOCTYPE } from "./projectRoleSetup";

const FIELDS = ["name", "role_name", "manages_project", "disabled", "description"];

/** Before ERPNext Setup has run there is no role list yet: these keep the assignment form working. */
const FALLBACK = [
  { name: "Project Manager", role_name: "Project Manager", manages_project: 1, disabled: 0 },
  ...["Tech Lead", "Senior Developer", "Developer", "Designer", "QA / Tester", "Business Analyst", "DevOps", "Support", "Project Coordinator"].map((r) => ({ name: r, role_name: r, manages_project: 0, disabled: 0 })),
];

export async function loadProjectRoles() {
  try {
    const roles = await frappe.getList(PROJECT_ROLE_DOCTYPE, { fields: FIELDS, orderBy: "manages_project desc, role_name asc", limit: 0 });
    return { roles, installed: true };
  } catch {
    return { roles: FALLBACK, installed: false };
  }
}

export const saveProjectRole = (name, doc) => (name ? frappe.updateDoc(PROJECT_ROLE_DOCTYPE, name, doc) : frappe.createDoc(PROJECT_ROLE_DOCTYPE, doc));
export const deleteProjectRole = (name) => frappe.deleteDoc(PROJECT_ROLE_DOCTYPE, name);

export const managesProject = (roles, roleName) => Boolean(Number(roles.find((r) => r.role_name === roleName)?.manages_project));

/** Make `email` the manager of the project ("" clears it). Grants or removes workspace access as needed. */
export const setProjectManager = (project, email) => frappe.callMethod("ethx_set_project_manager", { project, user: email || "" });
/** Set all of a project's managers at once (the first is the main one). */
export const setProjectManagers = (project, emails) => frappe.callMethod("ethx_set_project_manager", { project, managers: JSON.stringify(emails.filter(Boolean)) });
/** Add one more manager to a project, keeping the others. */
export const addProjectManager = (project, email) => frappe.callMethod("ethx_set_project_manager", { project, add: email });
/** Take one person off a project's managers; if they were the main one, the next takes over. */
export const removeProjectManager = (project, email) => frappe.callMethod("ethx_set_project_manager", { project, remove: email });

const NOT_INSTALLED = /Failed to get method|not whitelisted|has no attribute|No module named/i;

/**
 * Throws before anything is saved if ERPNext Setup hasn't installed the manager rule yet. A project that can't exist is
 * refused by the rule itself ("Project not found"), so this changes nothing; only a missing method counts as not ready.
 */
export async function assertManagerRuleInstalled() {
  try {
    await setProjectManager("__ethx_setup_check__", "");
  } catch (e) {
    const d = e?.response?.data || {};
    if (e?.response?.status === 404 || NOT_INSTALLED.test(String(d.exception || d.exc || d._server_messages || ""))) {
      const err = new Error("Manager rule not installed");
      err.userMessage = "Project Manager roles aren't set up on the server yet, so nothing was saved. It's set up automatically the next time the Administrator signs in; try again after that.";
      throw err;
    }
  }
}

/** The person who manages a project: the chosen manager, otherwise whoever created it. */
export const managerOf = (project) => project?.custom_project_manager || project?.owner || "";

/** Everyone who manages a project: the main manager first, then the others (custom_other_managers). */
export const managersOf = (project) => {
  const list = [managerOf(project), ...String(project?.custom_other_managers || "").split(",").map((x) => x.trim())].filter(Boolean);
  return [...new Set(list)];
};
