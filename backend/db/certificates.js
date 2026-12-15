const { query, isUuid } = require("./pool");

// The bytes of an uploaded certificate (10-100 KB). The student's record keeps only the reference "db:<id>".
const create = async ({ data, contentType, size, originalName, studentId }) => {
  const { rows } = await query(
    "insert into certificate_files (data, content_type, size, original_name, student_id) values ($1, $2, $3, $4, $5) returning id",
    [data, contentType, size, originalName || "", isUuid(studentId) ? studentId : null]
  );
  return rows[0].id;
};

const remove = async (id) => {
  if (!isUuid(id)) return;
  await query("delete from certificate_files where id = $1", [id]);
};

const removeByStudent = async (studentId) => {
  if (!isUuid(studentId)) return;
  await query("delete from certificate_files where student_id = $1", [studentId]);
};

const find = async (id) => {
  if (!isUuid(id)) return null;
  const { rows } = await query("select data, content_type from certificate_files where id = $1", [id]);
  return rows[0] ? { buffer: Buffer.from(rows[0].data), contentType: rows[0].content_type } : null;
};

module.exports = { create, remove, removeByStudent, find };
