const { query, isUuid } = require("./pool");

const rowToSession = (r) => r && { _id: r.id, id: r.id, name: r.name, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at };

const listDefined = async () => (await query("select * from sessions order by name")).rows.map(rowToSession);

// Sessions that already appear on student records (so nothing can ever go missing from a filter).
const usedNames = async () => (await query("select distinct session from nptel_records where session <> ''")).rows.map((r) => r.session);

// session name -> { courses, students } (how many course records / different students use it)
const usage = async () => {
  const { rows } = await query("select session, count(*)::int as courses, count(distinct student_id)::int as students from nptel_records group by session");
  return new Map(rows.map((r) => [r.session, { courses: r.courses, students: r.students }]));
};

const findByNameInsensitive = async (name) => rowToSession((await query("select * from sessions where lower(name) = lower($1) limit 1", [name])).rows[0]) || null;
const findById = async (id) => (isUuid(id) ? rowToSession((await query("select * from sessions where id = $1", [id])).rows[0]) || null : null);

const create = async (name, createdBy) =>
  rowToSession((await query("insert into sessions (name, created_by) values ($1, $2) returning *", [name, createdBy || null])).rows[0]);

const remove = async (id) => {
  if (isUuid(id)) await query("delete from sessions where id = $1", [id]);
};

// How many students have at least one course in this session.
const studentsUsing = async (name) =>
  (await query("select count(distinct student_id)::int as n from nptel_records where session = $1", [name])).rows[0].n;

const count = async () => (await query("select count(*)::int as n from sessions")).rows[0].n;

const insertMany = async (names) => {
  await query("insert into sessions (name) select unnest($1::text[]) on conflict do nothing", [names]);
};

module.exports = { listDefined, usedNames, usage, findByNameInsensitive, findById, create, remove, studentsUsing, count, insertMany };
