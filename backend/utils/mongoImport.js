// Moves the data of the OLD MongoDB database into the new Supabase (PostgreSQL) database.
//
// Safe to run more than once: every row gets an id worked out from its old MongoDB id, and rows that are already
// there are skipped. Nothing is ever changed or deleted in MongoDB. Passwords are copied as the same bcrypt hashes,
// so every account keeps its password. Certificate files are copied byte for byte.
//
// This file has no MongoDB code in it: it receives plain documents (see seed/importFromMongo.js, which reads them).
const crypto = require("crypto");
const { FIELDS, buildRecord } = require("../db/records");
const { normalizeRecord } = require("./academic");
const { normalizeDuration } = require("./duration");

// A stable UUID for an old MongoDB ObjectId (the same input always gives the same UUID).
const uuidFor = (oid) => {
  if (oid === null || oid === undefined || oid === "") return null;
  const h = crypto.createHash("md5").update(`nptel-import:${String(oid)}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${"89ab"[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const renameSession = (s) => String(s || "").replace(/Jan-April/g, "Jan-June");
const toDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
const text = (v, max = 500) => (v === null || v === undefined ? "" : String(v).slice(0, max));
const bytesOf = (b) => (!b ? Buffer.alloc(0) : Buffer.isBuffer(b) ? b : b.buffer ? Buffer.from(b.buffer) : Buffer.from(b));

// An old record -> a record that satisfies today's rules. Never throws: a record that cannot be repaired is reported.
const cleanRecord = (raw, studentDoc, warnings) => {
  const base = {};
  for (const [camel] of FIELDS) if (raw[camel] !== undefined) base[camel] = raw[camel];
  base.courseDuration = normalizeDuration(base.courseDuration);
  base.session = renameSession(base.session);
  base.certificateDocUrl = /^db:/.test(base.certificateDocUrl || "") ? `db:${uuidFor(String(base.certificateDocUrl).slice(3))}` : base.certificateDocUrl || "";
  base.addedBy = uuidFor(raw.addedBy);
  if (base.certificateStatus === "Received") base.certificateStatus = "Qualified";
  base.examStatus = base.examStatus === "Not Attended" ? "" : base.examStatus;
  const attempts = [base, { ...base, score: null, grade: "", certificateStatus: "Not Qualified" }];
  for (const attempt of attempts) {
    try {
      return buildRecord(null, attempt);
    } catch {
      /* try the cautious version below */
    }
  }
  try {
    const r = { ...attempts[1], courseName: text(base.courseName).trim() || "(no name)" };
    return normalizeRecord({ ...r });
  } catch (err) {
    warnings.push(`${studentDoc.registerNumber}: a course record could not be copied (${err.message})`);
    return null;
  }
};

const insertIgnore = async (db, sql, params) => (await db.query(`${sql} on conflict do nothing`, params)).rowCount;

// docs: { users, sessions, programmes, courses, students, certificatefiles, auditlogs }  (arrays of plain documents)
// db:   anything with query(text, params), usually a pg client inside a transaction.
const importData = async (docs, db, log = () => {}) => {
  const report = {};
  const bump = (k, added, total) => (report[k] = { copied: added, alreadyThere: total - added });
  const warnings = [];
  const userIds = new Set();

  // ---- accounts
  let n = 0;
  for (const u of docs.users || []) {
    const id = uuidFor(u._id);
    const role = ["staff", "hod", "admin"].includes(u.role) ? u.role : "staff";
    const name = text(u.name, 80).trim() || text(u.username, 80) || "User";
    const username = u.username ? String(u.username).toLowerCase().slice(0, 40) : null;
    n += await insertIgnore(
      db,
      `insert into users (id, name, full_name, username, username_display, avatar, email, password, role, school, department, programme, active, password_changed_at, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,coalesce($15, now()),coalesce($16, now()))`,
      [id, name, text(u.fullName, 80), username, text(u.usernameDisplay, 80), text(u.avatar, 400000), u.email || null, u.password, role, u.school || null, u.department || null, u.programme || null, u.active !== false, toDate(u.passwordChangedAt), toDate(u.createdAt), toDate(u.updatedAt)]
    );
    userIds.add(id);
  }
  bump("accounts", n, (docs.users || []).length);
  const user = (oid) => {
    const id = uuidFor(oid);
    return id && userIds.has(id) ? id : null;
  };

  // ---- sessions (the first term of the year is "Jan-June" now)
  n = 0;
  for (const s of docs.sessions || []) {
    n += await insertIgnore(db, "insert into sessions (id, name, created_by, created_at, updated_at) values ($1,$2,$3,coalesce($4, now()),coalesce($5, now()))", [uuidFor(s._id), renameSession(s.name), user(s.createdBy), toDate(s.createdAt), toDate(s.updatedAt)]);
  }
  bump("sessions", n, (docs.sessions || []).length);

  // ---- programmes added by the admin
  n = 0;
  for (const p of docs.programmes || []) {
    n += await insertIgnore(db, "insert into programmes (id, school, department, degrees, created_by, created_at, updated_at) values ($1,$2,$3,$4,$5,coalesce($6, now()),coalesce($7, now()))", [uuidFor(p._id), p.school, p.department, p.programmes || [], user(p.createdBy), toDate(p.createdAt), toDate(p.updatedAt)]);
  }
  bump("programmes", n, (docs.programmes || []).length);

  // ---- course catalogue
  n = 0;
  for (const c of docs.courses || []) {
    n += await insertIgnore(db, "insert into courses (id, school, department, name, name_key, created_by, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,coalesce($7, now()),coalesce($8, now()))", [uuidFor(c._id), c.school, c.department, text(c.name, 120), c.nameKey || String(c.name || "").replace(/\s+/g, " ").trim().toLowerCase(), user(c.createdBy), toDate(c.createdAt), toDate(c.updatedAt)]);
  }
  bump("courses", n, (docs.courses || []).length);

  // ---- students and their course records
  const studentIds = new Set();
  let students = 0;
  let records = 0;
  let recordsTotal = 0;
  const cols = FIELDS.map(([, snake]) => snake);
  for (const s of docs.students || []) {
    const id = uuidFor(s._id);
    const added = await insertIgnore(
      db,
      `insert into students (id, register_number, name, school, department, programme, academic_year, batch, year, section, created_by, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,coalesce($12, now()),coalesce($13, now()))`,
      [id, text(s.registerNumber, 40).trim().toUpperCase(), text(s.name, 200).trim(), s.school, s.department, text(s.programme), text(s.academicYear), text(s.batch), text(s.year), text(s.section), user(s.createdBy), toDate(s.createdAt), toDate(s.updatedAt)]
    );
    students += added;
    // The student may exist from an earlier run (same id), or the register number may be taken by another id.
    const present = (await db.query("select id from students where id = $1", [id])).rowCount > 0;
    if (!present) {
      warnings.push(`${s.registerNumber}: not copied (this register number is already used by another student)`);
      continue;
    }
    studentIds.add(id);
    for (const raw of s.nptelRecords || []) {
      recordsTotal++;
      const rec = cleanRecord(raw, s, warnings);
      if (!rec) continue;
      const vals = FIELDS.map(([camel]) => (camel === "addedBy" ? (user(raw.addedBy) || null) : rec[camel] === undefined ? null : rec[camel]));
      const k = FIELDS.length;
      const ok = await insertIgnore(
        db,
        `insert into nptel_records (id, student_id, ${cols.join(", ")}, created_at, updated_at)
         values ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(", ")}, coalesce($${k + 3}, now()), coalesce($${k + 4}, now()))`,
        [uuidFor(raw._id || `${s._id}:${recordsTotal}`), id, ...vals, toDate(raw.createdAt), toDate(raw.updatedAt)]
      );
      if (!ok) warnings.push(`${s.registerNumber}: "${rec.courseName}" in ${rec.session || "no session"} was not copied (the student already has that course in that session)`);
      records += ok;
    }
  }
  bump("students", students, (docs.students || []).length);
  bump("course records", records, recordsTotal);

  // ---- certificate files
  n = 0;
  for (const f of docs.certificatefiles || []) {
    const sid = uuidFor(f.student);
    if (!studentIds.has(sid)) {
      warnings.push(`certificate ${f._id}: not copied (its student was not copied)`);
      continue;
    }
    const data = bytesOf(f.data);
    n += await insertIgnore(db, "insert into certificate_files (id, data, content_type, size, original_name, student_id, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,coalesce($7, now()),coalesce($8, now()))", [uuidFor(f._id), data, f.contentType, f.size || data.length, text(f.originalName, 150), sid, toDate(f.createdAt), toDate(f.updatedAt)]);
  }
  bump("certificates", n, (docs.certificatefiles || []).length);

  // ---- audit log (entries older than a year are not kept anyway)
  n = 0;
  const yearAgo = Date.now() - 365 * 24 * 3600 * 1000;
  const logs = (docs.auditlogs || []).filter((l) => (toDate(l.at) || new Date()).getTime() > yearAgo);
  for (const l of logs) {
    n += await insertIgnore(db, "insert into audit_logs (id, at, actor, actor_name, role, action, target, detail, ip) values ($1,coalesce($2, now()),$3,$4,$5,$6,$7,$8,$9)", [uuidFor(l._id), toDate(l.at), uuidFor(l.actor), text(l.actorName), text(l.role), text(l.action) || "unknown", text(l.target, 200), text(l.detail, 500), text(l.ip, 60)]);
  }
  bump("activity log", n, logs.length);

  return { report, warnings };
};

module.exports = { importData, uuidFor };
