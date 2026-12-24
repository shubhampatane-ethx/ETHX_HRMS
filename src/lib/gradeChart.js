// ETHX Softcon career progression: the grade ladder, experience and role-maturity bands, and the role title each of the
// nine career tracks has at each grade. HR uses it to set and change employees' grades and titles (Employees › Grades
// & Roles). Experience bands are references for HR review; each person's own experience is on their profile.

/** The nine career tracks, in the chart's order. */
export const TRACKS = ["Technical", "Functional", "Project Management", "DBA", "HR", "Recruitment", "Admin", "System Network", "Marketing"];

/** Lowest to highest. Decimal grades (B1.1, B1.2…) are steps within a grade; the chart has no separate titles for them. */
export const GRADE_SEQUENCE = ["A0", "A1", "A2", "A3", "B1", "B1.1", "B1.2", "B2", "B2.1", "B2.2", "C1", "C1.1", "C1.2", "C2", "C2.1", "C2.2", "C3", "C3.1", "C3.2", "D"];
/** Highest to lowest. */
export const GRADE_PROGRESSION = [...GRADE_SEQUENCE].reverse();

/** The main grade a step belongs to ("C3.2" -> "C3"). */
export const bandOf = (grade) => String(grade || "").trim().toUpperCase().replace(/\.\d+$/, "");
/** The grade written the standard way ("b1.1 " -> "B1.1"), or "" when it isn't on the ladder. */
export const normGrade = (grade) => GRADE_SEQUENCE.find((g) => g === String(grade || "").trim().toUpperCase()) || "";

/** The main grades, lowest to highest. Steps inside a grade (B1.1, B1.2) are not grades of their own. */
export const GRADE_BANDS = [...new Set(GRADE_SEQUENCE.map((g) => bandOf(g)))];
/** A promotion moves an employee up at most this many main grades; a bigger move has to be made in steps. */
export const MAX_GRADE_JUMP = 2;
/** How many main grades up a move is: "B1" to "C1" is 2, "B1.1" to "B2" is 1, "C1" to "B2" is -1. Null off the ladder. */
export function gradeStepsUp(from, to) {
  const a = GRADE_BANDS.indexOf(bandOf(from));
  const b = GRADE_BANDS.indexOf(bandOf(to));
  return a < 0 || b < 0 ? null : b - a;
}

// One row per titled grade. A title "A / B" means either title is used at that grade; "" means no title on that track.
const ROWS = [
  ["A0", "0–1", "1–2", ["System Engineer", "", "", "", "HR Associate", "Junior Recruiter", "Admin Associate", "Systems Engineer", "Sales & Marketing Executive"]],
  ["A1", "1–2", "1–2", ["Junior Engineer", "Associate Business Analyst", "", "Systems Engineer", "HR Associate", "Talent Acquisition Executive", "Admin Associate", "Hardware Engineer", "Sales & Marketing Executive"]],
  ["A2", "2–3", "2–3", ["Developer", "Senior Associate Business Analyst", "", "Junior Database Administrator", "Senior HR Associate", "Senior Talent Acquisition Executive", "Senior Admin Associate", "Network Engineer", "Senior Sales & Marketing Executive"]],
  ["A3", "3–5", "2–3", ["Programme Analyst", "Associate Consultant", "", "Database Administrator", "HR Executive", "Talent Acquisition Specialist", "Admin Executive", "System Administrator", "Marketing Executive"]],
  ["B1", "5–8", "2–3", ["Technical Consultant", "Consultant", "Project Lead", "Senior Database Administrator", "Senior HR Executive", "Senior Talent Acquisition Executive", "Senior Admin Executive", "Senior System Administrator", "Senior Marketing Executive"]],
  ["B2", "7–11", "2–3", ["Senior Technical Consultant", "Senior Consultant", "Project Manager", "DBA Manager / Lead DBA", "HR Manager", "Talent Acquisition Manager", "Admin Manager", "System Admin Manager", "Marketing Manager"]],
  ["C1", "9–14", "3–4", ["Technical Lead / Technical Architect", "Principal Consultant", "Senior Project Manager", "Senior DBA Manager", "Senior HR Manager", "Senior Talent Acquisition Manager", "Senior Admin Manager", "Senior System Admin Manager", "Senior Marketing Manager"]],
  ["C2", "11–15", "3–4", ["Technical Architect", "Senior Principal Consultant / Solution Architect", "Delivery Manager / Practice Manager", "Solution Architect – IT Systems", "Lead HR", "", "", "", "Marketing Strategist"]],
  ["C3", "13–17", "3–4", ["Senior Solution Architect", "Industry Principal Consultant / Senior Solution Architect", "Senior Delivery Manager / Senior Practice Manager", "Senior Solution Architect – IT Systems", "HR Business Partner", "", "", "", ""]],
  ["D", "15–19", "3–4", ["", "Director", "", "", "", "", "Director Level", "", ""]],
];

