const { str, escapeRegex } = require("./query");

// The course-level filters (Session, Status, Course) a request can carry. They describe ONE course record,
// so they are applied together: "session X AND status Y" must match the same course, not two different ones.
const recordConditions = (q) => {
  const cond = {};
  if (str(q.session)) cond.session = str(q.session);
  if (str(q.status)) cond.status = str(q.status);
  const course = str(q.course, 80);
  if (course) cond.courseName = { $regex: escapeRegex(course), $options: "i" };
  return cond;
};

// Same rule as above, but for records already loaded in memory (used to trim each student's course list so the
// table and the dashboard numbers always describe exactly the same courses).
const recordPredicate = (q) => {
  const session = str(q.session);
  const status = str(q.status);
  const course = str(q.course, 80).toLowerCase();
  if (!session && !status && !course) return null;
  return (r) =>
    (!session || r.session === session) &&
    (!status || r.status === status) &&
    (!course || String(r.courseName || "").toLowerCase().includes(course));
};

// Builds a Mongo filter that scopes results to what the logged-in user is allowed to see.
// CRITICAL: for staff and hod, school/department are forced from the user's own account and
// CANNOT be overridden by query params. Only admin may filter freely across the whole hierarchy.
//
// Shared by /api/students and /api/analytics/summary so a selection narrows the list AND the
// dashboard stats identically. Every query value is turned into plain text first (see utils/query.js)
// so nothing a visitor sends can become a database operator or a runaway regular expression.
const buildScopedFilter = (req) => {
  const filter = {};
  const { role, school, department, programme } = req.user;
  const q = req.query;

  if (role === "staff" || role === "hod") {
    if (school) filter.school = school;
    if (department) filter.department = department;
    // A programme-locked account keeps that programme; otherwise the Programme filter may narrow
    // within the account's own department.
    const qProg = str(q.programme);
    if (programme) filter.programme = programme;
    else if (qProg) filter.programme = qProg;
  } else if (role === "admin") {
    if (str(q.school)) filter.school = str(q.school);
    if (str(q.department)) filter.department = str(q.department);
    if (str(q.programme)) filter.programme = str(q.programme);
  }

  if (str(q.academicYear)) filter.academicYear = str(q.academicYear);
  if (str(q.year)) filter.year = str(q.year);
  if (str(q.section)) filter.section = str(q.section);

  const cond = recordConditions(q);
  if (Object.keys(cond).length) filter.nptelRecords = { $elemMatch: cond };

  return filter;
};

module.exports = { buildScopedFilter, recordPredicate };
