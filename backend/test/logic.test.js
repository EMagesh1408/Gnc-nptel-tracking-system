// Run with:  npm test      (no database needed)
const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeRecord, validYearsFor, academicYearFromSession, gradeFromScore } = require("../utils/academic");
const { buildScopedFilter, recordPredicate } = require("../utils/scopedFilter");
const { str, escapeRegex, likePattern } = require("../utils/query");
const { validateSessionName, byNewest } = require("../utils/sessions");
const { detectContentType } = require("../middleware/upload");

const req = (user, query = {}) => ({ user, query });
const staff = { role: "staff", school: "School A", department: "Department of Maths", programme: null };
const admin = { role: "admin" };

test("years: UG has 3, PG has 2", () => {
  assert.deepEqual(validYearsFor("B.Sc. Maths"), ["I", "II", "III"]);
  assert.deepEqual(validYearsFor("M.Sc. Maths"), ["I", "II"]);
  assert.deepEqual(validYearsFor("MCA"), ["I", "II"]);
});

test("academic year from session", () => {
  assert.equal(academicYearFromSession("2026-27 July-December"), "2026-2027");
  assert.equal(academicYearFromSession("nonsense"), "");
});

test("normalizeRecord: Qualified implies the whole chain and keeps a score", () => {
  const r = normalizeRecord({ certificateStatus: "Received", score: 80, grade: "Elite" });
  assert.equal(r.certificateStatus, "Qualified");
  assert.equal(r.enrollmentStatus, true);
  assert.equal(r.examRegistrationStatus, true);
  assert.equal(r.examStatus, "Attended");
  assert.equal(r.status, "Qualified");
  assert.equal(r.score, 80);
});

test("normalizeRecord: not qualified drops score and grade", () => {
  const a = normalizeRecord({ certificateStatus: "Not Qualified", score: 40, grade: "Elite" });
  assert.equal(a.score, null);
  assert.equal(a.grade, "");
  const b = normalizeRecord({ certificateStatus: "Not Qualified", examStatus: "Attended", grade: "No Certificate" });
  assert.equal(b.grade, "");
  assert.equal(b.status, "Exam Attended");
});

test("grade follows the score: 90+ Gold, 75-89 Silver, 60-74 Elite, 40-59 Successfully Completed", () => {
  assert.equal(gradeFromScore(100), "Elite+Gold");
  assert.equal(gradeFromScore(90), "Elite+Gold");
  assert.equal(gradeFromScore(89), "Elite+Silver");
  assert.equal(gradeFromScore(89.5), "Elite+Silver");
  assert.equal(gradeFromScore(75), "Elite+Silver");
  assert.equal(gradeFromScore(74), "Elite");
  assert.equal(gradeFromScore(60), "Elite");
  assert.equal(gradeFromScore(59), "Successfully Completed");
  assert.equal(gradeFromScore(40), "Successfully Completed");
  assert.equal(gradeFromScore(39), "");
  assert.equal(gradeFromScore(null), "");
  assert.equal(gradeFromScore(101), "");
});

test("normalizeRecord: a typed grade is ignored, the score decides", () => {
  const r = normalizeRecord({ certificateStatus: "Qualified", score: 92, grade: "Elite" });
  assert.equal(r.grade, "Elite+Gold");
  assert.equal(normalizeRecord({ certificateStatus: "Qualified", grade: "Elite+Gold" }).grade, "");
});

test("exam status: 'Not Attended' is gone, Absent locks the certificate", () => {
  assert.equal(normalizeRecord({ examStatus: "Not Attended" }).examStatus, "");
  const r = normalizeRecord({ examStatus: "Absent", certificateStatus: "Withheld", score: 70, examRegistrationStatus: true });
  assert.equal(r.certificateStatus, "Not Qualified");
  assert.equal(r.score, null);
  assert.equal(r.status, "Exam Registered");
});

test("Withheld and Exam Passed - Assignment Failed", () => {
  const w = normalizeRecord({ certificateStatus: "Withheld", score: 80 });
  assert.equal(w.certificateStatus, "Withheld");
  assert.equal(w.examStatus, "Attended");
  assert.equal(w.score, null);
  const f = normalizeRecord({ certificateStatus: "Exam Passed - Assignment Failed", assignmentStatus: "Completed" });
  assert.equal(f.certificateStatus, "Exam Passed - Assignment Failed");
  assert.equal(f.examStatus, "Attended");
  assert.equal(f.assignmentStatus, "In Progress");
  assert.equal(normalizeRecord({ certificateStatus: "nonsense" }).certificateStatus, "Not Qualified");
});

