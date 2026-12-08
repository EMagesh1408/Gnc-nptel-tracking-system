const express = require("express");
const Programme = require("../models/Programme");
const User = require("../models/User");
const Student = require("../models/Student");
const { HIERARCHY } = require("../data/hierarchy");
const { protect, authorize } = require("../middleware/authMiddleware");
const { sendError } = require("../utils/errors");
const { str } = require("../utils/query");
const { loadHierarchy, clearHierarchyCache } = require("../utils/hierarchy");

const router = express.Router();
router.use(protect);

// Degrees are optional: they only describe what the programme offers (for example B.Sc. Cyber Security).
// Programme names: letters, numbers, spaces and a few separators. Nothing that could be markup.
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 &.,'()/\u2013-]{1,59}$/;
const DEGREE_RE = /^[A-Za-z0-9][A-Za-z0-9 &.,'()/\u2013-]{1,79}$/;
const MAX_DEGREES = 12;

const cleanDegrees = (raw) => {
  if (raw === undefined || raw === null) return { list: [] };
  if (!Array.isArray(raw)) return { error: "Degrees must be a list" };
  const seen = new Set();
  const list = [];
  for (const item of raw) {
    const d = str(item, 80).replace(/\s+/g, " ");
    if (!d) continue;
    if (!DEGREE_RE.test(d)) return { error: `"${d}" has characters that are not allowed in a degree name` };
    if (seen.has(d.toLowerCase())) continue;
    seen.add(d.toLowerCase());
    list.push(d);
  }
  if (list.length > MAX_DEGREES) return { error: `A programme can have at most ${MAX_DEGREES} degrees` };
  return { list };
};

// GET /api/hierarchy   (everyone signed in) -- the merged tree used by every school / programme dropdown
router.get("/", async (req, res) => {
  try {
    res.json(await loadHierarchy());
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/hierarchy/programmes   (admin)   body: { school, name: "Cyber Security", degrees: ["B.Sc. Cyber Security"] }
router.post("/programmes", authorize("admin"), async (req, res) => {
  try {
    const school = str(req.body.school, 80);
    const name = str(req.body.name, 60).replace(/\s+/g, " ").replace(/^(department|programme) of\s+/i, "");
    if (!HIERARCHY.some((h) => h.school === school)) return res.status(400).json({ message: "Choose a school" });
    if (!NAME_RE.test(name)) return res.status(400).json({ message: "Enter the programme name (2-60 letters or numbers), for example Cyber Security" });
    const degrees = cleanDegrees(req.body.degrees);
    if (degrees.error) return res.status(400).json({ message: degrees.error });

    const department = `Department of ${name}`;
    const tree = await loadHierarchy();
    const clash = tree.some((t) => t.departments.some((d) => d.department.toLowerCase() === department.toLowerCase()));
    if (clash) return res.status(409).json({ message: `"Programme of ${name}" already exists` });

    const created = await Programme.create({ school, department, programmes: degrees.list, createdBy: req.user._id });
    clearHierarchyCache();
    res.status(201).json({ id: created._id, school, department, programmes: created.programmes, custom: true });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ message: "That programme already exists" });
    sendError(err, res);
  }
});

// PUT /api/hierarchy/programmes/:id   (admin) -- change the degrees an added programme offers
router.put("/programmes/:id", authorize("admin"), async (req, res) => {
  try {
    const doc = await Programme.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Programme not found" });
    const degrees = cleanDegrees(req.body.degrees);
    if (degrees.error) return res.status(400).json({ message: degrees.error });
    // A degree that students already use cannot be removed from the list.
    const removed = doc.programmes.filter((d) => !degrees.list.some((n) => n.toLowerCase() === d.toLowerCase()));
    for (const d of removed) {
      const inUse = await Student.countDocuments({ school: doc.school, department: doc.department, programme: d });
      if (inUse) return res.status(409).json({ message: `Cannot remove "${d}": ${inUse} student${inUse !== 1 ? "s use" : " uses"} it` });
    }
    doc.programmes = degrees.list;
    await doc.save();
    clearHierarchyCache();
    res.json({ id: doc._id, school: doc.school, department: doc.department, programmes: doc.programmes, custom: true });
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/hierarchy/programmes/:id   (admin) -- only when no account and no student belongs to it
router.delete("/programmes/:id", authorize("admin"), async (req, res) => {
  try {
    const doc = await Programme.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Programme not found" });
    const [accounts, students] = await Promise.all([
      User.countDocuments({ school: doc.school, department: doc.department }),
      Student.countDocuments({ school: doc.school, department: doc.department }),
    ]);
    if (accounts || students) {
      return res.status(409).json({
        message: `Cannot delete: ${accounts} account${accounts !== 1 ? "s" : ""} and ${students} student${students !== 1 ? "s" : ""} belong to this programme`,
      });
    }
    await doc.deleteOne();
    clearHierarchyCache();
    res.json({ message: "Programme deleted" });
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
