const mongoose = require("mongoose");

// A course in the catalogue: the admin uploads these School -> Programme wise, and they appear as a drop-down
// where staff and HODs add a course to a student. A student's record keeps the course NAME as plain text, so
// renaming or deleting a catalogue entry never changes records that already exist.
const courseSchema = new mongoose.Schema(
  {
    school: { type: String, required: true, trim: true },
    department: { type: String, required: true, trim: true }, // stored as "Department of ..." (shown as "Programme of ...")
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nameKey: { type: String, required: true }, // lower-case, single-spaced copy of the name: used to block duplicates
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
courseSchema.index({ school: 1, department: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.model("Course", courseSchema);
