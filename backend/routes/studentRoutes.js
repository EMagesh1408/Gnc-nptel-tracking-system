const express = require("express");
const path = require("path");
const Students = require("../db/students");
const Certificates = require("../db/certificates");
const { buildRecord } = require("../db/records");
const { protect, authorize } = require("../middleware/authMiddleware");
const { validYearsFor, academicYearFromSession } = require("../utils/academic");
const { sendError, HttpError } = require("../utils/errors");
const { buildScopedFilter, recordPredicate } = require("../utils/scopedFilter");
const { audit } = require("../utils/audit");
const { str } = require("../utils/query");
const { uploadCertificate, MIN_FILE_SIZE, MAX_FILE_SIZE, detectContentType, storeCertificate, removeCertificateFile, readCertificate } = require("../middleware/upload");
const { normalizeDuration } = require("../utils/duration");
const { findDuplicate, duplicateMessage, sameName } = require("../utils/recordKeys");

const router = express.Router();
router.use(protect);

const MAX_BULK_ROWS = 2000;

// Only these fields can ever be written from the browser. Everything else (ids, who created the
// record, verification, certificate file, derived status ...) is ignored, however it is sent.
const STUDENT_FIELDS = ["registerNumber", "name", "programme", "academicYear", "batch", "year", "section"];
const RECORD_FIELDS = [
  "courseName", "courseId", "courseDuration", "session", "onlinePlatform", "semester", "examDate", "credit",
  "courseStartDate", "courseEndDate", "instructorInstitute", "enrollmentStatus", "assignmentStatus",
  "examRegistrationStatus", "examFeeStatus", "examStatus", "certificateStatus", "score", "grade", "topPerformer", "nationalRank", "remarks",
];
const pick = (source, keys) => {
  const out = {};
  keys.forEach((k) => { if (source && source[k] !== undefined) out[k] = source[k]; });
  return out;
};

// Bulk-upload status cells, three ways: true / false / null (blank = "decide it automatically").
// Anything else written in the cell is undefined ("not understood") so the row is skipped with a
// reason instead of being silently guessed. The frontend sheet parser applies the same rules for
// the preview; this is the server-side guarantee for direct API uploads.
const _flagKey = (v) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const parseFlagCell = (v) => {
  if (typeof v === "boolean") return v;
  const k = _flagKey(v);
  if (k === "") return null;
  if (["true", "yes", "y", "1", "enrolled", "registered", "examregistered", "paid", "examfeepaid"].includes(k)) return true;
  if (["false", "no", "n", "0", "notenrolled", "notregistered", "examnotregistered", "notpaid", "examfeesnotpaid", "unpaid", "pending"].includes(k)) return false;
  return undefined;
};

// Admin: always. Staff/HOD: only students of their own school + department.
const canAccessStudent = (user, student) => {
  if (user.role === "admin") return true;
  return student.school === user.school && student.department === user.department;
};

// Enforces the college's 3-year UG / 2-year PG structure.
const checkYearValidity = (programme, year) => {
  const allowed = validYearsFor(programme);
  if (!allowed.includes(year)) {
    return `Year "${year}" is not valid for "${programme}" -- this programme only has years: ${allowed.join(", ")}`;
  }
  return null;
};

// The required details of a student (the database would refuse a blank one anyway; this says which).
const missingStudentField = (p) => {
  const need = [["registerNumber", "Register number"], ["name", "Student name"], ["school", "School"], ["department", "Programme"], ["academicYear", "Academic year"], ["year", "Year"]];
  for (const [key, label] of need) if (!String(p[key] ?? "").trim()) return `${label} is required`;
  return null;
};

const findRecord = (student, recordId) => student.nptelRecords.find((r) => String(r._id) === String(recordId)) || null;

