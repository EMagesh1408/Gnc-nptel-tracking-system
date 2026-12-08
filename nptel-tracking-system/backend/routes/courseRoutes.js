const express = require("express");
const Course = require("../models/Course");
const { protect, authorize } = require("../middleware/authMiddleware");
const { sendError } = require("../utils/errors");
const { str } = require("../utils/query");
const { isValidOrg } = require("../utils/hierarchy");
const { tidy, courseKey } = require("../utils/names");
const { audit } = require("../utils/audit");

const router = express.Router();
router.use(protect);

// Letters, numbers, spaces and a few separators; nothing that could be markup.
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} &.,:+'()/–—-]{2,119}$/u;
const MAX_PER_REQUEST = 500;

const shape = (c) => ({ _id: c._id, school: c.school, department: c.department, name: c.name });

// GET /api/courses?school=&department=
// Staff and HOD always get the list for their own programme (the query is ignored). Admin may filter, or leave
// both empty to see everything. Used by the course drop-downs and by the admin Courses tab.
router.get("/", async (req, res) => {
  try {
    const filter = {};
    if (req.user.role === "admin") {
      if (str(req.query.school)) filter.school = str(req.query.school);
      if (str(req.query.department)) filter.department = str(req.query.department);
    } else {
      if (!req.user.school || !req.user.department) return res.json([]);
      filter.school = req.user.school;
      filter.department = req.user.department;
    }
    const courses = await Course.find(filter).sort({ school: 1, department: 1, name: 1 }).lean();
    res.json(courses.map(shape));
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/courses   (admin)
// body: { school, departments: ["Department of X", ...] (or department: "..."), names: ["Course 1", ...] (or name) }
// Adds every course to every chosen programme; courses that already exist there are skipped.
router.post("/", authorize("admin"), async (req, res) => {
  try {
    const school = str(req.body.school, 80);
    const rawDepts = Array.isArray(req.body.departments) ? req.body.departments : [req.body.department];
    const departments = [...new Set(rawDepts.map((d) => str(d, 100)).filter(Boolean))];
    const rawNames = Array.isArray(req.body.names) ? req.body.names : [req.body.name];

    if (!school || !departments.length) return res.status(400).json({ message: "Choose a school and at least one programme" });
    for (const d of departments) {
      if (!(await isValidOrg(school, d))) return res.status(400).json({ message: "That school / programme does not exist" });
    }

    const seen = new Set();
    const names = [];
    const invalid = [];
    for (const raw of rawNames) {
      const name = tidy(raw);
      if (!name) continue;
      if (!NAME_RE.test(name)) { invalid.push(name.slice(0, 40)); continue; }
      if (seen.has(courseKey(name))) continue;
      seen.add(courseKey(name));
      names.push(name);
    }
    if (invalid.length) return res.status(400).json({ message: `These course names are not valid (3-120 letters or numbers): ${invalid.slice(0, 3).join(", ")}${invalid.length > 3 ? "..." : ""}` });
    if (!names.length) return res.status(400).json({ message: "Enter at least one course name" });
    if (names.length * departments.length > MAX_PER_REQUEST) return res.status(400).json({ message: `Add at most ${MAX_PER_REQUEST} entries at a time` });

    let added = 0;
    for (const department of departments) {
      const existing = new Set((await Course.find({ school, department }).select("nameKey").lean()).map((c) => c.nameKey));
      const fresh = names.filter((n) => !existing.has(courseKey(n)));
      if (!fresh.length) continue;
      try {
        const docs = await Course.insertMany(
          fresh.map((name) => ({ school, department, name, nameKey: courseKey(name), createdBy: req.user._id })),
          { ordered: false }
        );
        added += docs.length;
      } catch (err) {
        if (err.code !== 11000 && !err.writeErrors) throw err; // duplicates from a parallel request are fine
        added += err.insertedDocs?.length || 0;
      }
    }
    const total = names.length * departments.length;
    audit(req, "course.add", `${school} / ${departments.length} programme(s)`, `${added} added, ${total - added} already there`);
    res.status(201).json({ added, skipped: total - added });
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/courses/:id   (admin) -- rename a catalogue entry (existing student records keep their own text)
router.put("/:id", authorize("admin"), async (req, res) => {
  try {
    const name = tidy(req.body.name);
    if (!NAME_RE.test(name)) return res.status(400).json({ message: "Enter a valid course name (3-120 letters or numbers)" });
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found" });
    const key = courseKey(name);
    if (key !== course.nameKey && (await Course.exists({ school: course.school, department: course.department, nameKey: key }))) {
      return res.status(409).json({ message: "That course already exists in this programme" });
    }
    const before = course.name;
    course.name = name;
    course.nameKey = key;
    await course.save();
    audit(req, "course.update", `${course.department}`, `${before} -> ${name}`);
    res.json(shape(course));
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/courses/:id   (admin)
router.delete("/:id", authorize("admin"), async (req, res) => {
  try {
    const course = await Course.findByIdAndDelete(req.params.id);
    if (!course) return res.status(404).json({ message: "Course not found" });
    audit(req, "course.delete", `${course.department}`, course.name);
    res.json({ message: "Course removed from the list" });
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/courses?school=&department=   (admin) -- clear a whole programme's list
router.delete("/", authorize("admin"), async (req, res) => {
  try {
    const school = str(req.query.school, 80);
    const department = str(req.query.department, 100);
    if (!school || !department) return res.status(400).json({ message: "Choose a school and a programme" });
    const { deletedCount } = await Course.deleteMany({ school, department });
    audit(req, "course.clear", department, `${deletedCount} removed`);
    res.json({ message: `${deletedCount} course(s) removed`, deletedCount });
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
