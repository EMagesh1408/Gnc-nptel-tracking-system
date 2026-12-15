// Single source of truth for the college's year structure:
// 3-year UG programmes, 2-year PG programmes. Mirrors the same rule used in
// frontend/src/data/hierarchy.js -- keep both in sync if this ever changes.

const isPostGraduate = (programme = "") => /^(M\.|MBA\b|MCA\b|MSW\b|MSc\b|MA\b|MCom\b|MTech\b|MPhil\b|PG\b|Post[\s-]?Graduate)/i.test(String(programme).trim());

const validYearsFor = (programme) => (isPostGraduate(programme) ? ["I", "II"] : ["I", "II", "III"]);

// "2026-27 July-December" -> "2026-2027". Falls back to "" if the session
// string doesn't start with a recognisable "yyyy-yy" pair.
const academicYearFromSession = (session = "") => {
  const m = String(session).match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}-${m[1].slice(0, 2)}${m[2]}` : "";
};

// Works out where a course record actually stands from its real fields, so the
// dashboard's status breakdown can never disagree with the enrollment/exam/certificate
// data shown right next to it.
const deriveLifecycleStage = (r) => {
  if (r.certificateStatus === "Qualified") return "Qualified";
  if (r.examStatus === "Attended") return "Exam Attended";
  if (r.examRegistrationStatus) return "Exam Registered";
  if (r.assignmentStatus === "Completed") return "Course Completed";
  if (r.enrollmentStatus) return "Enrolled";
  return "Not Enrolled";
};

// ---- Certificate status, exam status and grade rules -------------------------------------------
// Exam status is only "Attended" or "Absent" (empty = not recorded yet). Older data saying
// "Not Attended" is treated as empty.
const EXAM_STATUSES = ["Attended", "Absent"];
const QUALIFIED = "Qualified";
const NOT_QUALIFIED = "Not Qualified";
const WITHHELD = "Withheld";
const EXAM_PASSED_ASSIGNMENT_FAILED = "Exam Passed - Assignment Failed";
const CERTIFICATE_STATUSES = [NOT_QUALIFIED, QUALIFIED, WITHHELD, EXAM_PASSED_ASSIGNMENT_FAILED];
const MIN_PASS_SCORE = 40;

// The grade is never typed in; it always follows the score:
//   90-100 Elite+Gold | 75-89 Elite+Silver | 60-74 Elite | 40-59 Successfully Completed
// Below 40 there is no certificate, so no grade.
const gradeFromScore = (score) => {
  if (score === null || score === undefined || score === "") return "";
  const n = Number(score);
  if (!Number.isFinite(n) || n < MIN_PASS_SCORE || n > 100) return "";
  if (n >= 90) return "Elite+Gold";
  if (n >= 75) return "Elite+Silver";
  if (n >= 60) return "Elite";
  return "Successfully Completed";
};

// One rule-set that keeps every record internally consistent, used both when saving
// (schema pre-validate hook) and when counting (analytics), so old bad data and new data
// are always counted the same way:
//   - Certificate status is one of: Not Qualified, Qualified, Withheld, Exam Passed - Assignment Failed.
//     Older data saying "Received" means Qualified; anything else unknown means Not Qualified.
//   - Exam status is only Attended / Absent (or empty). A student who was Absent has no certificate,
//     so the certificate status is locked to Not Qualified.
//   - Qualified implies the student enrolled, registered, attended the exam and completed the assignments.
//   - Withheld and Exam Passed - Assignment Failed imply the exam was attended (and the assignment is not Completed
//     for the latter).
//   - Exam attended implies exam registration; exam registration implies enrollment.
//   - Score and grade only exist when the student is Qualified. The grade is always worked out from the score.
//   - Verified only makes sense once a certificate file has actually been uploaded.
//   - The overall status is always derived, never typed in.
const normalizeRecord = (r) => {
  const raw = String(r.certificateStatus || "").trim();
  let cert = raw === "Received" ? QUALIFIED : CERTIFICATE_STATUSES.includes(raw) ? raw : NOT_QUALIFIED;
  r.examStatus = EXAM_STATUSES.includes(r.examStatus) ? r.examStatus : "";

  // Absent: the certificate is locked. (Qualified keeps winning only for old, contradictory data.)
  if (r.examStatus === "Absent" && cert !== QUALIFIED) cert = NOT_QUALIFIED;
  r.certificateStatus = cert;

  if (cert === QUALIFIED) {
    r.enrollmentStatus = true;
    r.examRegistrationStatus = true;
    r.examStatus = "Attended";
    r.assignmentStatus = "Completed"; // Qualified always means the assignments are done
    r.grade = gradeFromScore(r.score);
  } else {
    if (cert === WITHHELD || cert === EXAM_PASSED_ASSIGNMENT_FAILED) r.examStatus = "Attended";
    if (cert === EXAM_PASSED_ASSIGNMENT_FAILED && r.assignmentStatus === "Completed") r.assignmentStatus = "In Progress";
    r.score = null;
    r.grade = "";
  }
  // Top performer = NPTEL NATIONAL top 5. It is worked out from the national rank (1-5) and is only possible for a
  // Qualified course. A hand-typed "topPerformer" flag is ignored, so nobody can be starred without a rank.
  const rank = Number(r.nationalRank);
  const validRank = r.nationalRank !== null && r.nationalRank !== undefined && r.nationalRank !== "" && Number.isInteger(rank) && rank >= 1 && rank <= 5;
  r.nationalRank = cert === QUALIFIED && validRank ? rank : null;
  r.topPerformer = r.nationalRank !== null;
  if (r.examStatus === "Attended") r.examRegistrationStatus = true;
  if (r.examRegistrationStatus) r.enrollmentStatus = true;
  if (!r.certificateDocUrl) {
    r.verified = false;
    r.verifiedAt = null;
  }
  r.status = deriveLifecycleStage(r);
  return r;
};

module.exports = {
  isPostGraduate, validYearsFor, academicYearFromSession, deriveLifecycleStage, normalizeRecord,
  gradeFromScore, EXAM_STATUSES, CERTIFICATE_STATUSES, MIN_PASS_SCORE,
};
