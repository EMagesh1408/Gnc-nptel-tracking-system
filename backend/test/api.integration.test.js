// End-to-end test of the real server against a real PostgreSQL database (the same engine Supabase runs).
//
// It is skipped unless TEST_DATABASE_URL is set, and it ERASES everything in that database, so it only accepts a
// database on your own computer (localhost). Never point it at your Supabase project.
//
//   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/nptel_test npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const path = require("node:path");

const URL_ = process.env.TEST_DATABASE_URL;
const SKIP = !URL_
  ? "set TEST_DATABASE_URL (a LOCAL PostgreSQL) to run the end-to-end test"
  : /@(localhost|127\.0\.0\.1)(:|\/)/.test(URL_)
    ? false
    : "TEST_DATABASE_URL must be on localhost: this test erases the database";

let server;
let base;
const PORT = 20000 + Math.floor(Math.random() * 20000);
const ADMIN = { username: "testadmin", password: "Strong12345pw" };

const call = async (method, p, { token, json, form } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  }
  if (form) body = form;
  const res = await fetch(base + p, { method, headers, body });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
};

const pdf = (kb = 20) => Buffer.concat([Buffer.from("%PDF-1.4\n"), crypto.randomBytes(kb * 1024)]);
const certForm = (buf, extra = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  fd.append("certificate", new Blob([buf], { type: "application/pdf" }), "cert.pdf");
  return fd;
};

const withDb = async (fn) => {
  const { Client } = require("pg");
  const c = new Client({ connectionString: URL_ });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
};

const S = {}; // state shared by the steps below (they run in order)

test.before(async () => {
  if (SKIP) return;
  await withDb((c) => c.query("drop schema public cascade; create schema public;"));
  server = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      DATABASE_URL: URL_,
      PORT: String(PORT),
      NODE_ENV: "test",
      JWT_SECRET: crypto.randomBytes(48).toString("hex"),
      CLIENT_ORIGIN: "http://localhost:5173,http://localhost:5174",
      ADMIN_USERNAME: ADMIN.username,
      ADMIN_PASSWORD: ADMIN.password,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  base = `http://127.0.0.1:${PORT}`;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      if ((await fetch(base + "/api/health")).ok) return;
    } catch {
      /* not up yet */
    }
  }
  throw new Error("server did not start:\n" + log);
});

test.after(() => {
  if (server) server.kill();
});

test("health check reports the database", { skip: SKIP }, async () => {
  const r = await call("GET", "/api/health");
  assert.equal(r.status, 200);
  assert.equal(r.data.database, "connected");
});

test("admin signs in (any capitals) and a wrong password is refused", { skip: SKIP }, async () => {
  assert.equal((await call("POST", "/api/auth/login", { json: { username: ADMIN.username, password: "wrong-password" } })).status, 401);
  const r = await call("POST", "/api/auth/login", { json: { username: "TestAdmin", password: ADMIN.password } });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, "admin");
  assert.ok(r.data.user.id);
  assert.equal(r.data.user.password, undefined);
  S.admin = r.data.token;
});

test("default sessions exist and the admin can add one (and not twice)", { skip: SKIP }, async () => {
  const list = await call("GET", "/api/sessions", { token: S.admin });
  assert.ok(list.data.includes("2026-27 Jan-June"));
  const add = await call("POST", "/api/sessions", { token: S.admin, json: { name: "2030-31 Jan-June" } });
  assert.equal(add.status, 201);
  assert.equal((await call("POST", "/api/sessions", { token: S.admin, json: { name: "2030-31 jan-june" } })).status, 409);
  S.newSessionId = add.data._id;
  const manage = await call("GET", "/api/sessions/manage", { token: S.admin });
  assert.ok(manage.data.some((s) => s.name === "2030-31 Jan-June" && s.id));
});

