// Route-level tests for the student portal, with the database replaced by in-memory stand-ins.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

process.env.NODE_ENV = "test";
const Students = require("../db/students");
const Audit = require("../db/audit");
const Certificates = require("../db/certificates");

const makeStudent = () => {
  const records = [
    { _id: "r1", courseName: "Python for Data Science", session: "S1", certificateStatus: "Qualified", certificateDocUrl: "", verified: false },
    { _id: "r2", courseName: "Cloud Computing", session: "S1", certificateStatus: "Not Qualified", certificateDocUrl: "", verified: false },
    { _id: "r3", courseName: "Data Mining", session: "S1", certificateStatus: "Qualified", certificateDocUrl: "db:old", verified: true },
  ];
  return { _id: "s1", registerNumber: "21CS001", name: "Ravi Kumar", department: "Department of Computer Science", nptelRecords: records, saves: 0 };
};
let student = makeStudent();
Students.getByRegisterNumber = async (reg) => (reg === student.registerNumber ? student : null);
// Writing one record: keep the new values on the in-memory student and count the save.
Students.updateRecord = async (studentId, recordId, rec) => {
  const i = student.nptelRecords.findIndex((r) => r._id === recordId);
  student.nptelRecords[i] = { ...student.nptelRecords[i], ...rec, _id: recordId };
  student.saves++;
  return student.nptelRecords[i];
};
Audit.create = async () => {};
Certificates.create = async () => "newfile";
Certificates.remove = async () => {};

const express = require("express");
const app = express();
app.use(express.json());
app.use("/api/portal", require("../routes/portalRoutes"));
const server = http.createServer(app);
let base;
test.before(() => new Promise((ok) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); })));
test.after(() => server.close());

const post = (p, body) => fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const pdf = () => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20 * 1024, 65)]);
const upload = (fields, buf = pdf(), name = "c.pdf", type = "application/pdf") => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (buf) fd.append("certificate", new Blob([buf], { type }), name);
  return fetch(base + "/api/portal/upload", { method: "POST", body: fd });
};
const who = { registerNumber: "21cs001", name: "  ravi   KUMAR " };

test("lookup works with sloppy capitals and spaces, and lists each course's state", async () => {
  const r = await post("/api/portal/lookup", who);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.courses.map((c) => c.state), ["ready", "notReady", "verified"]);
  assert.equal(j.courses[0].canUpload, true);
});

test("wrong name is refused with a generic message", async () => {
  const r = await post("/api/portal/lookup", { registerNumber: "21CS001", name: "Somebody Else" });
  assert.equal(r.status, 404);
});

test("upload to a Qualified course works and is saved as an unverified student upload", async () => {
  const r = await upload({ ...who, recordId: "r1" });
  assert.equal(r.status, 200);
  const rec = student.nptelRecords[0];
  assert.equal(rec.certificateSource, "student");
  assert.equal(rec.verified, false);
  assert.equal(rec.certificateDocUrl, "db:newfile");
  assert.equal(student.saves, 1);
});

test("a second upload to the same course is refused (needs staff)", async () => {
  const r = await upload({ ...who, recordId: "r1" });
  assert.equal(r.status, 409);
});

test("a course that is not Qualified yet, or already verified, cannot be uploaded", async () => {
  assert.equal((await upload({ ...who, recordId: "r2" })).status, 409);
  assert.equal((await upload({ ...who, recordId: "r3" })).status, 409);
});

test("fake files and wrong sizes are refused", async () => {
  const fakeExe = Buffer.concat([Buffer.from("MZ......"), Buffer.alloc(20 * 1024, 1)]);
  assert.equal((await upload({ ...who, recordId: "r2" }, fakeExe, "x.pdf")).status, 400);
  assert.equal((await upload({ ...who, recordId: "r2" }, Buffer.from("%PDF-1.4 tiny"), "x.pdf")).status, 400);
  assert.equal((await upload({ ...who, recordId: "r2" }, Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(150 * 1024)]), "x.pdf")).status, 400);
});

test("a course that belongs to no one on this record is refused", async () => {
  assert.equal((await upload({ ...who, recordId: "zzz" })).status, 404);
});

test("after repeated wrong guesses the register number is locked", async () => {
  student = makeStudent();
  let last;
  for (let i = 0; i < 9; i++) last = await post("/api/portal/lookup", { registerNumber: "21CS001", name: "Wrong " + i });
  assert.equal(last.status, 429);
  const right = await post("/api/portal/lookup", who);
  assert.equal(right.status, 429); // even the right name waits until the lock ends
});