test("exam fees: Paid registers (and enrolls), Not Paid does not, blank keeps legacy records honest", () => {
  const { cleanExamFeeStatus } = require("../utils/academic");
  assert.equal(cleanExamFeeStatus("Exam Fees Paid"), "Paid");
  assert.equal(cleanExamFeeStatus("Exam Fees Not Paid"), "Not Paid");
  assert.equal(cleanExamFeeStatus("Yes"), "Paid");
  assert.equal(cleanExamFeeStatus(""), "");

  const paid = normalizeRecord({ enrollmentStatus: false, examFeeStatus: "Paid" });
  assert.equal(paid.examRegistrationStatus, true);
  assert.equal(paid.enrollmentStatus, true);
  assert.equal(paid.status, "Exam Registered");

  const notPaid = normalizeRecord({ enrollmentStatus: true, examFeeStatus: "Not Paid", examRegistrationStatus: true });
  assert.equal(notPaid.examFeeStatus, "Not Paid");
  assert.equal(notPaid.examRegistrationStatus, false);
  assert.equal(notPaid.enrollmentStatus, true);
  assert.equal(notPaid.status, "Enrolled");

  // Legacy record with only the old Registered tick: it must have paid.
  const legacy = normalizeRecord({ examRegistrationStatus: true });
  assert.equal(legacy.examFeeStatus, "Paid");
  assert.equal(legacy.examRegistrationStatus, true);

  // Attended / Qualified always imply the fee was paid, even if Not Paid was sent.
  assert.equal(normalizeRecord({ examStatus: "Attended", examFeeStatus: "Not Paid" }).examFeeStatus, "Paid");
  assert.equal(normalizeRecord({ certificateStatus: "Qualified", score: 80, examFeeStatus: "Not Paid" }).examFeeStatus, "Paid");

  const { buildRecord } = require("../db/records");
  assert.throws(() => buildRecord(null, { courseName: "X", examFeeStatus: "Maybe" }), /Exam Fees Paid or Exam Fees Not Paid/);
  assert.equal(buildRecord(null, { courseName: "X", examFeeStatus: "Exam Fees Paid" }).examRegistrationStatus, true);
});

test("normalizeRecord: verified needs an uploaded certificate", () => {
  const r = normalizeRecord({ certificateStatus: "Qualified", verified: true, certificateDocUrl: "" });
  assert.equal(r.verified, false);
  const ok = normalizeRecord({ certificateStatus: "Qualified", verified: true, certificateDocUrl: "db:1" });
  assert.equal(ok.verified, true);
});

test("staff scope cannot be overridden from the query string", () => {
  const f = buildScopedFilter(req(staff, { school: "Other", department: "Department of Hacking" }));
  assert.equal(f.student.school, "School A");
  assert.equal(f.student.department, "Department of Maths");
});

test("admin can filter freely", () => {
  const f = buildScopedFilter(req(admin, { school: "S", department: "D", year: "II" }));
  assert.deepEqual([f.student.school, f.student.department, f.student.year], ["S", "D", "II"]);
});

test("session + status filter the SAME course (one record must match both)", () => {
  const f = buildScopedFilter(req(admin, { session: "2026-27 Jan-June", status: "Qualified" }));
  assert.deepEqual(f.record, { session: "2026-27 Jan-June", status: "Qualified" });
  assert.deepEqual(f.student, {});
});

test("recordPredicate matches the same rule in memory", () => {
  const keep = recordPredicate({ session: "S1", status: "Qualified", course: "data" });
  assert.ok(keep({ session: "S1", status: "Qualified", courseName: "Intro to Data Science" }));
  assert.ok(!keep({ session: "S1", status: "Enrolled", courseName: "Data" }));
  assert.ok(!keep({ session: "S2", status: "Qualified", courseName: "Data" }));
  assert.equal(recordPredicate({}), null);
});

test("operator objects in the query become empty text", () => {
  assert.equal(str({ $ne: "" }), "");
  const f = buildScopedFilter(req(admin, { school: { $ne: "" } }));
  assert.equal(f.student.school, undefined);
});

test("escapeRegex neutralises regex characters", () => {
  assert.equal(new RegExp(escapeRegex("a.b(c")).test("axb(c"), false);
  assert.equal(new RegExp(escapeRegex("a.b(c")).test("a.b(c"), true);
});

test("session names are validated and sorted newest first", () => {
  assert.equal(validateSessionName("2026-27 July-December"), null);
  assert.ok(validateSessionName("bad name"));
  const sorted = ["2025-26 Jan-June", "2026-27 July-December", "2026-27 Jan-June"].sort(byNewest);
  assert.deepEqual(sorted, ["2026-27 July-December", "2026-27 Jan-June", "2025-26 Jan-June"]);
});

test("certificate type is decided by file bytes, not the name", () => {
  assert.equal(detectContentType(Buffer.from("%PDF-1.4 ....")), "application/pdf");
  assert.equal(detectContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), "image/jpeg");
  assert.equal(detectContentType(Buffer.from("MZ executable bytes")), "");
});

