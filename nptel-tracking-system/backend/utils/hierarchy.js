const { HIERARCHY } = require("../data/hierarchy");
const Programme = require("../models/Programme");

// The full School -> Programme -> Degrees tree = the built-in list + whatever the admin added.
// Cached for a few seconds so validation does not hit the database on every request; the cache is
// cleared whenever the admin adds, edits or removes a programme.
let cache = null;
let cachedAt = 0;
const TTL_MS = 15 * 1000;

const clearHierarchyCache = () => { cache = null; };

const loadHierarchy = async () => {
  if (cache && Date.now() - cachedAt < TTL_MS) return cache;
  const custom = await Programme.find().sort({ department: 1 }).lean();
  const tree = HIERARCHY.map((h) => ({
    school: h.school,
    departments: h.departments.map((d) => ({ department: d.department, programmes: [...d.programmes], custom: false })),
  }));
  for (const c of custom) {
    const school = tree.find((t) => t.school === c.school);
    if (school) school.departments.push({ id: String(c._id), department: c.department, programmes: c.programmes || [], custom: true });
  }
  cache = tree;
  cachedAt = Date.now();
  return tree;
};

const isValidOrg = async (school, department) => {
  const tree = await loadHierarchy();
  const s = tree.find((h) => h.school === school);
  return !!s && s.departments.some((d) => d.department === department);
};

module.exports = { loadHierarchy, isValidOrg, clearHierarchyCache };
