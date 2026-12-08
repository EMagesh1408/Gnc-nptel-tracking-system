const mongoose = require("mongoose");

// A permanent trail of who changed what. Written by utils/audit.js; read by the admin only (GET /api/audit).
// Entries are deleted automatically after 1 year.
const auditLogSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now, index: { expireAfterSeconds: 365 * 24 * 60 * 60 } },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    actorName: { type: String, default: "" },
    role: { type: String, default: "" },
    action: { type: String, required: true }, // e.g. "student.delete"
    target: { type: String, default: "" }, // human-readable, e.g. "21CS001 - Ravi"
    detail: { type: String, default: "" },
    ip: { type: String, default: "" },
  },
  { versionKey: false }
);

module.exports = mongoose.model("AuditLog", auditLogSchema);
