const { str } = require("./query");

// The course-level filters (Session, Status, Course) a request can carry. They describe ONE course record,
// so they are applied together: "session X AND status Y" must match the same course, not two different ones.
const recordConditions = (q) => {
  const cond = {};
  if (str(q.session)) cond.session = str(q.session);
  if (str(q.status)) cond.status = str(q.status);
  const course = str(q.course, 80);
  if (course) cond.course = course;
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

// Works out what the logged-in user is allowed to see and which filters they chose; db/students.js turns this
// into the database query (every value as a query parameter, never as SQL text).
// CRITICAL: for staff and hod, school/department are forced from the user's own account and
// CANNOT be overridden by query params. Only admin may filter freely across the whole hierarchy.
//
// Shared by /api/students and /api/analytics/summary so a selection narrows the list AND the
// dashboard stats identically. Every query value is turned into plain text first (see utils/query.js).
const buildScopedFilter = (req) => {
  const student = {};
  const { role, school, department, programme } = req.user;
  const q = req.query;

  if (role === "staff" || role === "hod") {
    if (school) student.school = school;
    if (department) student.department = department;
    // A programme-locked account keeps that programme; otherwise the Programme filter may narrow
    // within the account's own department.
    const qProg = str(q.programme);
    if (programme) student.programme = programme;
    else if (qProg) student.programme = qProg;
  } else if (role === "admin") {
    if (str(q.school)) student.school = str(q.school);
    if (str(q.department)) student.department = str(q.department);
    if (str(q.programme)) student.programme = str(q.programme);
  }

  if (str(q.academicYear)) student.academicYear = str(q.academicYear);
  if (str(q.year)) student.year = str(q.year);
  if (str(q.section)) student.section = str(q.section);

  return { student, record: recordConditions(q) };
};

module.exports = { buildScopedFilter, recordPredicate };
