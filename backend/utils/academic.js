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

// Exam registration is fee-driven: a student is registered only after paying the exam fee.
//   examFeeStatus "Paid"     -> examRegistrationStatus true  ("Exam Fees Paid")
//   examFeeStatus "Not Paid" -> examRegistrationStatus false ("Exam Fees Not Paid", payment pending)
//   examFeeStatus ""         -> not decided yet (old records with no fee recorded)
// The boolean examRegistrationStatus is kept (dashboards/analytics count it) but is always
// derived from examFeeStatus here, never stored independently.
const EXAM_FEE_PAID = "Paid";
const EXAM_FEE_NOT_PAID = "Not Paid";
const EXAM_FEE_STATUSES = [EXAM_FEE_PAID, EXAM_FEE_NOT_PAID];
const _feeKey = (v) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const _FEE_PAID_WORDS = new Set(["paid", "examfeepaid", "feespaid", "examfeespaid", "yes", "y", "true", "1", "registered", "examregistered"]);
const _FEE_NOT_PAID_WORDS = new Set(["notpaid", "examfeesnotpaid", "feesnotpaid", "examfeenotpaid", "unpaid", "notregistered", "examnotregistered", "no", "n", "false", "0", "pending", "notpaidyet", "feespending", "examfeespending"]);
// Returns "Paid" / "Not Paid" / "" (blank). Unknown non-blank text also returns "" here;
// buildRecord()/bulk upload reject it with a clear message before it reaches this point.
const cleanExamFeeStatus = (v) => {
  if (typeof v === "boolean") return v ? EXAM_FEE_PAID : EXAM_FEE_NOT_PAID;
  const k = _feeKey(v);
  if (_FEE_PAID_WORDS.has(k)) return EXAM_FEE_PAID;
  if (_FEE_NOT_PAID_WORDS.has(k)) return EXAM_FEE_NOT_PAID;
  return "";
};
const isKnownExamFeeStatus = (v) => {
  if (typeof v === "boolean") return true;
  const k = _feeKey(v);
  return k === "" || _FEE_PAID_WORDS.has(k) || _FEE_NOT_PAID_WORDS.has(k);
};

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
//   - Exam registration follows the exam fee: "Paid" = registered, "Not Paid" = not registered yet.
//     Qualified / Withheld / Exam Passed - Assignment Failed / Attended all imply the fee was paid.
//   - Score and grade only exist when the student is Qualified. The grade is always worked out from the score.
//   - Verified only makes sense once a certificate file has actually been uploaded.
//   - The overall status is always derived, never typed in.
// Settles the certificate + exam status pair. Returns the settled certificate status.
const settleCertificateStatus = (r) => {
  const raw = String(r.certificateStatus || "").trim();
  let cert = raw === "Received" ? QUALIFIED : CERTIFICATE_STATUSES.includes(raw) ? raw : NOT_QUALIFIED;
  r.examStatus = EXAM_STATUSES.includes(r.examStatus) ? r.examStatus : "";

  // Absent: the certificate is locked. (Qualified keeps winning only for old, contradictory data.)
  if (r.examStatus === "Absent" && cert !== QUALIFIED) cert = NOT_QUALIFIED;
  r.certificateStatus = cert;
  return cert;
};

// What each certificate outcome means for enrollment, exam, assignments, score and grade.
const applyCertificateOutcome = (r, cert) => {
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
};

// NPTEL Top 5 is a simple tick-box (topPerformer), only possible for a Qualified course.
// The old 1-5 rank is still accepted and preserved when present (records saved before the
// tick-box), and a valid rank on its own also counts as Top 5 for those legacy records.
const applyTopPerformer = (r, cert) => {
  const rank = Number(r.nationalRank);
  const validRank = r.nationalRank !== null && r.nationalRank !== undefined && r.nationalRank !== "" && Number.isInteger(rank) && rank >= 1 && rank <= 5;
  const wantsTop5 = r.topPerformer === true || r.topPerformer === "true";
  r.nationalRank = cert === QUALIFIED && validRank ? rank : null;
  r.topPerformer = cert === QUALIFIED && (r.nationalRank !== null || wantsTop5);
};

// Exam fee <-> exam registration (kept in sync both ways, so old data that only has the
// boolean still reads correctly: registered => fees were paid).
const syncExamFeeAndRegistration = (r, cert) => {
  r.examFeeStatus = cleanExamFeeStatus(r.examFeeStatus);
  if (cert === QUALIFIED || cert === WITHHELD || cert === EXAM_PASSED_ASSIGNMENT_FAILED || r.examStatus === "Attended") {
    r.examFeeStatus = EXAM_FEE_PAID;
  }
  if (r.examFeeStatus === EXAM_FEE_PAID) {
    r.examRegistrationStatus = true;
  } else if (r.examFeeStatus === EXAM_FEE_NOT_PAID) {
    r.examRegistrationStatus = false;
  } else if (r.examRegistrationStatus) {
    r.examFeeStatus = EXAM_FEE_PAID; // legacy record: registered before the fee dropdown existed
  } else {
    r.examRegistrationStatus = false;
  }
  if (r.examRegistrationStatus) r.enrollmentStatus = true;
};

const normalizeRecord = (r) => {
  const cert = settleCertificateStatus(r);
  applyCertificateOutcome(r, cert);
  applyTopPerformer(r, cert);
  syncExamFeeAndRegistration(r, cert);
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
  EXAM_FEE_STATUSES, EXAM_FEE_PAID, EXAM_FEE_NOT_PAID, cleanExamFeeStatus, isKnownExamFeeStatus,
};
