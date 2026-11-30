// ETHX Softcon grade-wise company hierarchy: grades with minimum experience and role maturity, and the role each
// function has at that grade. Grade hierarchy only; direct reporting lines are not specified.

/** Highest to lowest, including the sub-grades used for progression within a grade. */
export const GRADE_PROGRESSION = ["D", "C3.2", "C3.1", "C3", "C2.2", "C2.1", "C2", "C1.2", "C1.1", "C1", "B2.2", "B2.1", "B2", "B1.2", "B1.1", "B1", "A3", "A2", "A1", "A0"];

/** The main grade a sub-grade belongs to ("C3.2" -> "C3"). */
export const bandOf = (grade) => String(grade || "").trim().toUpperCase().replace(/\.\d+$/, "");

// A cell is null (no role at this grade), a role name, or a list of roles. { span, roles } spans columns.
export const GRADE_SECTIONS = [
  {
    id: "hr-admin",
    title: "HR & Admin",
    columns: ["HR", "Recruitment", "Admin", "System Network", "Marketing"],
    rows: [
      { grade: "D", exp: "15–19 years", maturity: "3–4 years", cells: [null, null, "Director Level", null, null] },
      { grade: "C3", exp: "13–17 years", maturity: "3–4 years", cells: ["HR Business Partner", null, null, null, null] },
      { grade: "C2", exp: "11–15 years", maturity: "3–4 years", cells: ["Lead HR", null, null, null, "Marketing Strategist"] },
      { grade: "C1", exp: "9–14 years", maturity: "3–4 years", cells: ["Senior HR Manager", "Senior Talent Acquisition Manager", "Senior Admin Manager", "Senior System Admin Manager", "Senior Marketing Manager"] },
      { grade: "B2", exp: "7–11 years", maturity: "2–3 years", cells: ["HR Manager", "Talent Acquisition Manager", "Admin Manager", "System Admin Manager", "Marketing Manager"] },
      { grade: "B1", exp: "5–8 years", maturity: "2–3 years", cells: ["Senior HR Executive", "Senior Talent Acquisition Executive", "Senior Admin Executive", "Senior System Administrator", "Senior Marketing Executive"] },
      { grade: "A3", exp: "3–5 years", maturity: "2–3 years", cells: ["HR Executive", "TA Specialist", "Admin Executive", "System Administrator", "Marketing Executive"] },
      { grade: "A2", exp: "2–3 years", maturity: "2–3 years", cells: ["Senior HR Associate", "Senior Talent Acquisition Executive", "Senior Admin Associate", "Network Engineer", "Senior Sales & Marketing Executive"] },
      { grade: "A1", exp: "1–2 years", maturity: "1–2 years", cells: ["HR Associate", "TA Executive", "Admin Associate", "Hardware Engineer", "Sales & Marketing Executive"] },
      { grade: "A0", exp: "0–1 years", maturity: "1–2 years", cells: ["HR Associate", "Junior Recruiter", "Admin Associate", "Systems Engineer", "Junior Sales & Marketing Executive"] },
    ],
  },
  {
    id: "tech-func",
    title: "Technical & Functional",
    columns: ["Technical", "Functional", "Project Management", "DBA"],
    rows: [
      { grade: "D", exp: "15–19 years", maturity: "3–4 years", cells: [null, { span: 2, roles: ["Director Level"] }, null] },
      { grade: "C3", exp: "13–17 years", maturity: "3–4 years", cells: ["Senior Solution Architect", ["Industry Principal Consultant", "Senior Solution Architect"], ["Senior Delivery Manager", "Senior Practice Manager"], "Senior Solution Architect - IT Systems"] },
      { grade: "C2", exp: "11–15 years", maturity: "3–4 years", cells: ["Technical Architect", ["Senior Principal Consultant", "Solution Architect"], ["Delivery Manager", "Practice Manager"], "Solution Architect - IT Systems"] },
      { grade: "C1", exp: "9–14 years", maturity: "3–4 years", cells: [["Technical Lead", "Technical Architect"], "Principal Consultant", "Senior Project Manager", "Senior DBA Manager"] },
      { grade: "B2", exp: "7–11 years", maturity: "2–3 years", cells: ["Senior Technical Consultant", "Senior Consultant", "Project Manager", ["DBA Manager", "Lead DBA"]] },
      { grade: "B1", exp: "5–8 years", maturity: "2–3 years", cells: ["Technical Consultant", "Consultant", "Project Lead", "Senior Database Administrator"] },
      { grade: "A3", exp: "3–5 years", maturity: "2–3 years", cells: ["Programme Analyst", "Associate Consultant", null, "Database Administrator"] },
      { grade: "A2", exp: "2–3 years", maturity: "2–3 years", cells: ["Developer", "Senior Associate Business Analyst", null, "Junior Database Administrator"] },
      { grade: "A1", exp: "1–2 years", maturity: "1–2 years", cells: ["Junior Engineer", "Associate Business Analyst", null, "Systems Engineer"] },
    ],
  },
];

/** The roles in a cell as a list. */
export const rolesIn = (cell) => (!cell ? [] : typeof cell === "string" ? [cell] : Array.isArray(cell) ? cell : cell.roles || []);

/** Every distinct role on the chart (for setting up designations), with the grades it appears at. */
export function allRoles() {
  const map = new Map();
  for (const sec of GRADE_SECTIONS) {
    for (const row of sec.rows) {
      for (const cell of row.cells) {
        for (const role of rolesIn(cell)) {
          if (role === "Director Level") continue;
          const k = normRole(role);
          if (!map.has(k)) map.set(k, { role, grades: [] });
          if (!map.get(k).grades.includes(row.grade)) map.get(k).grades.push(row.grade);
        }
      }
    }
  }
  return [...map.values()];
}

/** Compare role names loosely: case, spaces, punctuation and "Sr." / "Senior", "&" / "and" don't matter. */
export function normRole(name) {
  return String(name || "").toLowerCase()
    .replace(/\bsr\b\.?/g, "senior").replace(/\bassoc\b\.?/g, "associate").replace(/\bmktg\b/g, "marketing")
    .replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
}
