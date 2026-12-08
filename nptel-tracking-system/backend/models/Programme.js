const mongoose = require("mongoose");

// A programme (what the college used to call a "department") that the admin added on top of the built-in
// list in data/hierarchy.js, together with the degrees it offers (for example "B.Sc. Cyber Security").
// The built-in programmes are never stored here, so they can never be edited or deleted by mistake.
const programmeSchema = new mongoose.Schema(
  {
    school: { type: String, required: true, trim: true },
    // Stored like the built-in ones ("Department of ...") so every existing screen keeps working;
    // programmeLabel() shows it to people as "Programme of ...".
    department: { type: String, required: true, trim: true, maxlength: 90 },
    programmes: { type: [String], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
programmeSchema.index({ school: 1, department: 1 }, { unique: true });

module.exports = mongoose.model("Programme", programmeSchema);
