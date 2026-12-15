// Rule for a student's NPTEL courses: the SAME course may be taken again in a DIFFERENT session, but the same
// course cannot be recorded twice for the same student in the SAME session.
// Letters are compared without caring about capitals or extra spaces ("Data  Science" = "data science").
const keyText = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();

const sameCourseAndSession = (a, b) => keyText(a.courseName) === keyText(b.courseName) && keyText(a.session) === keyText(b.session);

// The other record that clashes with `candidate`, if any. `exceptId` is the record being edited.
const findDuplicate = (records, candidate, exceptId) =>
  (records || []).find((r) => (!exceptId || String(r._id) !== String(exceptId)) && sameCourseAndSession(r, candidate));

const duplicateMessage = (courseName, session) =>
  `"${String(courseName || "").replace(/\s+/g, " ").trim()}" is already recorded for this student in ${session ? `the session ${session}` : "this session"}. ` +
  "The same course can be added again only in a different session.";

// Same person = same register number AND the same name (capitals and spaces ignored).
const sameName = (a, b) => keyText(a) === keyText(b);

module.exports = { keyText, sameCourseAndSession, findDuplicate, duplicateMessage, sameName };