test("admin creates Staff and HOD accounts for one programme", { skip: SKIP }, async () => {
  const h = await call("GET", "/api/hierarchy", { token: S.admin });
  const school = h.data.find((s) => s.departments.some((d) => d.department === "Department of Mathematics"));
  S.school = school.school;
  S.dept = "Department of Mathematics";
  S.prog = "B.Sc. Mathematics";
  const staff = await call("POST", "/api/users", {
    token: S.admin,
    json: { name: "Maths Staff", fullName: "Asha Staff", username: "Asha.Staff", password: "Staffpass12345", role: "staff", school: S.school, department: S.dept },
  });
  assert.equal(staff.status, 201, JSON.stringify(staff.data));
  const hod = await call("POST", "/api/users", {
    token: S.admin,
    json: { name: "Maths HOD", fullName: "Ravi HOD", username: "ravi.hod", password: "Hodpass123456", role: "hod", school: S.school, department: S.dept },
  });
  assert.equal(hod.status, 201);
  const dup = await call("POST", "/api/users", {
    token: S.admin,
    json: { name: "Dup", fullName: "Dup Person", username: "asha.staff", password: "Staffpass12345", role: "staff", school: S.school, department: S.dept },
  });
  assert.equal(dup.status, 409);
  S.staffId = staff.data.id;
  const list = await call("GET", "/api/users?search=asha", { token: S.admin });
  assert.equal(list.data.length, 1);
  S.staff = (await call("POST", "/api/auth/login", { json: { username: "asha.staff", password: "Staffpass12345" } })).data.token;
  S.hod = (await call("POST", "/api/auth/login", { json: { username: "ravi.hod", password: "Hodpass123456" } })).data.token;
  assert.ok(S.staff && S.hod);
});

test("staff adds a student with two sessions of the same course; the same session twice is refused", { skip: SKIP }, async () => {
  const body = {
    registerNumber: " 24mat001 ",
    name: "Meena Kumari",
    programme: S.prog,
    academicYear: "2024-2025",
    batch: "2024-27",
    year: "II",
    section: "A",
    records: [
      { courseName: "Cloud Computing", session: "2026-27 Jan-June", courseDuration: "12" },
      { courseName: "Cloud Computing", session: "2026-27 July-December", courseDuration: "8 weeks" },
    ],
  };
  const r = await call("POST", "/api/students", { token: S.staff, json: body });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.registerNumber, "24MAT001");
  assert.deepEqual(r.data.nptelRecords.map((x) => x.courseDuration), ["12 Weeks", "8 Weeks"]);
  assert.ok(r.data.nptelRecords.every((x) => x._id && x.status === "Not Enrolled"));
  S.stu = r.data;
  const bad = await call("POST", "/api/students", {
    token: S.staff,
    json: { ...body, registerNumber: "24MAT002", records: [{ courseName: "Data  Mining", session: "S" }, { courseName: "data mining", session: "S" }] },
  });
  assert.equal(bad.status, 409);
  assert.match(bad.data.message, /different session/);
});

test("the same register number + name is merged into the existing student; other names and repeats are refused", { skip: SKIP }, async () => {
  const same = { registerNumber: "24MAT001", name: "MEENA  KUMARI", programme: S.prog, academicYear: "2024-2025", year: "II" };
  const lookup = await call("GET", "/api/students/lookup?registerNumber=24mat001&name=Meena%20Kumari", { token: S.staff });
  assert.equal(lookup.data.exists, true);
  assert.equal(lookup.data.sameName, true);
  assert.equal(lookup.data.courses.length, 2);
  assert.equal((await call("GET", "/api/students/lookup?registerNumber=NOPE999", { token: S.staff })).data.exists, false);

  const merged = await call("POST", "/api/students", { token: S.staff, json: { ...same, records: [{ courseName: "Cloud Computing", session: "2027-28 Jan-June" }] } });
  assert.equal(merged.status, 200, JSON.stringify(merged.data));
  assert.equal(merged.data.merged, true);
  assert.equal(merged.data.nptelRecords.length, 3);
  const repeat = await call("POST", "/api/students", { token: S.staff, json: { ...same, records: [{ courseName: "cloud computing", session: "2027-28 Jan-June" }] } });
  assert.equal(repeat.status, 409);
  const other = await call("POST", "/api/students", { token: S.staff, json: { ...same, name: "Someone Else", records: [{ courseName: "X", session: "S" }] } });
  assert.equal(other.status, 409);
  assert.equal((await call("POST", "/api/students", { token: S.staff, json: { ...same } })).status, 409); // exists, no course
});