test("NPTEL Top 5 tick-box only survives on a Qualified course", () => {
  // Legacy rank still counts and is preserved.
  const q = normalizeRecord({ certificateStatus: "Qualified", score: 92, nationalRank: 3 });
  assert.equal(q.topPerformer, true);
  assert.equal(q.nationalRank, 3);
  // The tick-box on its own (no rank any more) counts for a Qualified course.
  const ticked = normalizeRecord({ certificateStatus: "Qualified", score: 92, topPerformer: true });
  assert.equal(ticked.topPerformer, true);
  assert.equal(ticked.nationalRank, null);
  // Unticked / out-of-range legacy ranks never count.
  assert.equal(normalizeRecord({ certificateStatus: "Qualified", score: 92, topPerformer: false }).topPerformer, false);
  assert.equal(normalizeRecord({ certificateStatus: "Qualified", score: 92, nationalRank: 6 }).topPerformer, false);
  const w = normalizeRecord({ certificateStatus: "Withheld", nationalRank: 1, topPerformer: true });
  assert.equal(w.topPerformer, false);
  assert.equal(w.nationalRank, null);
  const n = normalizeRecord({ certificateStatus: "Not Qualified", examStatus: "Absent", nationalRank: 2, topPerformer: true });
  assert.equal(n.topPerformer, false);
});

// ---- course length format and the "same course, different session" rule ----
const { normalizeDuration } = require("../utils/duration");
const { findDuplicate, duplicateMessage, sameName } = require("../utils/recordKeys");

test("duration: every spelling becomes '<n> Weeks'", () => {
  for (const v of ["12", "12 weeks", "12 WEEKS", "12-week", "12weeks", " 12  Weeks ", 12, "12.0", "12 wks"]) {
    assert.equal(normalizeDuration(v), "12 Weeks", String(v));
  }
  assert.equal(normalizeDuration("4"), "4 Weeks");
  assert.equal(normalizeDuration("8 week"), "8 Weeks");
  assert.equal(normalizeDuration(""), "");
  assert.equal(normalizeDuration(null), "");
  assert.equal(normalizeDuration("self   paced"), "self paced"); // not a number of weeks: kept, spacing tidied
  assert.equal(normalizeDuration("0"), "0"); // out of range is not turned into weeks
  assert.equal(normalizeDuration("99 weeks"), "99 weeks");
});

test("same course may repeat in another session, never twice in one session", () => {
  const records = [{ _id: "1", courseName: "Data Structures", session: "2026-27 Jan-June" }];
  assert.ok(findDuplicate(records, { courseName: "  data   structures ", session: "2026-27 Jan-June" }));
  assert.equal(findDuplicate(records, { courseName: "Data Structures", session: "2026-27 July-December" }), undefined);
  assert.equal(findDuplicate(records, { courseName: "Operating Systems", session: "2026-27 Jan-June" }), undefined);
  // editing the record itself is not a clash with itself
  assert.equal(findDuplicate(records, { courseName: "Data Structures", session: "2026-27 Jan-June" }, "1"), undefined);
  assert.match(duplicateMessage("Data Structures", "2026-27 Jan-June"), /different session/);
});

test("same person means the same name, ignoring capitals and spacing", () => {
  assert.equal(sameName("E Magesh  Kumar", "e magesh kumar"), true);
  assert.equal(sameName("E Magesh Kumar", "Someone Else"), false);
});

test("record rules: course length is tidied, bad values are refused with a 400", () => {
  const { buildRecord } = require("../db/records");
  const ok = buildRecord(null, { courseName: "  Cloud  Computing ", courseDuration: "12 weeks", session: "2026-27 Jan-June" });
  assert.equal(ok.courseName, "Cloud  Computing");
  assert.equal(ok.courseDuration, "12 Weeks");
  assert.equal(ok.certificateStatus, "Not Qualified");
  assert.throws(() => buildRecord(null, {}), /Course name is required/);
  assert.throws(() => buildRecord(null, { courseName: "X", certificateStatus: "Qualified", score: 30 }), /score of 40/);
  assert.throws(() => buildRecord(null, { courseName: "X", examDate: "not a date" }), /not valid/);
  assert.throws(() => buildRecord(null, { courseName: "X", assignmentStatus: "Whatever" }), /assignment status/);
  const q = buildRecord(null, { courseName: "X", certificateStatus: "Qualified", score: 82 });
  assert.equal(q.grade, "Elite+Silver");
  assert.equal(q.status, "Qualified");
  assert.ok(q.certificateReceivedDate instanceof Date);
});

test("likePattern turns text into a safe SQL 'contains' pattern", () => {
  assert.equal(likePattern("data"), "%data%");
  assert.equal(likePattern("50%_off\\"), "%50\\%\\_off\\\\%");
});

test("connection string: ?sslmode=require is removed (SSL is set explicitly), everything else is kept", () => {
  const { _withoutSslMode, isUuid } = require("../db/pool");
  const url = "postgresql://postgres.abc:p%40ss@aws-0-ap-south-1.pooler.supabase.com:5432/postgres";
  assert.equal(_withoutSslMode(url), url);
  const cleaned = _withoutSslMode(url + "?sslmode=require");
  assert.ok(!/sslmode/.test(cleaned) && /p%40ss@aws-0-ap-south-1/.test(cleaned) && /\/postgres/.test(cleaned));
  assert.ok(/pgbouncer=true/.test(_withoutSslMode(url + "?sslmode=require&pgbouncer=true")));
  assert.equal(isUuid("65080e62-3990-49bb-9f8b-d404d678726a"), true);
  assert.equal(isUuid("65080e62"), false);
  assert.equal(isUuid("1; drop table users"), false);
});
