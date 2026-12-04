// An employee's office (Branch) and how they work (Work Mode) are kept apart. Some sites had work modes created as
// branches ("Remote", "Work From Home"); those are left out of office pickers and read as the work mode instead.
export const EMP_WORK_MODES = ["Onsite", "Hybrid", "Work From Home"];

const MODE_BRANCH = /^(remote|work from home|wfh|hybrid|onsite|on-site|on site|work from office)$/i;
export const isModeBranch = (v) => MODE_BRANCH.test(String(v || "").trim());
/** For Branch pickers: offices only. */
export const OFFICE_FILTER = [["name", "not in", ["Remote", "Work From Home", "WFH", "Hybrid", "Onsite", "On-site", "On Site", "Work From Office"]]];

/** The work mode a branch name stands for ("Remote" -> Work From Home), or "". */
export function modeFromBranch(v) {
  const b = String(v || "").trim().toLowerCase();
  if (/^(remote|work from home|wfh)$/.test(b)) return "Work From Home";
  if (b === "hybrid") return "Hybrid";
  if (/^(onsite|on-site|on site|work from office)$/.test(b)) return "Onsite";
  return "";
}
/** The employee's office, without a work mode kept as a branch. */
export const officeOf = (emp) => (isModeBranch(emp?.branch) ? "" : emp?.branch || "");
/** The employee's work mode: the Work Mode field, else read from an old work-mode branch. */
export const workModeOf = (emp) => emp?.custom_work_mode || modeFromBranch(emp?.branch);
/** "Pune · Hybrid", "Work From Home", ... */
export const whereOf = (emp) => [officeOf(emp), workModeOf(emp)].filter(Boolean).join(" · ");
