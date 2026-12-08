const express = require("express");
const path = require("path");
const Student = require("../models/Student");
const { protect, authorize } = require("../middleware/authMiddleware");
const { validYearsFor, academicYearFromSession } = require("../utils/academic");
const { sendError } = require("../utils/errors");
const { buildScopedFilter, recordPredicate } = require("../utils/scopedFilter");
const { audit } = require("../utils/audit");
const { str, escapeRegex } = require("../utils/query");
const { uploadCertificate, MIN_FILE_SIZE, MAX_FILE_SIZE, detectContentType, storeCertificate, removeCertificateFile, readCertificate } = require("../middleware/upload");
const CertificateFile = require("../models/CertificateFile");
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
  "examRegistrationStatus", "examStatus", "certificateStatus", "score", "grade", "topPerformer", "remarks",
];
const pick = (source, keys) => {
  const out = {};
  keys.forEach((k) => { if (source && source[k] !== undefined) out[k] = source[k]; });
  return out;
};

// Excel cells rarely come through as real booleans -- "Yes", "TRUE", "1", "Y" etc. all count as true.
const parseBoolLike = (v) => ["true", "yes", "y", "1"].includes(String(v ?? "").trim().toLowerCase());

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

// Loads a student and checks the visitor may touch it. Sends the error response itself and
// returns null when the request must stop.
const loadAccessible = async (req, res) => {
  const student = await Student.findById(req.params.id);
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
    const filter = buildScopedFilter(req);
    const search = str(req.query.search, 60);
    if (search) {
      const rx = { $regex: escapeRegex(search), $options: "i" };
      filter.$or = [{ name: rx }, { registerNumber: rx }];
    }
    const students = await Student.find(filter).sort({ createdAt: -1 }).lean();
    // With a Session / Status / Course filter, each student shows only the courses that match it, so the table
    // lists exactly the courses the dashboard numbers count.
    const keep = recordPredicate(req.query);
    res.json(keep ? students.map((s) => ({ ...s, nptelRecords: (s.nptelRecords || []).filter(keep) })) : students);
  } catch (err) {
    sendError(err, res);
  }
});

