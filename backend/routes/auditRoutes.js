const express = require("express");
const Audit = require("../db/audit");
const { protect, authorize } = require("../middleware/authMiddleware");
const { sendError } = require("../utils/errors");
const { str } = require("../utils/query");

const router = express.Router();
router.use(protect, authorize("admin"));

// GET /api/audit?action=&search=&page=1   (admin) -- newest first, 50 per page
router.get("/", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 50;
    const { items, total } = await Audit.list({ action: str(req.query.action, 40), search: str(req.query.search, 60), page, limit });
    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
