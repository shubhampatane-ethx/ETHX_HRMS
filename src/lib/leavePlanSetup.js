// Leave plans (HR › Time & Leave › Leave Plans), from the review call: each plan says how many days of each leave type a
// group of employees gets in a year (casual 8, sick 6, and so on), so entitlements come from a plan, not from numbers typed
// per person. An employee is given a plan on their record (Employee › Leave Plan). Applying a plan creates the person's
// Leave Allocations for the period; ERPNext's own allocation rules apply to them.
export const LEAVE_PLAN = "ETHX Leave Plan";
export const LEAVE_PLAN_LINE = "ETHX Leave Plan Line";

const perm = (role, write) => ({ role, read: 1, report: 1, ...(write ? { write: 1, create: 1, delete: 1 } : {}) });
const HR_PERMS = [perm("System Manager", true), perm("HR Manager", true), perm("HR User", true)];
const custom = (name, rest) => ({ name, module: "Custom", custom: 1, ...rest });

export const LEAVE_PLAN_DOCTYPES = [
  {
    name: LEAVE_PLAN_LINE,
    what: "Days of one leave type in a leave plan",
    doc: custom(LEAVE_PLAN_LINE, {
      istable: 1,
      fields: [
        { fieldname: "leave_type", label: "Leave Type", fieldtype: "Link", options: "Leave Type", reqd: 1, in_list_view: 1, columns: 3 },
        { fieldname: "days", label: "Days a Year", fieldtype: "Float", reqd: 1, in_list_view: 1, columns: 2 },
      ],
    }),
  },
  {
    name: LEAVE_PLAN,
    what: "Leave plans: the leave days each group of employees gets",
    doc: custom(LEAVE_PLAN, {
      autoname: "field:plan_name",
      naming_rule: "By fieldname",
      track_changes: 1,
      fields: [
        { fieldname: "plan_name", label: "Plan Name", fieldtype: "Data", reqd: 1, unique: 1, in_list_view: 1, description: "For example: White collar (six-day week) or Blue collar" },
        { fieldname: "description", label: "Description", fieldtype: "Small Text" },
        { fieldname: "lines", label: "Leave Days", fieldtype: "Table", options: LEAVE_PLAN_LINE, reqd: 1 },
        { fieldname: "disabled", label: "Disabled", fieldtype: "Check" },
      ],
      permissions: HR_PERMS,
    }),
  },
];

/** The plan an employee is given, on their record. */
export const LEAVE_PLAN_FIELDS = [
  { dt: "Employee", fieldname: "custom_leave_plan", label: "Leave Plan", fieldtype: "Link", options: LEAVE_PLAN, insert_after: "holiday_list", description: "The leave days this employee gets each year (HR > Time & Leave > Leave Plans)" },
];