// GET /api/students/:id
// GET /api/students/lookup?registerNumber=...&name=...
// Used by the Add student form to say, as soon as a register number is typed, whether the student is already in
// the system (and in which sessions), so the person knows the course typed next will be added to that student.
router.get("/lookup", authorize("staff", "hod"), async (req, res) => {
  try {
    const regNo = String(req.query.registerNumber || "").trim().toUpperCase();
    if (!regNo || regNo.length < 4 || regNo.length > 40) return res.json({ exists: false });
    const student = await Student.findOne({ registerNumber: regNo }).select("registerNumber name school department nptelRecords.courseName nptelRecords.session");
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
    if (!payload.academicYear && req.body.session) payload.academicYear = academicYearFromSession(String(req.body.session));

    const yearError = checkYearValidity(payload.programme, payload.year);
    if (yearError) return res.status(400).json({ message: yearError });

    // One person = one student entry. The same register number with the same name is the same person: the
    // course(s) typed in the form are added to that student (the same course in a different session is fine; the
    // same course twice in one session is refused). A different name for a known register number is refused.
    const records = Array.isArray(req.body.records)
      ? req.body.records
          .slice(0, 20)
          .filter((r) => r && String(r.courseName || "").trim())
          .map((r) => ({ ...pick(r, RECORD_FIELDS), addedBy: req.user._id }))
      : [];
    // The same course twice in one session, inside this one form.
    for (let i = 0; i < records.length; i++) {
      if (findDuplicate(records.slice(0, i), records[i])) {
        return res.status(409).json({ message: duplicateMessage(records[i].courseName, records[i].session) });
      }
    }

    if (payload.registerNumber) {
      const regNo = String(payload.registerNumber).trim().toUpperCase();
      const existing = await Student.findOne({ registerNumber: regNo });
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
        existing.nptelRecords.push(...records);
        await existing.save();
        audit(req, "record.create", `${existing.registerNumber} - ${existing.name}`, `${records.length} course(s) added from the add-student form`);
        return res.status(200).json({ ...existing.toJSON(), merged: true, addedCourses: records.length });
      }
    }

    if (records.length) payload.nptelRecords = records;

    const student = await Student.create(payload);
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
    const byReg = new Map((await Student.find({ registerNumber: { $in: wanted } })).map((s) => [s.registerNumber, s]));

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
          const examRegistered = has(row.examRegistrationStatus) ? parseBoolLike(row.examRegistrationStatus) : !!examDate;
          record = {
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
            enrollmentStatus: has(row.enrollmentStatus) ? parseBoolLike(row.enrollmentStatus) : true,
            examRegistrationStatus: examRegistered,
            addedBy: req.user._id,
          };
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
          existing.nptelRecords.push(record);
          await existing.save();
          updated.push(regNo);
        } else {
          if (record) payload.nptelRecords = [record];
          byReg.set(regNo, await Student.create(payload)); // a later row for the same person adds a course to it
          created.push(regNo);
        }
      } catch (err) {
        const reason = err.name === "ValidationError" ? Object.values(err.errors)[0]?.message || "Invalid data" : "Could not save this row";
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
      const dup = await Student.findOne({ registerNumber: update.registerNumber, _id: { $ne: existing._id } }).select("_id");
      if (dup) return res.status(409).json({ message: "Another student already has this register number" });
    }

    // Validate against the *effective* programme/year so a partial update can't leave a student
    // on a year their (possibly new) programme doesn't have.
    const yearError = checkYearValidity(update.programme ?? existing.programme, update.year ?? existing.year);
    if (yearError) return res.status(400).json({ message: yearError });

    const student = await Student.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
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
    await CertificateFile.deleteMany({ student: existing._id }); // anything left over
    await existing.deleteOne();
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
    // A student can hold many courses, and the same course again in a later session, but not the same course twice
    // in one session.
    if (findDuplicate(student.nptelRecords, req.body)) {
      return res.status(409).json({ message: duplicateMessage(req.body.courseName, req.body.session) });
    }
    student.nptelRecords.push({ ...pick(req.body, RECORD_FIELDS), addedBy: req.user._id });
    await student.save();
    audit(req, "record.create", `${student.registerNumber} - ${student.name}`, String(req.body.courseName || "").slice(0, 100));
    res.status(201).json(student);
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/students/:id/records/:recordId  -- update an NPTEL course record (Staff)
router.put("/:id/records/:recordId", authorize("staff"), async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = student.nptelRecords.id(req.params.recordId);
    if (!record) return res.status(404).json({ message: "NPTEL record not found" });
    const changed = pick(req.body, RECORD_FIELDS);
    const wanted = { courseName: changed.courseName ?? record.courseName, session: changed.session ?? record.session };
    if (findDuplicate(student.nptelRecords, wanted, record._id)) {
      return res.status(409).json({ message: duplicateMessage(wanted.courseName, wanted.session) });
    }
    Object.assign(record, changed);

    // A certificate only belongs to a Qualified course. If the course is no longer Qualified, the file and its
    // verification are removed too, so nothing stays "verified" for a course that did not qualify.
    const staleFile = record.certificateStatus !== "Qualified" && record.certificateStatus !== "Received" ? record.certificateDocUrl : "";
    if (staleFile) {
      record.certificateDocUrl = "";
      record.certificateFileName = "";
      record.certificateSource = "";
      record.certificateReceivedDate = null;
      record.verified = false;
      record.verifiedAt = null;
    }
    await student.save();
    if (staleFile) await removeCertificateFile(staleFile);
    audit(req, "record.update", `${student.registerNumber} - ${student.name}`, `${record.courseName}${staleFile ? " (certificate removed: no longer Qualified)" : ""}`);
    res.json(student);
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/students/:id/records/:recordId  (Staff)
router.delete("/:id/records/:recordId", authorize("staff"), async (req, res) => {
  try {
    const student = await loadAccessible(req, res);
    if (!student) return;
    const record = student.nptelRecords.id(req.params.recordId);
    if (!record) return res.status(404).json({ message: "NPTEL record not found" });
    await removeCertificateFile(record.certificateDocUrl);
    const courseName = record.courseName;
    record.deleteOne();
    await student.save();
    audit(req, "record.delete", `${student.registerNumber} - ${student.name}`, courseName);
    res.json(student);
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
    const record = student.nptelRecords.id(req.params.recordId);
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
      const record = student.nptelRecords.id(req.params.recordId);
      if (!record) {
        return res.status(404).json({ message: "NPTEL record not found" });
      }

      // The certificate upload is locked until the course is marked Qualified.
      if (record.certificateStatus !== "Qualified" && record.certificateStatus !== "Received") {
        return res.status(400).json({ message: "Certificate upload is locked. Set the Certificate Status to Qualified first." });
      }

      // Save the new file first, then remove the old one, so a failed upload never leaves the record without a certificate.
      const oldRef = record.certificateDocUrl;
      record.certificateDocUrl = await storeCertificate(req.file, student._id, contentType);
      record.certificateFileName = path.basename(req.file.originalname).slice(0, 150);
      record.certificateReceivedDate = new Date();
      record.certificateSource = "staff";
      // A newly uploaded certificate goes back to unverified -- the reviewer must look at the new file.
      record.verified = false;
      record.verifiedAt = null;

      await student.save();
      await removeCertificateFile(oldRef);
      audit(req, "certificate.upload", `${student.registerNumber} - ${student.name}`, record.courseName);
      res.json(student);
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
    const record = student.nptelRecords.id(req.params.recordId);
    if (!record) return res.status(404).json({ message: "NPTEL record not found" });

    const verified = req.body.verified === true || req.body.verified === "true";
    if (verified && !record.certificateDocUrl) {
      return res.status(400).json({ message: "Upload the certificate file before verifying it" });
    }
    record.verified = verified;
    record.verifiedAt = verified ? new Date() : null;

    await student.save();
    audit(req, verified ? "certificate.verify" : "certificate.unverify", `${student.registerNumber} - ${student.name}`, record.courseName);
    res.json(student);
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
