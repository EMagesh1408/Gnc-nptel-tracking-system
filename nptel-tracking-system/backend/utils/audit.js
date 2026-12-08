const AuditLog = require("../models/AuditLog");

// Records an action in the audit trail. Never throws and never slows the request: a failure to log must not
// stop a real change from succeeding.
const audit = (req, action, target = "", detail = "") => {
  AuditLog.create({
    actor: req.user?._id,
    actorName: req.user?.fullName || req.user?.name || "",
    role: req.user?.role || "",
    action,
    target: String(target).slice(0, 200),
    detail: String(detail).slice(0, 500),
    ip: req.ip || "",
  }).catch((err) => console.warn("Audit log write failed:", err.message));
};

module.exports = { audit };