/** The chart: grade, next grade, experience and role maturity (years), and the titles on each track. */
export const CAREER_MATRIX = ROWS.map(([grade, exp, maturity, titles]) => ({
  grade,
  next: nextGrade(grade),
  exp,
  maturity,
  titles: Object.fromEntries(TRACKS.map((t, i) => [t, titles[i] ? titles[i].split(" / ").map((x) => x.trim()) : []])),
}));

/** The grade after this one on the ladder ("B1" -> "B1.1", "B1.2" -> "B2"); "" at the top. */
export function nextGrade(grade) {
  const i = GRADE_SEQUENCE.indexOf(normGrade(grade));
  return i >= 0 && i < GRADE_SEQUENCE.length - 1 ? GRADE_SEQUENCE[i + 1] : "";
}

/** The chart row for a grade (a step uses its main grade's row). */
export const rowOf = (grade) => CAREER_MATRIX.find((r) => r.grade === bandOf(grade)) || null;

/** The chart's title(s) for a track at a grade. */
export const titlesFor = (track, grade) => rowOf(grade)?.titles[track] || [];

/**
 * The next title milestone on a track above a grade: the first higher main grade that has a title on the track.
 * B1, B1.1 and B1.2 are steps under one title, so from any of them the target is the B2 title.
 */
export function targetOf(track, grade) {
  const from = GRADE_SEQUENCE.indexOf(normGrade(grade));
  if (from < 0 || !track) return null;
  for (const r of CAREER_MATRIX) {
    if (GRADE_SEQUENCE.indexOf(r.grade) <= from || bandOf(grade) === r.grade) continue;
    if (r.titles[track]?.length) return { grade: r.grade, titles: r.titles[track] };
  }
  return null;
}

/** The track(s) and grade(s) where a title appears on the chart. */
export function placesOf(title) {
  const k = normRole(title);
  const out = [];
  if (!k) return out;
  for (const r of CAREER_MATRIX) for (const t of TRACKS) if (r.titles[t].some((x) => normRole(x) === k)) out.push({ track: t, grade: r.grade });
  return out;
}

/** The likeliest track for an employee without one: the track their current title belongs to. */
export function guessTrack(title, grade) {
  const places = placesOf(title);
  return (places.find((p) => p.grade === bandOf(grade)) || places[0])?.track || "";
}

/** Every distinct title on the chart, with the grades it appears at. */
export function allRoles() {
  const map = new Map();
  for (const r of CAREER_MATRIX) {
    for (const t of TRACKS) {
      for (const role of r.titles[t]) {
        const k = normRole(role);
        if (!map.has(k)) map.set(k, { role, grades: [] });
        if (!map.get(k).grades.includes(r.grade)) map.get(k).grades.push(r.grade);
      }
    }
  }
  return [...map.values()];
}

/** Compare role names loosely: case, spaces, punctuation and "Sr." / "Senior", "&" / "and" don't matter. */
export function normRole(name) {
  return String(name || "").toLowerCase()
    .replace(/\bsr\b\.?/g, "senior").replace(/\bassoc\b\.?/g, "associate").replace(/\bmktg\b/g, "marketing")
    .replace(/\bprogram\b/g, "programme").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
}
