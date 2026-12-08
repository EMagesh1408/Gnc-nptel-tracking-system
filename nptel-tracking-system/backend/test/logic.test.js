// Run with:  npm test      (no database needed)
const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeRecord, validYearsFor, academicYearFromSession, gradeFromScore } = require("../utils/academic");
const { buildScopedFilter, recordPredicate } = require("../utils/scopedFilter");
const { str, escapeRegex } = require("../utils/query");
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

test("normalizeRecord: verified needs an uploaded certificate", () => {
  const r = normalizeRecord({ certificateStatus: "Qualified", verified: true, certificateDocUrl: "" });
  assert.equal(r.verified, false);
  const ok = normalizeRecord({ certificateStatus: "Qualified", verified: true, certificateDocUrl: "db:1" });
  assert.equal(ok.verified, true);
});

test("staff scope cannot be overridden from the query string", () => {
  const f = buildScopedFilter(req(staff, { school: "Other", department: "Department of Hacking" }));
  assert.equal(f.school, "School A");
  assert.equal(f.department, "Department of Maths");
});

test("admin can filter freely", () => {
  const f = buildScopedFilter(req(admin, { school: "S", department: "D", year: "II" }));
  assert.deepEqual([f.school, f.department, f.year], ["S", "D", "II"]);
});

test("session + status filter the SAME course ($elemMatch)", () => {
  const f = buildScopedFilter(req(admin, { session: "2026-27 Jan-June", status: "Qualified" }));
  assert.deepEqual(f.nptelRecords, { $elemMatch: { session: "2026-27 Jan-June", status: "Qualified" } });
  assert.equal(f["nptelRecords.session"], undefined);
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
  assert.equal(f.school, undefined);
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

test("top performer only survives on a Qualified course", () => {
  const q = normalizeRecord({ certificateStatus: "Qualified", score: 92, topPerformer: true });
  assert.equal(q.topPerformer, true);
  const w = normalizeRecord({ certificateStatus: "Withheld", topPerformer: true });
  assert.equal(w.topPerformer, false);
  const n = normalizeRecord({ certificateStatus: "Not Qualified", examStatus: "Absent", topPerformer: true });
  assert.equal(n.topPerformer, false);
  assert.equal(normalizeRecord({ certificateStatus: "Qualified", score: 70, topPerformer: "yes" }).topPerformer, false);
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

test("Student model: duplicate in one session is rejected, another session is accepted, duration is tidied", async () => {
  const Student = require("../models/Student");
  const base = { registerNumber: "r1", name: "A", school: "S", department: "D", academicYear: "2026-2027", year: "II" };
  const ok = new Student({ ...base, nptelRecords: [
    { courseName: "Cloud Computing", session: "2026-27 Jan-June", courseDuration: "12" },
    { courseName: "Cloud Computing", session: "2026-27 July-December", courseDuration: "8 weeks" },
  ] });
  await ok.validate();
  assert.deepEqual(ok.nptelRecords.map((r) => r.courseDuration), ["12 Weeks", "8 Weeks"]);

  const bad = new Student({ ...base, nptelRecords: [
    { courseName: "Cloud Computing", session: "2026-27 Jan-June" },
    { courseName: "cloud  computing", session: "2026-27 Jan-June" },
  ] });
  await assert.rejects(() => bad.validate(), /already recorded/);
});
