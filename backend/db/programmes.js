const { query, isUuid } = require("./pool");

// The degrees list is called `programmes` in the API (that is what the website reads).
const rowToProgramme = (r) => r && { _id: r.id, id: r.id, school: r.school, department: r.department, programmes: r.degrees || [], createdBy: r.created_by };

const list = async () => (await query("select * from programmes order by department")).rows.map(rowToProgramme);
const findById = async (id) => (isUuid(id) ? rowToProgramme((await query("select * from programmes where id = $1", [id])).rows[0]) || null : null);

const create = async ({ school, department, degrees, createdBy }) =>
  rowToProgramme((await query("insert into programmes (school, department, degrees, created_by) values ($1, $2, $3, $4) returning *", [school, department, degrees || [], createdBy || null])).rows[0]);

const updateDegrees = async (id, degrees) =>
  rowToProgramme((await query("update programmes set degrees = $2 where id = $1 returning *", [id, degrees])).rows[0]) || null;

const remove = async (id) => {
  if (isUuid(id)) await query("delete from programmes where id = $1", [id]);
};

module.exports = { list, findById, create, updateDegrees, remove };
