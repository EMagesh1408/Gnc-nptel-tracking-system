// Checks the MongoDB -> Supabase copy with a few made-up "old MongoDB" documents.
// Needs a local PostgreSQL like the end-to-end test (TEST_DATABASE_URL); skipped otherwise.
const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { uuidFor, importData } = require("../utils/mongoImport");

const URL_ = process.env.TEST_DATABASE_URL;
const SKIP = URL_ && /@(localhost|127\.0\.0\.1)(:|\/)/.test(URL_) ? false : "set TEST_DATABASE_URL (a LOCAL PostgreSQL) to run this test";

test("uuidFor is stable and different for different ids", () => {
  assert.equal(uuidFor("64f0c0ffee0000000000aaaa"), uuidFor("64f0c0ffee0000000000aaaa"));
  assert.notEqual(uuidFor("64f0c0ffee0000000000aaaa"), uuidFor("64f0c0ffee0000000000aaab"));
  assert.match(uuidFor("x"), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(uuidFor(null), null);
});

test("old MongoDB documents are copied, repaired to today's rules, and a second run changes nothing", { skip: SKIP }, async () => {
  const { Client } = require("pg");
  const { applySchema } = require("../db/migrate");
  process.env.DATABASE_URL = URL_;
  const c = new Client({ connectionString: URL_ });
  await c.connect();
  await c.query("drop schema public cascade; create schema public;");
  await applySchema();

  const hash = await bcrypt.hash("OldPassword123", 4);
  const file = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(15000, 7)]);
  const docs = {
    users: [
      { _id: "u1", name: "NPTEL Admin", username: "magesh", usernameDisplay: "Magesh", password: hash, role: "admin", active: true, createdAt: new Date("2026-01-01") },
      { _id: "u2", name: "Maths Staff", fullName: "Asha", username: "asha", password: hash, role: "staff", school: "School of Sciences", department: "Department of Mathematics", active: true },
      { _id: "u3", name: "Legacy", email: "old@college.edu", password: hash, role: "hod", school: "School of Sciences", department: "Department of Physics" },
    ],
    sessions: [{ _id: "s1", name: "2026-27 Jan-April" }, { _id: "s2", name: "2026-27 July-December" }],
    programmes: [{ _id: "p1", school: "School of Sciences", department: "Department of Test", programmes: ["B.Sc. Test"], createdBy: "u1" }],
    courses: [{ _id: "c1", school: "School of Sciences", department: "Department of Mathematics", name: "Cloud Computing", nameKey: "cloud computing" }],
    students: [
      {
        _id: "st1", registerNumber: "24mat001", name: "Meena", school: "School of Sciences", department: "Department of Mathematics", programme: "B.Sc. Mathematics", academicYear: "2024-2025", year: "II", createdBy: "u2",
        nptelRecords: [
          { _id: "r1", courseName: "Cloud Computing", courseDuration: "12 weeks", session: "2026-27 Jan-April", enrollmentStatus: true, examRegistrationStatus: true, examStatus: "Attended", assignmentStatus: "Completed", certificateStatus: "Received", score: 82, certificateDocUrl: "db:f1", certificateFileName: "c.pdf", verified: true, addedBy: "u2" },
          { _id: "r2", courseName: "cloud  computing", session: "2026-27 Jan-April" }, // repeat in the same session: skipped with a warning
          { _id: "r3", courseName: "Cloud Computing", session: "2026-27 July-December", courseDuration: 8, examStatus: "Not Attended" },
        ],
      },
      { _id: "st2", registerNumber: "24MAT001", name: "Clash", school: "School of Sciences", department: "Department of Mathematics", academicYear: "2024-2025", year: "II" }, // same register number: refused
    ],
    certificatefiles: [{ _id: "f1", data: { buffer: file }, contentType: "application/pdf", size: file.length, originalName: "c.pdf", student: "st1" }, { _id: "f2", data: file, contentType: "application/pdf", student: "ghost" }],
    auditlogs: [{ _id: "a1", at: new Date(), actor: "u1", actorName: "NPTEL Admin", role: "admin", action: "student.create", target: "24MAT001", detail: "" }, { _id: "a0", at: new Date("2020-01-01"), action: "old.entry" }],
  };

  const first = await importData(docs, c);
  assert.equal(first.report.accounts.copied, 3);
  assert.equal(first.report.students.copied, 1);
  assert.equal(first.report["course records"].copied, 2);
  assert.equal(first.report.certificates.copied, 1);
  assert.equal(first.report["activity log"].copied, 1);
  assert.ok(first.warnings.some((w) => /already used by another student/.test(w)));
  assert.ok(first.warnings.some((w) => /same session|already has that course/.test(w)));
  assert.ok(first.warnings.some((w) => /ghost|its student was not copied/.test(w)));

  const q = async (sql, p) => (await c.query(sql, p)).rows;
  const sessions = (await q("select name from sessions order by name")).map((r) => r.name);
  assert.deepEqual(sessions, ["2026-27 Jan-June", "2026-27 July-December"]);
  const recs = await q("select course_name, course_duration, session, certificate_status, grade, status, verified, certificate_doc_url from nptel_records order by seq");
  assert.equal(recs.length, 2);
  assert.equal(recs[0].course_duration, "12 Weeks");
  assert.equal(recs[0].session, "2026-27 Jan-June");
  assert.equal(recs[0].certificate_status, "Qualified");
  assert.equal(recs[0].grade, "Elite+Silver");
  assert.equal(recs[0].certificate_doc_url, `db:${uuidFor("f1")}`);
  assert.equal(recs[1].course_duration, "8 Weeks");
  const cert = (await q("select data from certificate_files where id = $1", [uuidFor("f1")]))[0];
  assert.ok(Buffer.compare(cert.data, file) === 0);
  const admin = (await q("select password, username_display from users where username = 'magesh'"))[0];
  assert.equal(await bcrypt.compare("OldPassword123", admin.password), true); // the same password still works
  assert.equal(admin.username_display, "Magesh");
  assert.equal((await q("select count(*)::int n from users where email = 'old@college.edu' and username is null"))[0].n, 1);

  const second = await importData(docs, c);
  assert.equal(second.report.accounts.copied, 0);
  assert.equal(second.report.students.copied, 0);
  assert.equal(second.report["course records"].copied, 0);
  assert.equal((await q("select count(*)::int n from nptel_records"))[0].n, 2);
  await c.end();
});
