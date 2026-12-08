const express = require("express");
const AuditLog = require("../models/AuditLog");
const { protect, authorize } = require("../middleware/authMiddleware");
const { sendError } = require("../utils/errors");
const { str, escapeRegex } = require("../utils/query");

const router = express.Router();
router.use(protect, authorize("admin"));

// GET /api/audit?action=&search=&page=1   (admin) -- newest first, 50 per page
router.get("/", async (req, res) => {
  try {
    const filter = {};
    const action = str(req.query.action, 40);
    const search = str(req.query.search, 60);
    if (action) filter.action = { $regex: `^${escapeRegex(action)}` };
    if (search) {
      const rx = { $regex: escapeRegex(search), $options: "i" };
      filter.$or = [{ actorName: rx }, { target: rx }, { detail: rx }];
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 50;
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(filter),
    ]);
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
