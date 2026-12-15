// Creates / updates the tables (db/schema.sql). Every statement is safe to repeat, so this runs on each start.
const fs = require("fs");
const path = require("path");
const { query } = require("./pool");

const applySchema = async () => {
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await query(sql);
};

module.exports = { applySchema };
