const mongoose = require("mongoose");
const { normalizeRecord, CERTIFICATE_STATUSES, MIN_PASS_SCORE } = require("../utils/academic");
const { normalizeDuration } = require("../utils/duration");
const { findDuplicate, duplicateMessage } = require("../utils/recordKeys");

// One NPTEL course entry for a student. A student can have multiple NPTEL courses.
const nptelRecordSchema = new mongoose.Schema(
  {
    courseName: { type: String, required: true },
    courseId: { type: String, default: "" },
    courseDuration: { type: String, default: "", set: normalizeDuration }, // always "<n> Weeks", e.g. "8 Weeks", "12 Weeks"
    // Fields that come from the college's NPTEL Excel sheet
    session: { type: String, default: "" }, // e.g. "2026-27 July-December"
    onlinePlatform: { type: String, default: "SWAYAM-NPTEL" },
    semester: { type: String, default: "" }, // e.g. "V"
    examDate: { type: Date, default: null },
    credit: { type: Number, default: null },
    courseStartDate: { type: Date, default: null },
    courseEndDate: { type: Date, default: null },
    instructorInstitute: { type: String, default: "" },

    // Progress & Status
    enrollmentStatus: { type: Boolean, default: false },
    assignmentStatus: {
      type: String,
      enum: ["Not Started", "In Progress", "Completed"],
      default: "Not Started",
    },
    examRegistrationStatus: { type: Boolean, default: false },
    // "" means the exam result has not been recorded yet.
    examStatus: {
      type: String,
      enum: ["", "Attended", "Absent"],
      default: "",
    },

    // Result & Certificate
    certificateStatus: {
      type: String,
      enum: CERTIFICATE_STATUSES,
      default: "Not Qualified",
    },
    score: { type: Number, default: null, min: [0, "Score cannot be below 0"], max: [100, "Score cannot be above 100"] },
    grade: { type: String, default: "", trim: true, maxlength: 40 }, // worked out from the score (see gradeFromScore); never typed in
    certificateDocUrl: { type: String, default: "" }, // servable path to the uploaded certificate file
    certificateFileName: { type: String, default: "" }, // original filename, shown in the UI
    certificateReceivedDate: { type: Date, default: null },
    // Verification is a separate review step from certificateStatus: a certificate can
    // be "Qualified" (uploaded) but not yet reviewed/confirmed by staff, HOD or admin.
    verified: { type: Boolean, default: false },
    verifiedAt: { type: Date, default: null },
    // Who put the certificate file on the record: "staff" (signed in) or "student" (public student portal).
    // Set by the server only; a student upload always starts unverified and needs a reviewer.
    certificateSource: { type: String, enum: ["", "staff", "student"], default: "" },
    topPerformer: { type: Boolean, default: false }, // ticked by staff for an outstanding Qualified course
    remarks: { type: String, default: "" },

    // Overall status flow (Step 1-6 from the PDF)
    status: {
      type: String,
      enum: [
        "Not Enrolled",
        "Enrolled",
        "Course Completed",
        "Exam Registered",
        "Exam Attended",
        "Qualified",
      ],
      default: "Not Enrolled",
    },

    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

// Runs before every save/validation of a course record, so bad combinations (a score
// without a certificate, "Verified" without an uploaded file, a stale overall status...)
// can never be stored.
nptelRecordSchema.pre("validate", function (next) {
  normalizeRecord(this);
  if (this.certificateStatus === "Qualified" && this.score !== null && this.score !== undefined && this.score < MIN_PASS_SCORE) {
    this.invalidate("score", `A Qualified course needs a score of ${MIN_PASS_SCORE} or more. Choose another certificate status for a lower score.`);
  }
  if (this.certificateStatus === "Qualified" && !this.certificateReceivedDate) {
    this.certificateReceivedDate = new Date();
  }
  next();
});

const studentSchema = new mongoose.Schema(
  {
    // One person = one student entry; extra courses (and later sessions) are added to nptelRecords.
    // The unique index is created in utils/migrate.js (autoIndex is off) so that old data containing
    // duplicates cannot stop the server from starting.
    registerNumber: { type: String, required: true, trim: true, uppercase: true, unique: true },
    name: { type: String, required: true, trim: true },
    school: { type: String, required: true },
    department: { type: String, required: true },
    programme: { type: String, default: "" },
    academicYear: { type: String, required: true }, // e.g. "2026-2027"
    batch: { type: String, default: "" }, // joining year from the sheet, e.g. "2024"
    year: { type: String, required: true }, // e.g. "I", "II", "III"
    section: { type: String, default: "" },

    nptelRecords: [nptelRecordSchema],

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, autoIndex: false }
);

studentSchema.index({ school: 1, department: 1, programme: 1, academicYear: 1, year: 1 });

// Safety net for every code path (form, Excel upload, edit): one student cannot hold the same course twice in the same
// session. Only new or changed records are checked, so old data that already contains a repeat can still be edited.
studentSchema.pre("validate", function (next) {
  const records = this.nptelRecords || [];
  for (const r of records) {
    if (!this.isNew && !r.isNew && !r.isModified("courseName") && !r.isModified("session")) continue;
    if (findDuplicate(records, r, r._id)) {
      this.invalidate("nptelRecords", duplicateMessage(r.courseName, r.session));
      break;
    }
  }
  next();
});

module.exports = mongoose.model("Student", studentSchema);