// Loads a student and checks the visitor may touch it. Sends the error response itself and
// returns null when the request must stop.
const loadAccessible = async (req, res) => {
  const student = await Students.getById(req.params.id);
  if (!student) {
    res.status(404).json({ message: "Student not found" });
    return null;
  }
  if (!canAccessStudent(req.user, student)) {
    res.status(403).json({ message: "Forbidden: this student belongs to another programme" });
    return null;
  }
  return student;
};

// GET /api/students
router.get("/", async (req, res) => {
  try {
    const scope = { ...buildScopedFilter(req), search: str(req.query.search, 60) };
    const students = await Students.list(scope);
    // With a Session / Status / Course filter, each student shows only the courses that match it, so the table
    // lists exactly the courses the dashboard numbers count.
    const keep = recordPredicate(req.query);
    res.json(keep ? students.map((s) => ({ ...s, nptelRecords: (s.nptelRecords || []).filter(keep) })) : students);
  } catch (err) {
    sendError(err, res);
  }
});

// GET /api/students/lookup?registerNumber=...&name=...
// Used by the Add student form to say, as soon as a register number is typed, whether the student is already in
// the system (and in which sessions), so the person knows the course typed next will be added to that student.
router.get("/lookup", authorize("staff", "hod"), async (req, res) => {
  try {
    const regNo = String(req.query.registerNumber || "").trim().toUpperCase();
    if (!regNo || regNo.length < 4 || regNo.length > 40) return res.json({ exists: false });
    const student = await Students.getByRegisterNumber(regNo);
    if (!student) return res.json({ exists: false });
    if (!canAccessStudent(req.user, student)) return res.json({ exists: true, accessible: false });
    const typedName = String(req.query.name || "").trim();
    res.json({
      exists: true,
      accessible: true,
      name: student.name,
      sameName: typedName ? sameName(student.name, typedName) : null,
      courses: (student.nptelRecords || []).slice(0, 40).map((r) => ({ courseName: r.courseName, session: r.session || "" })),
    });
  } catch (err) {
    sendError(err, res);
  }
});

