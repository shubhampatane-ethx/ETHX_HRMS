// ETHX's own designations: the titles on the career progression chart and on the company hierarchy chart. Designation
// pickers offer only these (ERPNext's built-in defaults are hidden), and HR can delete unused defaults.
import { allRoles, normRole } from "./gradeChart";
import { ETHX_STRUCTURE } from "./orgStructure";

export const STANDARD_DESIGNATIONS = [...new Map([
  ...allRoles().map((r) => r.role),
  ...ETHX_STRUCTURE.map((p) => p.designation),
].map((t) => [normRole(t), t])).values()];

const KEYS = new Set(STANDARD_DESIGNATIONS.map(normRole));

/** Whether a designation is one of ETHX's own (spelling, case and "Sr." / "Senior" don't matter). */
export const isStandardDesignation = (name) => KEYS.has(normRole(name));
