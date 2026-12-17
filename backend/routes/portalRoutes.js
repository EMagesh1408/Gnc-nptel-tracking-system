const express = require("express");
const path = require("path");
const Students = require("../db/students");
const Audit = require("../db/audit");
const { buildRecord } = require("../db/records");
const { uploadCertificate, MIN_FILE_SIZE, MAX_FILE_SIZE, detectContentType, storeCertificate, removeCertificateFile } = require("../middleware/upload");
const { portalLimiter } = require("../middleware/security");
const { sendError } = require("../utils/errors");
const { str } = require("../utils/query");
const { sameName } = require("../utils/names");

// STUDENT PORTAL API -- public (no login). A student proves who they are with Name + Register Number, picks the
// course, and uploads the certificate. The file is saved on that course as "waiting for verification"; it only
// counts once a HOD or Admin verifies it. Everything is re-checked on the server on every call.
const router = express.Router();
router.use(portalLimiter);

const NOT_FOUND = "We could not find a student with this register number and name. Check the spelling exactly as it is on your college record.";

// Lock one register number after too many wrong guesses (on top of the per-address limit above), so nobody can
// guess names for a register number. In memory: resets on restart, which is fine for a short lock.
const MAX_MISSES = 8;
const LOCK_MS = 15 * 60 * 1000;
const misses = new Map();
const isLocked = (reg) => {
  const m = misses.get(reg);
  if (!m) return false;
  if (Date.now() - m.first > LOCK_MS) { misses.delete(reg); return false; }
  return m.count >= MAX_MISSES;
};
const noteMiss = (reg) => {
  const m = misses.get(reg);
  if (!m || Date.now() - m.first > LOCK_MS) misses.set(reg, { count: 1, first: Date.now() });
  else m.count += 1;
  if (misses.size > 5000) for (const [k, v] of misses) if (Date.now() - v.first > LOCK_MS) misses.delete(k);
};

// Finds the student only when BOTH the register number and the name match.
const findStudent = async (registerNumber, name) => {
  const reg = str(registerNumber, 40).toUpperCase();
  if (!reg || !str(name, 120)) return { error: "Enter your register number and your name." };
  if (isLocked(reg)) return { error: "Too many wrong attempts for this register number. Please try again after 15 minutes.", status: 429 };
  const student = await Students.getByRegisterNumber(reg);
  if (!student || !sameName(student.name, name)) {
    noteMiss(reg);
    return { error: NOT_FOUND, status: 404 };
  }
  return { student, reg };
};

// What the student may do with a course right now. `result` is the course's certificate outcome in plain words.
const courseState = (r) => {
  const qualified = r.certificateStatus === "Qualified" || r.certificateStatus === "Received";
  const result = qualified ? "Qualified"
    : r.examStatus === "Absent" ? "Absent for exam"
    : r.certificateStatus === "Withheld" ? "Certificate withheld"
    : r.certificateStatus === "Exam Passed - Assignment Failed" ? "Exam passed, assignment failed"
    : "Result not updated yet";
  if (r.verified) return { state: "verified", canUpload: false, result, text: "Verified by the college" };
  if (r.certificateDocUrl) return { state: "pending", canUpload: false, result, text: "Uploaded - waiting for verification" };
  if (!qualified) {
    const text = r.examStatus === "Absent" ? "You were marked absent for the exam, so there is no certificate for this course."
      : r.certificateStatus === "Withheld" ? "Your certificate is on hold. Please contact your department staff."
      : r.certificateStatus === "Exam Passed - Assignment Failed" ? "You passed the exam, but the assignment requirement was not met, so no certificate is issued."
      : "Your result is not updated yet. Ask your staff to mark this course Qualified first.";
    return { state: "notReady", canUpload: false, result, text };
  }
  return { state: "ready", canUpload: true, result, text: "Ready for your certificate" };
};

const publicCourse = (r) => {
  const validRank = r.certificateStatus === "Qualified" && Number.isInteger(r.nationalRank) && r.nationalRank >= 1 && r.nationalRank <= 5;
  return { id: r._id, courseName: r.courseName, session: r.session || "", topPerformer: r.certificateStatus === "Qualified" && (r.topPerformer === true || validRank), nationalRank: validRank ? r.nationalRank : null, ...courseState(r) };
};

// GET /api/portal/app-info
// The student portal asks for its editable branding text before anyone signs in. Nothing is customised
// in this version, so an empty object is returned and the portal shows its built-in wording.
router.get("/app-info", (req, res) => res.json({}));

// POST /api/portal/lookup   body: { registerNumber, name }
router.post("/lookup", async (req, res) => {
  try {
    const found = await findStudent(req.body.registerNumber, req.body.name);
    if (found.error) return res.status(found.status || 400).json({ message: found.error });
    const { student } = found;
    res.json({
      student: { name: student.name, registerNumber: student.registerNumber, department: student.department },
      courses: student.nptelRecords.map(publicCourse),
      limits: { minKb: MIN_FILE_SIZE / 1024, maxKb: MAX_FILE_SIZE / 1024 },
    });
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/portal/upload   multipart: registerNumber, name, recordId, certificate (file)
router.post("/upload", (req, res) => {
  uploadCertificate.single("certificate")(req, res, async (uploadErr) => {
    if (uploadErr) {
      const tooBig = uploadErr.code === "LIMIT_FILE_SIZE";
      return res.status(400).json({ message: tooBig ? `The certificate is too large. It must be between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.` : `Upload failed. Use a PDF, JPG or PNG between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.` });
    }
    try {
      if (!req.file) return res.status(400).json({ message: "Choose your certificate file first." });
      if (req.file.size < MIN_FILE_SIZE) return res.status(400).json({ message: `The file is too small (${Math.max(1, Math.round(req.file.size / 1024))} KB). It must be between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.` });
      const contentType = detectContentType(req.file.buffer);
      if (!contentType) return res.status(400).json({ message: "This file is not a genuine PDF, JPG or PNG." });

      const found = await findStudent(req.body.registerNumber, req.body.name);
      if (found.error) return res.status(found.status || 400).json({ message: found.error });
      const { student } = found;

      const recordId = str(req.body.recordId, 40);
      const record = student.nptelRecords.find((r) => String(r._id) === recordId);
      if (!record) return res.status(404).json({ message: "That course is not on your record." });
      const state = courseState(record);
      if (!state.canUpload) return res.status(409).json({ message: state.text });

      const ref = await storeCertificate(req.file, student._id, contentType);
      let saved;
      try {
        saved = buildRecord(record, {
          certificateDocUrl: ref,
          certificateFileName: path.basename(req.file.originalname).slice(0, 150),
          certificateReceivedDate: new Date(),
          certificateSource: "student",
          verified: false,
          verifiedAt: null,
        });
        await Students.updateRecord(student._id, record._id, saved);
      } catch (err) {
        await removeCertificateFile(ref); // never leave an orphan file behind
        throw err;
      }

      Audit.create({ actorName: `${student.name} (student portal)`, role: "student", action: "certificate.upload", target: `${student.registerNumber} - ${student.name}`, detail: record.courseName, ip: req.ip || "" });
      res.json({ message: "Certificate uploaded. It will count after your HOD verifies it.", course: publicCourse({ ...saved, _id: record._id }) });
    } catch (err) {
      sendError(err, res);
    }
  });
});

module.exports = router;
