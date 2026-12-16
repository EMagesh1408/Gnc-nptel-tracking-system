// The rules for ONE NPTEL course record: defaults, value checks and the consistency rules of utils/academic.js.
// Pure functions (no database), used before every insert / update so bad combinations can never be stored.
const { normalizeRecord, CERTIFICATE_STATUSES, MIN_PASS_SCORE, cleanExamFeeStatus, isKnownExamFeeStatus } = require("../utils/academic");
const { normalizeDuration } = require("../utils/duration");
const { invalid } = require("../utils/errors");

// camelCase field -> database column. The order here is the order of the columns in SQL statements.
const FIELDS = [
  ["courseName", "course_name"], ["courseId", "course_id"], ["courseDuration", "course_duration"], ["session", "session"],
  ["onlinePlatform", "online_platform"], ["semester", "semester"], ["examDate", "exam_date"], ["credit", "credit"],
  ["courseStartDate", "course_start_date"], ["courseEndDate", "course_end_date"], ["instructorInstitute", "instructor_institute"],
  ["enrollmentStatus", "enrollment_status"], ["assignmentStatus", "assignment_status"],
  ["examRegistrationStatus", "exam_registration_status"], ["examFeeStatus", "exam_fee_status"], ["examStatus", "exam_status"], ["certificateStatus", "certificate_status"],
  ["score", "score"], ["grade", "grade"], ["certificateDocUrl", "certificate_doc_url"], ["certificateFileName", "certificate_file_name"],
  ["certificateReceivedDate", "certificate_received_date"], ["verified", "verified"], ["verifiedAt", "verified_at"],
  ["certificateSource", "certificate_source"], ["topPerformer", "top_performer"], ["nationalRank", "national_rank"], ["remarks", "remarks"], ["status", "status"],
  ["addedBy", "added_by"],
];

const DATE_FIELDS = ["examDate", "courseStartDate", "courseEndDate", "certificateReceivedDate", "verifiedAt"];
const STRING_FIELDS = ["courseId", "session", "onlinePlatform", "semester", "instructorInstitute", "grade", "certificateDocUrl", "certificateFileName", "remarks", "examFeeStatus"];
const ASSIGNMENT_STATUSES = ["Not Started", "In Progress", "Completed"];
const CERTIFICATE_SOURCES = ["", "staff", "student"];

const defaults = () => ({
  courseName: "", courseId: "", courseDuration: "", session: "", onlinePlatform: "SWAYAM-NPTEL", semester: "",
  examDate: null, credit: null, courseStartDate: null, courseEndDate: null, instructorInstitute: "",
  enrollmentStatus: false, assignmentStatus: "Not Started", examRegistrationStatus: false, examFeeStatus: "", examStatus: "",
  certificateStatus: "Not Qualified", score: null, grade: "", certificateDocUrl: "", certificateFileName: "",
  certificateReceivedDate: null, verified: false, verifiedAt: null, certificateSource: "", topPerformer: false, nationalRank: null,
  remarks: "", status: "Not Enrolled", addedBy: null,
});

const toDate = (v, field) => {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) throw invalid(`The date for ${field} is not valid`);
  return d;
};

const toNumberOrNull = (v, field) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw invalid(`${field} must be a number`);
  return n;
};

// base: the record as it is now (or null for a new one); changes: the fields being set.
// Returns the complete, checked, normalised record. Throws an HttpError (400) when something is not acceptable.
const buildRecord = (base, changes = {}) => {
  const r = { ...defaults(), ...(base || {}), ...changes };

  r.courseName = String(r.courseName ?? "").trim();
  if (!r.courseName) throw invalid("Course name is required");
  if (r.courseName.length > 200) throw invalid("The course name is too long");

  for (const f of STRING_FIELDS) r[f] = r[f] === null || r[f] === undefined ? "" : String(r[f]).trim();
  r.grade = r.grade.slice(0, 40);
  r.courseDuration = normalizeDuration(r.courseDuration);
  for (const f of DATE_FIELDS) r[f] = toDate(r[f], f);
  r.credit = toNumberOrNull(r.credit, "Credit");
  r.score = toNumberOrNull(r.score, "Score");

  r.enrollmentStatus = r.enrollmentStatus === true || r.enrollmentStatus === "true";
  r.examRegistrationStatus = r.examRegistrationStatus === true || r.examRegistrationStatus === "true";
  // Exam fees: accept the dropdown values ("Paid" / "Not Paid") and the spellings sheets use
  // ("Exam Fees Paid", "Yes", ...). Anything else typed in is refused, not silently dropped.
  if (changes.examFeeStatus !== undefined && !isKnownExamFeeStatus(changes.examFeeStatus)) {
    throw invalid("Exam fees status must be Exam Fees Paid or Exam Fees Not Paid");
  }
  r.examFeeStatus = typeof r.examFeeStatus === "boolean" ? (r.examFeeStatus ? "Paid" : "Not Paid") : String(r.examFeeStatus ?? "").trim();
  r.topPerformer = r.topPerformer === true || r.topPerformer === "true";
  r.nationalRank = toNumberOrNull(r.nationalRank, "NPTEL Top 5 rank");
  if (r.nationalRank !== null && (!Number.isInteger(r.nationalRank) || r.nationalRank < 1 || r.nationalRank > 5)) {
    throw invalid("NPTEL Top 5 rank must be a whole number from 1 to 5, or left empty");
  }
  r.verified = r.verified === true || r.verified === "true";

  if (!ASSIGNMENT_STATUSES.includes(r.assignmentStatus)) {
    if (changes.assignmentStatus !== undefined) throw invalid("Choose a valid assignment status");
    r.assignmentStatus = "Not Started";
  }
  if (!CERTIFICATE_SOURCES.includes(r.certificateSource)) r.certificateSource = "";

  // The consistency rules (certificate result, exam status, grade, verification, overall status).
  normalizeRecord(r);

  if (r.certificateStatus === "Qualified" && r.score !== null && r.score < MIN_PASS_SCORE) {
    throw invalid(`A Qualified course needs a score of ${MIN_PASS_SCORE} or more. Choose another certificate status for a lower score.`);
  }
  if (r.score !== null && r.score < 0) throw invalid("Score cannot be below 0");
  if (r.score !== null && r.score > 100) throw invalid("Score cannot be above 100");
  if (r.certificateStatus === "Qualified" && !r.certificateReceivedDate) r.certificateReceivedDate = new Date();
  if (!CERTIFICATE_STATUSES.includes(r.certificateStatus)) r.certificateStatus = "Not Qualified";
  return r;
};

module.exports = { FIELDS, DATE_FIELDS, defaults, buildRecord };