// GET /api/students/:id
router.get("/:id", async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (student) res.json(student);
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/students  -- create a new student (Staff, HOD)
// School and department are always forced to the account's own.
router.post("/", authorize("staff", "hod"), async (req, res) => {
  try {
    const payload = {
      ...pick(req.body, STUDENT_FIELDS),
      createdBy: req.user._id,
      school: req.user.school,
      department: req.user.department,
    };
    payload.registerNumber = String(payload.registerNumber ?? "").trim().toUpperCase();
    payload.name = String(payload.name ?? "").trim();
    if (!payload.academicYear && req.body.session) payload.academicYear = academicYearFromSession(String(req.body.session));

    const missing = missingStudentField(payload);
    if (missing) return res.status(400).json({ message: missing });
    const yearError = checkYearValidity(payload.programme, payload.year);
    if (yearError) return res.status(400).json({ message: yearError });

    // One person = one student entry. The same register number with the same name is the same person: the
    // course(s) typed in the form are added to that student (the same course in a different session is fine; the
    // same course twice in one session is refused). A different name for a known register number is refused.
    const records = Array.isArray(req.body.records)
      ? req.body.records
          .slice(0, 20)
          .filter((r) => r && String(r.courseName || "").trim())
          .map((r) => buildRecord(null, { ...pick(r, RECORD_FIELDS), addedBy: req.user._id }))
      : [];
    // The same course twice in one session, inside this one form.
    for (let i = 0; i < records.length; i++) {
      if (findDuplicate(records.slice(0, i), records[i])) {
        return res.status(409).json({ message: duplicateMessage(records[i].courseName, records[i].session) });
      }
    }

    const existing = await Students.getByRegisterNumber(payload.registerNumber);
    if (existing) {
      if (!canAccessStudent(req.user, existing)) {
        return res.status(409).json({ message: "This register number already belongs to a student of another programme." });
      }
      if (!sameName(existing.name, payload.name)) {
        return res.status(409).json({
          message: `This register number already belongs to ${existing.name}. Check the register number and the name; the same person must have the same name.`,
        });
      }
      if (!records.length) {
        return res.status(409).json({
          message: `${existing.name} (${existing.registerNumber}) is already in the system. To add another course, search the student and use "+ Add Course", or fill in a course below.`,
        });
      }
      for (const r of records) {
        if (findDuplicate(existing.nptelRecords, r)) {
          return res.status(409).json({ message: duplicateMessage(r.courseName, r.session) });
        }
      }
      const saved = await Students.addRecords(existing._id, records);
      audit(req, "record.create", `${existing.registerNumber} - ${existing.name}`, `${records.length} course(s) added from the add-student form`);
      return res.status(200).json({ ...saved, merged: true, addedCourses: records.length });
    }

    const student = await Students.create(payload, records);
    audit(req, "student.create", `${student.registerNumber} - ${student.name}`);
    res.status(201).json(student);
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/students/bulk  -- bulk create from an uploaded Excel/CSV sheet (Staff, HOD)
// One sheet row = one student + (optionally) one NPTEL course. Staff and HOD can only upload into
// their own school/department, whatever the sheet says.
router.post("/bulk", authorize("staff", "hod"), async (req, res) => {
  try {
    const rows = Array.isArray(req.body.students) ? req.body.students : [];
    if (!rows.length) return res.status(400).json({ message: "No student rows were provided" });
    if (rows.length > MAX_BULK_ROWS) return res.status(400).json({ message: `Please upload at most ${MAX_BULK_ROWS} rows at a time` });

    const created = [];
    const updated = [];
    const skipped = [];
    const has = (v) => v !== undefined && v !== null && String(v).trim() !== "";
    const text = (v) => String(v ?? "").trim();
    const toDate = (v) => {
      if (!has(v)) return null;
      const d = new Date(v);
      return isNaN(d) ? null : d;
    };

    // One query for every register number in the sheet, instead of one per row.
    const wanted = [...new Set(rows.map((r) => text(r && r.registerNumber).toUpperCase()).filter(Boolean))];
    const byReg = await Students.getByRegisterNumbers(wanted);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {};
      const regNo = text(row.registerNumber).toUpperCase();
      const rowLabel = regNo ? `${regNo} (row ${i + 1})` : `row ${i + 1}`;

      try {
        const payload = {
          registerNumber: regNo,
          name: text(row.name),
          programme: text(row.programme),
          academicYear: text(row.academicYear) || academicYearFromSession(text(row.session)),
          batch: text(row.batch),
          year: text(row.year),
          section: text(row.section),
          createdBy: req.user._id,
          school: req.user.school,
          department: req.user.department,
        };

        if (!payload.registerNumber || !payload.name || !payload.programme || !payload.academicYear || !payload.year) {
          skipped.push({ row: rowLabel, reason: "Missing required field(s)" });
          continue;
        }
        const yearError = checkYearValidity(payload.programme, payload.year);
        if (yearError) {
          skipped.push({ row: rowLabel, reason: yearError });
          continue;
        }

        let record = null;
        if (has(row.courseName)) {
          const examDate = toDate(row.examDate);
          // ---- Enrolled / Exam Fees: explicit sheet value wins, otherwise automatic (see ExcelUploadModal) ----
          // 1) Enrollment Status cell blank  -> Enrolled, because the row exists only for a course the
          //    student enrolled in. Written as No/Not Enrolled -> Not Enrolled.
          // 2) Exam Fees Status cell written (Paid / Exam Fees Paid / Not Paid / Yes / No ...) -> that decides
          //    registration: Paid = Registered, Not Paid = Not Registered (still Enrolled).
          // 3) Exam Fees blank but "Exam Registration Status" written -> Registered/Yes = Paid, otherwise Not Paid.
          // 4) Both blank -> automatic from the exam date (the college sheet's existing behaviour):
          //    a Date of Examination is filled in => Exam Fees Paid / Registered; no exam date => Exam Fees Not Paid.
          // An unrecognised word in any of these cells skips the row with a reason -- never a silent guess.
          const enrollCell = parseFlagCell(row.enrollmentStatus);
          const feeCell = parseFlagCell(row.examFeeStatus);
          const regCell = parseFlagCell(row.examRegistrationStatus);
          if (enrollCell === undefined || feeCell === undefined || regCell === undefined) {
            skipped.push({ row: rowLabel, reason: "Enrollment Status / Exam Fees Status cell not understood -- use Enrolled or Not Enrolled, and Exam Fees Paid or Exam Fees Not Paid (or leave blank)" });
            continue;
          }
          const examFeeStatus = feeCell !== null ? (feeCell ? "Paid" : "Not Paid") : regCell !== null ? (regCell ? "Paid" : "Not Paid") : examDate ? "Paid" : "Not Paid";
          const examRegistered = examFeeStatus === "Paid";
          const enrolled = enrollCell !== null ? enrollCell : true;
          record = buildRecord(null, {
            courseName: text(row.courseName),
            courseId: text(row.courseId),
            courseDuration: normalizeDuration(text(row.courseDuration)),
            courseStartDate: toDate(row.courseStartDate),
            courseEndDate: toDate(row.courseEndDate),
            examDate,
            credit: has(row.credit) && !isNaN(Number(row.credit)) ? Number(row.credit) : null,
            session: text(row.session),
            onlinePlatform: text(row.onlinePlatform) || "SWAYAM-NPTEL",
            semester: text(row.semester),
            enrollmentStatus: enrolled || examRegistered,
            examRegistrationStatus: examRegistered,
            examFeeStatus,
            addedBy: req.user._id,
          });
        }

        const existing = byReg.get(regNo);
        if (existing) {
          if (!canAccessStudent(req.user, existing)) {
            skipped.push({ row: rowLabel, reason: "Register number belongs to another programme" });
            continue;
          }
          if (!sameName(existing.name, payload.name)) {
            skipped.push({ row: rowLabel, reason: `Register number already belongs to ${existing.name} (the name must match)` });
            continue;
          }
          if (!record) {
            skipped.push({ row: rowLabel, reason: "Student already exists and this row has no course" });
            continue;
          }
          if (findDuplicate(existing.nptelRecords, record)) {
            skipped.push({ row: rowLabel, reason: `Same course already recorded for this student in ${record.session || "this session"}` });
            continue;
          }
          byReg.set(regNo, await Students.addRecords(existing._id, [record]));
          updated.push(regNo);
        } else {
          byReg.set(regNo, await Students.create(payload, record ? [record] : [])); // a later row for the same person adds a course to it
          created.push(regNo);
        }
      } catch (err) {
        const reason = err instanceof HttpError ? err.message : "Could not save this row";
        if (!(err instanceof HttpError)) console.warn("[bulk upload] row failed:", err.message);
        skipped.push({ row: rowLabel, reason });
      }
    }

    audit(req, "student.bulk", `${req.user.department}`, `${created.length} created, ${updated.length} updated, ${skipped.length} skipped`);
    res.status(201).json({
      createdCount: created.length,
      updatedCount: updated.length,
      created,
      updated,
      skippedCount: skipped.length,
      skipped,
    });
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/students/:id  -- update a student's basic details, including register number.
// Staff and HOD are locked to their own department and can never move a student elsewhere.
router.put("/:id", authorize("staff", "hod"), async (req, res) => {
  try {
    const existing = await loadAccessible(req, res);
    if (!existing) return;

    const update = pick(req.body, STUDENT_FIELDS);
    if (update.registerNumber !== undefined) {
      update.registerNumber = String(update.registerNumber).trim().toUpperCase();
      const dup = await Students.getByRegisterNumber(update.registerNumber);
      if (dup && String(dup._id) !== String(existing._id)) return res.status(409).json({ message: "Another student already has this register number" });
    }

    // Validate against the *effective* programme/year so a partial update can't leave a student
    // on a year their (possibly new) programme doesn't have.
    const yearError = checkYearValidity(update.programme ?? existing.programme, update.year ?? existing.year);
    if (yearError) return res.status(400).json({ message: yearError });

    const student = await Students.updateStudent(existing._id, update);
    audit(req, "student.update", `${student.registerNumber} - ${student.name}`, Object.keys(update).join(", "));
    res.json(student);
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/students/:id  (Staff: own department only; Admin: any) -- e.g. to remove a duplicate entry.
router.delete("/:id", authorize("staff", "admin"), async (req, res) => {
  try {
    const existing = await loadAccessible(req, res);
    if (!existing) return;
    await Promise.all(existing.nptelRecords.map((r) => removeCertificateFile(r.certificateDocUrl)));
    await Certificates.removeByStudent(existing._id); // anything left over
    await Students.deleteStudent(existing._id); // the course records go with the student
    audit(req, "student.delete", `${existing.registerNumber} - ${existing.name}`, `${existing.nptelRecords.length} course(s) removed`);
    res.json({ message: "Student deleted" });
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/students/:id/records  -- add an NPTEL course record (Staff)
router.post("/:id/records", authorize("staff"), async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = buildRecord(null, { ...pick(req.body, RECORD_FIELDS), addedBy: req.user._id });
    // A student can hold many courses, and the same course again in a later session, but not the same course twice
    // in one session.
    if (findDuplicate(student.nptelRecords, record)) {
      return res.status(409).json({ message: duplicateMessage(record.courseName, record.session) });
    }
    const saved = await Students.addRecords(student._id, [record]);
    audit(req, "record.create", `${student.registerNumber} - ${student.name}`, String(req.body.courseName || "").slice(0, 100));
    res.status(201).json(saved);
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/students/:id/records/:recordId  -- update an NPTEL course record (Staff)
router.put("/:id/records/:recordId", authorize("staff"), async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = findRecord(student, req.params.recordId);
    if (!record) return res.status(404).json({ message: "NPTEL record not found" });
    const changed = pick(req.body, RECORD_FIELDS);
    let next = buildRecord(record, changed);
    if (findDuplicate(student.nptelRecords, next, record._id)) {
      return res.status(409).json({ message: duplicateMessage(next.courseName, next.session) });
    }

    // A certificate only belongs to a Qualified course. If the course is no longer Qualified, the file and its
    // verification are removed too, so nothing stays "verified" for a course that did not qualify.
    const staleFile = next.certificateStatus !== "Qualified" && next.certificateStatus !== "Received" ? next.certificateDocUrl : "";
    if (staleFile) {
      next = buildRecord(next, {
        certificateDocUrl: "", certificateFileName: "", certificateSource: "", certificateReceivedDate: null, verified: false, verifiedAt: null,
      });
    }
    await Students.updateRecord(student._id, record._id, next);
    if (staleFile) await removeCertificateFile(staleFile);
    audit(req, "record.update", `${student.registerNumber} - ${student.name}`, `${next.courseName}${staleFile ? " (certificate removed: no longer Qualified)" : ""}`);
    res.json(await Students.getById(student._id));
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/students/:id/records/:recordId  (Staff)
router.delete("/:id/records/:recordId", authorize("staff"), async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = findRecord(student, req.params.recordId);
    if (!record) return res.status(404).json({ message: "NPTEL record not found" });
    await removeCertificateFile(record.certificateDocUrl);
    await Students.deleteRecord(student._id, record._id);
    audit(req, "record.delete", `${student.registerNumber} - ${student.name}`, record.courseName);
    res.json(await Students.getById(student._id));
  } catch (err) {
    sendError(err, res);
  }
});

// GET /api/students/:id/records/:recordId/certificate[?download=1]
// The ONLY way to read a certificate file. The visitor must be signed in and allowed to see this
// student (Admin: any; Staff/HOD: their own department), so a copied link is useless to anyone else.
router.get("/:id/records/:recordId/certificate", async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = findRecord(student, req.params.recordId);
    if (!record || !record.certificateDocUrl) return res.status(404).json({ message: "No certificate uploaded for this course" });

    const cert = await readCertificate(record.certificateDocUrl);
    if (!cert) return res.status(404).json({ message: "The certificate file could not be found. Please upload it again." });

    const ext = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" }[cert.contentType] || "";
    const shownName = (record.certificateFileName || `certificate${ext}`).replace(/[\r\n"]/g, "");
    res.setHeader("Content-Type", cert.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Length", String(cert.buffer.length));
    res.setHeader("Content-Disposition", `${req.query.download === "1" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(shownName)}`);
    res.end(cert.buffer);
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/students/:id/records/:recordId/certificate
// Uploads (or replaces) the certificate file for one course. Staff (own department) only -- HOD
// and Admin view and verify but do not upload.
router.post("/:id/records/:recordId/certificate", authorize("staff"), (req, res) => {
  uploadCertificate.single("certificate")(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ message: `The certificate is too large. It must be between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.` });
      }
      return res.status(400).json({ message: `Upload failed. Use a PDF, JPG or PNG between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.` });
    }

    try {
      if (!req.file) return res.status(400).json({ message: "No file was uploaded" });

      if (req.file.size < MIN_FILE_SIZE) {
        return res.status(400).json({ message: `The certificate is too small (${Math.max(1, Math.round(req.file.size / 1024))} KB). It must be between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.` });
      }

      const contentType = detectContentType(req.file.buffer);
      if (!contentType) {
        return res.status(400).json({ message: "This file is not a genuine PDF, JPG or PNG." });
      }

      const student = await loadAccessible(req, res);
      if (!student) return;
      const record = findRecord(student, req.params.recordId);
      if (!record) {
        return res.status(404).json({ message: "NPTEL record not found" });
      }

      // The certificate upload is locked until the course is marked Qualified.
      if (record.certificateStatus !== "Qualified" && record.certificateStatus !== "Received") {
        return res.status(400).json({ message: "Certificate upload is locked. Set the Certificate Status to Qualified first." });
      }

      // Save the new file first, then remove the old one, so a failed upload never leaves the record without a certificate.
      const oldRef = record.certificateDocUrl;
      const newRef = await storeCertificate(req.file, student._id, contentType);
      try {
        // A newly uploaded certificate goes back to unverified -- the reviewer must look at the new file.
        const next = buildRecord(record, {
          certificateDocUrl: newRef,
          certificateFileName: path.basename(req.file.originalname).slice(0, 150),
          certificateReceivedDate: new Date(),
          certificateSource: "staff",
          verified: false,
          verifiedAt: null,
        });
        await Students.updateRecord(student._id, record._id, next);
      } catch (err) {
        await removeCertificateFile(newRef); // never leave an orphan file behind
        throw err;
      }
      await removeCertificateFile(oldRef);
      audit(req, "certificate.upload", `${student.registerNumber} - ${student.name}`, record.courseName);
      res.json(await Students.getById(student._id));
    } catch (err) {
      sendError(err, res);
    }
  });
});

// PUT /api/students/:id/records/:recordId/verify
// Marks (or un-marks) a certificate as verified. Only HOD (own department) and Admin can verify.
router.put("/:id/records/:recordId/verify", authorize("hod", "admin"), async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = findRecord(student, req.params.recordId);
    if (!record) return res.status(404).json({ message: "NPTEL record not found" });

    const verified = req.body.verified === true || req.body.verified === "true";
    if (verified && !record.certificateDocUrl) {
      return res.status(400).json({ message: "Upload the certificate file before verifying it" });
    }
    const next = buildRecord(record, { verified, verifiedAt: verified ? new Date() : null });
    await Students.updateRecord(student._id, record._id, next);
    audit(req, verified ? "certificate.verify" : "certificate.unverify", `${student.registerNumber} - ${student.name}`, record.courseName);
    res.json(await Students.getById(student._id));
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
