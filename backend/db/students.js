const { query, tx, isUuid } = require("./pool");
const { FIELDS } = require("./records");
const { invalid } = require("../utils/errors");
const { likePattern } = require("../utils/query");

// ---- row <-> object ---------------------------------------------------------------------------------------
const rowToRecord = (r) => {
  const out = { _id: r.id };
  for (const [camel, snake] of FIELDS) out[camel] = r[snake];
  out.createdAt = r.created_at;
  out.updatedAt = r.updated_at;
  return out;
};

const rowToStudent = (s, records) => ({
  _id: s.id,
  registerNumber: s.register_number,
  name: s.name,
  school: s.school,
  department: s.department,
  programme: s.programme,
  academicYear: s.academic_year,
  batch: s.batch,
  year: s.year,
  section: s.section,
  nptelRecords: records,
  createdBy: s.created_by,
  createdAt: s.created_at,
  updatedAt: s.updated_at,
});

const groupRecords = (rows) => {
  const byStudent = new Map();
  for (const r of rows) {
    if (!byStudent.has(r.student_id)) byStudent.set(r.student_id, []);
    byStudent.get(r.student_id).push(rowToRecord(r));
  }
  return byStudent;
};

const attachRecords = async (studentRows, db = { query }) => {
  if (!studentRows.length) return [];
  const { rows } = await db.query("select * from nptel_records where student_id = any($1::uuid[]) order by seq", [studentRows.map((s) => s.id)]);
  const byStudent = groupRecords(rows);
  return studentRows.map((s) => rowToStudent(s, byStudent.get(s.id) || []));
};

// ---- reading ----------------------------------------------------------------------------------------------
const getById = async (id) => {
  if (!isUuid(id)) return null;
  const { rows } = await query("select * from students where id = $1", [id]);
  return rows[0] ? (await attachRecords(rows))[0] : null;
};

const getByRegisterNumber = async (registerNumber) => {
  const { rows } = await query("select * from students where register_number = $1", [String(registerNumber).trim().toUpperCase()]);
  return rows[0] ? (await attachRecords(rows))[0] : null;
};

// One query for many register numbers (used by the Excel upload).
const getByRegisterNumbers = async (list) => {
  if (!list.length) return new Map();
  const { rows } = await query("select * from students where register_number = any($1::text[])", [list]);
  const students = await attachRecords(rows);
  return new Map(students.map((s) => [s.registerNumber, s]));
};

// scope: { student: { school, department, programme, academicYear, year, section }, record: { session, status, course }, search }
// Everything goes in as a query parameter ($1, $2 ...): nothing a visitor sends is ever put into the SQL text.
const COLUMN_FOR_SCOPE = { school: "school", department: "department", programme: "programme", academicYear: "academic_year", year: "year", section: "section" };

const whereFor = (scope = {}) => {
  const params = [];
  const conds = [];
  const s = scope.student || {};
  for (const [key, col] of Object.entries(COLUMN_FOR_SCOPE)) {
    if (s[key]) conds.push(`s.${col} = $${params.push(s[key])}`);
  }
  const rec = scope.record || {};
  if (rec.session || rec.status || rec.course) {
    const rc = ["r.student_id = s.id"];
    if (rec.session) rc.push(`r.session = $${params.push(rec.session)}`);
    if (rec.status) rc.push(`r.status = $${params.push(rec.status)}`);
    if (rec.course) rc.push(`r.course_name ilike $${params.push(likePattern(rec.course))}`);
    conds.push(`exists (select 1 from nptel_records r where ${rc.join(" and ")})`);
  }
  if (scope.search) {
    const p = `$${params.push(likePattern(scope.search))}`;
    conds.push(`(s.name ilike ${p} or s.register_number ilike ${p})`);
  }
  return { sql: conds.length ? `where ${conds.join(" and ")}` : "", params };
};

// Registration number ascending, every student with all of their course records.
const list = async (scope) => {
  const { sql, params } = whereFor(scope);
  const { rows } = await query(`select s.* from students s ${sql} order by s.register_number asc, s.id`, params);
  return attachRecords(rows);
};

const countByOrg = async (school, department) =>
  (await query("select count(*)::int as n from students where school = $1 and department = $2", [school, department])).rows[0].n;

const countByProgramme = async (school, department, programme) =>
  (await query("select count(*)::int as n from students where school = $1 and department = $2 and programme = $3", [school, department, programme])).rows[0].n;

// ---- writing ----------------------------------------------------------------------------------------------
const insertRecord = async (db, studentId, rec) => {
  const cols = FIELDS.map(([, snake]) => snake);
  const vals = FIELDS.map(([camel]) => rec[camel] === undefined ? null : rec[camel]);
  const { rows } = await db.query(
    `insert into nptel_records (student_id, ${cols.join(", ")}) values ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")}) returning *`,
    [studentId, ...vals]
  );
  return rows[0];
};

// Creates a student with its first course records, all or nothing.
const create = async (s, records = []) =>
  tx(async (c) => {
    const { rows } = await c.query(
      `insert into students (register_number, name, school, department, programme, academic_year, batch, year, section, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
      [s.registerNumber, s.name, s.school, s.department, s.programme || "", s.academicYear, s.batch || "", s.year, s.section || "", s.createdBy || null]
    );
    const recs = [];
    for (const r of records) recs.push(rowToRecord(await insertRecord(c, rows[0].id, r)));
    return rowToStudent(rows[0], recs);
  });

// Adds course records to an existing student, all or nothing.
const addRecords = async (studentId, records) => {
  await tx(async (c) => {
    for (const r of records) await insertRecord(c, studentId, r);
  });
  return getById(studentId);
};

const STUDENT_COLUMNS = { registerNumber: "register_number", name: "name", programme: "programme", academicYear: "academic_year", batch: "batch", year: "year", section: "section" };
const REQUIRED = { registerNumber: "Register number", name: "Student name", academicYear: "Academic year", year: "Year" };

const updateStudent = async (id, fields) => {
  const sets = [];
  const params = [id];
  for (const [key, col] of Object.entries(STUDENT_COLUMNS)) {
    if (fields[key] === undefined) continue;
    const v = String(fields[key] ?? "").trim();
    if (REQUIRED[key] && !v) throw invalid(`${REQUIRED[key]} is required`);
    sets.push(`${col} = $${params.push(key === "registerNumber" ? v.toUpperCase() : v)}`);
  }
  if (sets.length) await query(`update students set ${sets.join(", ")} where id = $1`, params);
  return getById(id);
};

const deleteStudent = async (id) => {
  if (isUuid(id)) await query("delete from students where id = $1", [id]); // course records and certificate files go with it
};

// Rewrites one course record with a complete, already checked record object (see db/records.js).
const updateRecord = async (studentId, recordId, rec) => {
  if (!isUuid(recordId)) return null;
  const sets = FIELDS.map(([, snake], i) => `${snake} = $${i + 3}`);
  const vals = FIELDS.map(([camel]) => rec[camel] === undefined ? null : rec[camel]);
  const { rows } = await query(`update nptel_records set ${sets.join(", ")} where id = $1 and student_id = $2 returning *`, [recordId, studentId, ...vals]);
  return rows[0] ? rowToRecord(rows[0]) : null;
};

const deleteRecord = async (studentId, recordId) => {
  if (isUuid(recordId)) await query("delete from nptel_records where id = $1 and student_id = $2", [recordId, studentId]);
};

module.exports = {
  getById, getByRegisterNumber, getByRegisterNumbers, list, create, addRecords, updateStudent, deleteStudent,
  updateRecord, deleteRecord, countByOrg, countByProgramme, rowToRecord,
};
