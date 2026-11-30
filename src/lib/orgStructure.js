// ETHX Softcon's reporting structure (the company's hierarchy chart). HR applies it from HR › Hierarchy: each person is
// matched to their employee record, their Reports To is set and (if HR keeps it ticked) their designation becomes the
// chart's title. Names are shortened differently on the chart and in HRMS ("Niky Sharma" / "Nikytasha Ajay Sharma",
// "Rushikesh" / "Rushi"), so a person matches when every chart word and a word of the employee's name start the same
// way (the shorter one whole, or at least 4 letters when it's the employee's).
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
].map(([name, title, reportsTo]) => ({ name, title, reportsTo, designation: title.split(",")[0].trim() }));

const words = (s) => String(s || "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);

/** Active employees whose full name fits a chart name, best first (exact word matches before prefixes). */
export function candidatesFor(chartName, employees) {
  const want = words(chartName);
  return employees
    .map((e) => {
      const have = words(e.employee_name);
      const fits = (w, h) => h.startsWith(w) || (h.length >= 4 && w.startsWith(h));
      if (!want.every((w) => have.some((h) => fits(w, h)))) return null;
      const exact = want.filter((w) => have.includes(w)).length;
      return { e, score: exact * 10 - (have.length - want.length) };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.e);
}
