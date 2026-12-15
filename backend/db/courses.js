const { query, isUuid } = require("./pool");

const rowToCourse = (r) => r && { _id: r.id, id: r.id, school: r.school, department: r.department, name: r.name, nameKey: r.name_key };

const list = async ({ school, department } = {}) => {
  const params = [];
  const conds = [];
  if (school) conds.push(`school = $${params.push(school)}`);
  if (department) conds.push(`department = $${params.push(department)}`);
  const where = conds.length ? `where ${conds.join(" and ")}` : "";
  return (await query(`select * from courses ${where} order by school, department, name`, params)).rows.map(rowToCourse);
};

const findById = async (id) => (isUuid(id) ? rowToCourse((await query("select * from courses where id = $1", [id])).rows[0]) || null : null);

const exists = async (school, department, nameKey) =>
  (await query("select 1 from courses where school = $1 and department = $2 and name_key = $3 limit 1", [school, department, nameKey])).rowCount > 0;

// Adds the courses that are not in the programme's list yet; returns how many were really added.
// items: [{ name, nameKey }]
const addMany = async (school, department, items, createdBy) => {
  const { rowCount } = await query(
    `insert into courses (school, department, name, name_key, created_by)
     select $1, $2, t.n, t.k, $5 from unnest($3::text[], $4::text[]) as t(n, k)
     on conflict (school, department, name_key) do nothing`,
    [school, department, items.map((i) => i.name), items.map((i) => i.nameKey), createdBy || null]
  );
  return rowCount;
};

const rename = async (id, name, nameKey) =>
  rowToCourse((await query("update courses set name = $2, name_key = $3 where id = $1 returning *", [id, name, nameKey])).rows[0]) || null;

const remove = async (id) => (isUuid(id) ? rowToCourse((await query("delete from courses where id = $1 returning *", [id])).rows[0]) || null : null);

const clear = async (school, department) => (await query("delete from courses where school = $1 and department = $2", [school, department])).rowCount;

module.exports = { list, findById, exists, addMany, rename, remove, clear };
