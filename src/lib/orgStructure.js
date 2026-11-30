// ETHX Softcon's reporting structure (the company's hierarchy chart). HR applies it from HR › Hierarchy: each person is
// matched to their employee record and their Reports To is set. Names on the chart are short ("Niky Sharma"), so a
// person matches when every word of the chart name starts a word of the employee's full name ("Nikytasha Ajay Sharma").
export const COMPANY_TITLE = "ETHX SOFTCON PVT. LTD.";

// [chart name, title on the chart, reports to (chart name) - empty for the top of the company]
// Priti Bagal sits under both Vishal and Shruti Pawar on the chart; ERPNext has one Reports To, so Vishal is used
// (HR can change it before applying).
export const ETHX_STRUCTURE = [
  ["Ram Chaturvedi", "Managing Director", ""],
  ["Virender", "Director and Functional Lead", ""],
  ["Rohan", "Technology Head", ""],
  ["Niky Sharma", "HR Manager", "Ram Chaturvedi"],
  ["Madhavi Singh", "Jr. HR", "Ram Chaturvedi"],
  ["Siva", "Project Manager", "Ram Chaturvedi"],
  ["Archit Sharma", "Technical Support Consultant, Software Development", "Rohan"],
  ["Vishal", "Software Developer", "Siva"],
  ["Shruti Pawar", "Software Developer", "Siva"],
  ["Ganesh", "Software Developer", "Siva"],
  ["Gayatri", "Program Analyst", "Siva"],
  ["Saurav", "Software Developer", "Siva"],
  ["Shubham Patane", "System Engineer", "Siva"],
  ["Utkarsh Kadu", "System Engineer", "Vishal"],
  ["Goraksh", "System Engineer", "Vishal"],
  ["Deepti", "System Engineer", "Vishal"],
  ["Priti Bagal", "System Engineer", "Vishal"],
  ["Rushikesh", "System Engineer", "Shruti Pawar"],
  ["Sayali", "System Engineer", "Shruti Pawar"],
  ["Shakti", "System Engineer", "Shruti Pawar"],
  ["Akanksha", "Intern", "Shruti Pawar"],
].map(([name, title, reportsTo]) => ({ name, title, reportsTo }));

const words = (s) => String(s || "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);

/** Active employees whose full name fits a chart name, best first (exact word matches before prefixes). */
export function candidatesFor(chartName, employees) {
  const want = words(chartName);
  return employees
    .map((e) => {
      const have = words(e.employee_name);
      if (!want.every((w) => have.some((h) => h.startsWith(w)))) return null;
      const exact = want.filter((w) => have.includes(w)).length;
      return { e, score: exact * 10 - (have.length - want.length) };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.e);
}