test("Excel upload: new student, extra course for a known student, repeats and wrong names are skipped with reasons", { skip: SKIP }, async () => {
  const row = (reg, name, course, session, weeks) => ({ registerNumber: reg, name, programme: S.prog, year: "I", courseName: course, session, courseDuration: weeks });
  const r = await call("POST", "/api/students/bulk", {
    token: S.staff,
    json: {
      students: [
        row("24MAT010", "Bulk One", "Python for Data Science", "2026-27 Jan-June", "12 weeks"),
        row("24MAT010", "Bulk One", "Python for Data Science", "2026-27 July-December", "12"),
        row("24MAT010", "Bulk One", "python for data science", "2026-27 Jan-June", "12"),
        row("24MAT010", "Not Bulk One", "Joy of Computing", "2026-27 Jan-June", "8"),
        row("24MAT001", "Meena Kumari", "Data Mining", "2026-27 Jan-June", "4 Weeks"),
        { registerNumber: "", name: "x" },
      ],
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.createdCount, 1);
  assert.equal(r.data.updatedCount, 2);
  assert.equal(r.data.skippedCount, 3);
  assert.ok(r.data.skipped.some((s) => /Same course already recorded/.test(s.reason)));
  assert.ok(r.data.skipped.some((s) => /must match/.test(s.reason)));
  const one = (await call("GET", "/api/students?search=bulk%20one", { token: S.staff })).data[0];
  assert.deepEqual(one.nptelRecords.map((x) => x.courseDuration), ["12 Weeks", "12 Weeks"]);
  // No Exam Fees / exam-date cells in those rows: auto Enrolled, Exam Fees Not Paid (not registered).
  assert.ok(one.nptelRecords.every((x) => x.enrollmentStatus === true && x.examFeeStatus === "Not Paid" && x.examRegistrationStatus === false));
});

test("editing a student and a course; the course and session rule also applies to edits", { skip: SKIP }, async () => {
  const upd = await call("PUT", `/api/students/${S.stu._id}`, { token: S.staff, json: { name: "Meena K", section: "B" } });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.name, "Meena K");
  const [r1, r2] = S.stu.nptelRecords;
  const clash = await call("PUT", `/api/students/${S.stu._id}/records/${r2._id}`, { token: S.staff, json: { session: "2026-27 Jan-June" } });
  assert.equal(clash.status, 409);
  const q = await call("PUT", `/api/students/${S.stu._id}/records/${r1._id}`, {
    token: S.staff,
    json: { enrollmentStatus: true, examRegistrationStatus: true, examStatus: "Attended", assignmentStatus: "Completed", certificateStatus: "Qualified", score: 82 },
  });
  assert.equal(q.status, 200, JSON.stringify(q.data));
  const rec = q.data.nptelRecords.find((x) => x._id === r1._id);
  assert.equal(rec.grade, "Elite+Silver");
  assert.equal(rec.status, "Qualified");
  assert.equal((await call("PUT", `/api/students/${S.stu._id}/records/${r1._id}`, { token: S.staff, json: { score: 150 } })).status, 400);
  assert.equal((await call("PUT", `/api/students/${S.stu._id}/records/${r2._id}`, { token: S.staff, json: { certificateStatus: "Qualified", score: 20 } })).status, 400);
  S.recQ = r1._id;
  S.stu = q.data;
});

test("certificate: upload, read back byte for byte, verify by HOD, and it stays private", { skip: SKIP }, async () => {
  const file = pdf(24);
  const up = await call("POST", `/api/students/${S.stu._id}/records/${S.recQ}/certificate`, { token: S.staff, form: certForm(file) });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const rec = up.data.nptelRecords.find((x) => x._id === S.recQ);
  assert.match(rec.certificateDocUrl, /^db:[0-9a-f-]{36}$/);
  assert.equal(rec.verified, false);
  assert.equal(rec.certificateSource, "staff");
  const got = await call("GET", `/api/students/${S.stu._id}/records/${S.recQ}/certificate`, { token: S.staff });
  assert.equal(got.status, 200);
  assert.ok(Buffer.compare(got.data, file) === 0, "certificate bytes must be identical");
  assert.equal((await call("GET", `/api/students/${S.stu._id}/records/${S.recQ}/certificate`)).status, 401);
  const fake = await call("POST", `/api/students/${S.stu._id}/records/${S.recQ}/certificate`, { token: S.staff, form: certForm(Buffer.from("MZ not a pdf".padEnd(20000, "x"))) });
  assert.equal(fake.status, 400);
  assert.equal((await call("PUT", `/api/students/${S.stu._id}/records/${S.recQ}/verify`, { token: S.staff, json: { verified: true } })).status, 403);
  const ver = await call("PUT", `/api/students/${S.stu._id}/records/${S.recQ}/verify`, { token: S.hod, json: { verified: true } });
  assert.equal(ver.status, 200);
  assert.equal(ver.data.nptelRecords.find((x) => x._id === S.recQ).verified, true);
  // replacing the file removes the old one and resets verification
  const again = await call("POST", `/api/students/${S.stu._id}/records/${S.recQ}/certificate`, { token: S.staff, form: certForm(pdf(30)) });
  assert.equal(again.data.nptelRecords.find((x) => x._id === S.recQ).verified, false);
  const n = await withDb(async (c) => (await c.query("select count(*)::int n from certificate_files")).rows[0].n);
  assert.equal(n, 1);
});

test("search, filters and the dashboard numbers agree", { skip: SKIP }, async () => {
  assert.equal((await call("GET", "/api/students?search=24MAT001", { token: S.staff })).data.length, 1);
  assert.equal((await call("GET", "/api/students?search=%25", { token: S.staff })).data.length, 0); // % is a plain character
  const q = await call("GET", "/api/students?status=Qualified", { token: S.staff });
  assert.equal(q.data.length, 1);
  assert.equal(q.data[0].nptelRecords.length, 1);
  const sess = await call("GET", "/api/students?session=" + encodeURIComponent("2026-27 Jan-June"), { token: S.hod });
  assert.ok(sess.data.length >= 2 && sess.data.every((s) => s.nptelRecords.every((r) => r.session === "2026-27 Jan-June")));
  assert.equal((await call("GET", "/api/students?year[$ne]=x", { token: S.staff })).status, 200);
  const sum = await call("GET", "/api/analytics/summary", { token: S.staff });
  assert.equal(sum.status, 200, JSON.stringify(sum.data));
  assert.equal(sum.data.totalStudents, 2);
  assert.equal(sum.data.qualifiedStudents, 1);
  assert.ok(sum.data.totalCourses >= 5);
  const adminSum = await call("GET", "/api/analytics/summary?school=" + encodeURIComponent("Other"), { token: S.admin });
  assert.equal(adminSum.data.totalStudents, 0);
  // staff of another programme see nothing of this one
  const hier = (await call("GET", "/api/hierarchy", { token: S.admin })).data;
  const dept2 = hier.flatMap((s) => s.departments.map((d) => ({ school: s.school, department: d.department }))).find((d) => d.department === "Department of Physics");
  await call("POST", "/api/users", { token: S.admin, json: { name: "Physics Staff", fullName: "Phy Staff", username: "phy.staff", password: "Staffpass12345", role: "staff", school: dept2.school, department: dept2.department } });
  const phy = (await call("POST", "/api/auth/login", { json: { username: "phy.staff", password: "Staffpass12345" } })).data.token;
  assert.equal((await call("GET", "/api/students", { token: phy })).data.length, 0);
  assert.equal((await call("GET", `/api/students/${S.stu._id}`, { token: phy })).status, 403);
  assert.equal((await call("GET", `/api/students/${S.stu._id}/records/${S.recQ}/certificate`, { token: phy })).status, 403);
  assert.equal((await call("GET", "/api/students/not-a-real-id", { token: S.staff })).status, 404);
});

test("student portal: lookup, upload to a Qualified course, then it waits for verification", { skip: SKIP }, async () => {
  const r = await call("POST", `/api/students/${S.stu._id}/records`, {
    token: S.staff,
    json: { courseName: "Joy of Computing", session: "2026-27 Jan-June", enrollmentStatus: true, examRegistrationStatus: true, examStatus: "Attended", assignmentStatus: "Completed", certificateStatus: "Qualified", score: 66 },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const rec = r.data.nptelRecords.find((x) => x.courseName === "Joy of Computing");
  assert.equal(rec.grade, "Elite");
  assert.equal((await call("POST", "/api/portal/lookup", { json: { registerNumber: "24mat001", name: "wrong name" } })).status, 404);
  const look = await call("POST", "/api/portal/lookup", { json: { registerNumber: "24mat001", name: "  meena   k " } });
  assert.equal(look.status, 200, JSON.stringify(look.data));
  assert.equal(look.data.courses.find((c) => c.courseName === "Joy of Computing").state, "ready");
  assert.equal((await call("GET", "/api/portal/app-info")).status, 200);
  const form = () => certForm(pdf(20), { registerNumber: "24MAT001", name: "Meena K", recordId: rec._id });
  const up = await call("POST", "/api/portal/upload", { form: form() });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.equal((await call("POST", "/api/portal/upload", { form: form() })).status, 409);
  const hod = await call("GET", "/api/students?search=24MAT001", { token: S.hod });
  const saved = hod.data[0].nptelRecords.find((x) => x._id === rec._id);
  assert.equal(saved.certificateSource, "student");
  assert.equal(saved.verified, false);
});

test("course catalogue: add many, no duplicates, rename, staff see only their programme", { skip: SKIP }, async () => {
  const add = await call("POST", "/api/courses", { token: S.admin, json: { school: S.school, departments: [S.dept], names: ["Cloud Computing", "cloud  computing", "Data Mining", "Joy of Computing"] } });
  assert.equal(add.status, 201, JSON.stringify(add.data));
  const list = await call("GET", "/api/courses", { token: S.staff });
  assert.equal(list.data.length, 3);
  const id = list.data.find((c) => c.name === "Data Mining")._id;
  assert.equal((await call("PUT", `/api/courses/${id}`, { token: S.admin, json: { name: "Cloud Computing" } })).status, 409);
  assert.equal((await call("PUT", `/api/courses/${id}`, { token: S.admin, json: { name: "Data Mining 2" } })).status, 200);
  assert.equal((await call("DELETE", `/api/courses/${id}`, { token: S.admin })).status, 200);
  assert.equal((await call("GET", "/api/courses", { token: S.staff })).data.length, 2);
});

test("programmes: add, edit, protected while in use, delete", { skip: SKIP }, async () => {
  const add = await call("POST", "/api/hierarchy/programmes", { token: S.admin, json: { school: S.school, name: "Test Science", degrees: ["B.Sc. Test Science"] } });
  assert.equal(add.status, 201, JSON.stringify(add.data));
  const again = await call("POST", "/api/hierarchy/programmes", { token: S.admin, json: { school: S.school, name: "Test Science" } });
  assert.equal(again.status, 409);
  const h = await call("GET", "/api/hierarchy", { token: S.staff });
  assert.ok(h.data.flatMap((s) => s.departments).some((d) => d.department === "Department of Test Science" && d.custom));
  assert.equal((await call("PUT", `/api/hierarchy/programmes/${add.data.id}`, { token: S.admin, json: { degrees: ["B.Sc. Test Science", "M.Sc. Test Science"] } })).status, 200);
  assert.equal((await call("DELETE", `/api/hierarchy/programmes/${add.data.id}`, { token: S.admin })).status, 200);
});

test("sessions in use cannot be deleted; unused ones can", { skip: SKIP }, async () => {
  const manage = await call("GET", "/api/sessions/manage", { token: S.admin });
  const used = manage.data.find((s) => s.name === "2026-27 Jan-June");
  assert.ok(used.courses >= 4 && used.students >= 2);
  assert.equal((await call("DELETE", `/api/sessions/${used.id}`, { token: S.admin })).status, 409);
  assert.equal((await call("DELETE", `/api/sessions/${S.newSessionId}`, { token: S.admin })).status, 200);
});

test("audit log records the actions and only the admin can read it", { skip: SKIP }, async () => {
  assert.equal((await call("GET", "/api/audit", { token: S.staff })).status, 403);
  const r = await call("GET", "/api/audit", { token: S.admin });
  assert.equal(r.status, 200);
  assert.ok(r.data.total > 10);
  const actions = new Set(r.data.items.map((i) => i.action));
  for (const a of ["student.create", "certificate.upload", "user.create"]) assert.ok(actions.has(a), a);
  const f = await call("GET", "/api/audit?action=student&search=meena", { token: S.admin });
  assert.ok(f.data.items.length > 0 && f.data.items.every((i) => i.action.startsWith("student")));
});

test("accounts: disable, password reset, own password change signs old sessions out", { skip: SKIP }, async () => {
  assert.equal((await call("PUT", `/api/users/${S.staffId}`, { token: S.admin, json: { active: false } })).status, 200);
  assert.equal((await call("POST", "/api/auth/login", { json: { username: "asha.staff", password: "Staffpass12345" } })).status, 403);
  assert.equal((await call("GET", "/api/students", { token: S.staff })).status, 401);
  await call("PUT", `/api/users/${S.staffId}`, { token: S.admin, json: { active: true, password: "Newstaffpass99" } });
  const login = await call("POST", "/api/auth/login", { json: { username: "asha.staff", password: "Newstaffpass99" } });
  assert.equal(login.status, 200);
  const old = login.data.token;
  await new Promise((r) => setTimeout(r, 1100));
  const ch = await call("PUT", "/api/auth/password", { token: old, json: { currentPassword: "Newstaffpass99", newPassword: "Another12345pw" } });
  assert.equal(ch.status, 200, JSON.stringify(ch.data));
  assert.equal((await call("GET", "/api/students", { token: old })).status, 401);
  assert.equal((await call("GET", "/api/students", { token: ch.data.token })).status, 200);
  S.staff = ch.data.token;
  const photo = "data:image/png;base64," + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000, 1)]).toString("base64");
  const av = await call("PUT", "/api/auth/avatar", { token: S.staff, json: { image: photo } });
  assert.equal(av.status, 200, JSON.stringify(av.data).slice(0, 200));
  assert.ok((await call("GET", "/api/auth/me", { token: S.staff })).data.user.avatar);
});

test("deleting a record or a student removes its certificate files too, and every table is locked for the public API", { skip: SKIP }, async () => {
  const s = (await call("GET", "/api/students?search=24MAT001", { token: S.staff })).data[0];
  const withCert = s.nptelRecords.filter((r) => r.certificateDocUrl);
  assert.equal(withCert.length, 2);
  const del = await call("DELETE", `/api/students/${s._id}/records/${withCert[0]._id}`, { token: S.staff });
  assert.equal(del.status, 200);
  assert.equal((await call("DELETE", `/api/students/${s._id}`, { token: S.hod })).status, 403);
  assert.equal((await call("DELETE", `/api/students/${s._id}`, { token: S.staff })).status, 200);
  await withDb(async (c) => {
    assert.equal((await c.query("select count(*)::int n from certificate_files")).rows[0].n, 0);
    assert.equal((await c.query("select count(*)::int n from nptel_records where student_id = $1", [s._id])).rows[0].n, 0);
    const open = await c.query("select count(*)::int n from pg_tables where schemaname = 'public' and not rowsecurity");
    assert.equal(open.rows[0].n, 0, "row level security must be on for every table");
  });
});
