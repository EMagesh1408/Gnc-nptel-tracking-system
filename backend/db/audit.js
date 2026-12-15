const { query } = require("./pool");
const { likePattern } = require("../utils/query");

const rowToLog = (r) => ({ _id: r.id, at: r.at, actor: r.actor, actorName: r.actor_name, role: r.role, action: r.action, target: r.target, detail: r.detail, ip: r.ip });

// Never throws (a failed log write must not stop a real change from succeeding).
const create = (e) =>
  query("insert into audit_logs (actor, actor_name, role, action, target, detail, ip) values ($1, $2, $3, $4, $5, $6, $7)", [
    e.actor || null, e.actorName || "", e.role || "", e.action, e.target || "", e.detail || "", e.ip || "",
  ]).catch((err) => console.warn("Audit log write failed:", err.message));

const list = async ({ action, search, page = 1, limit = 50 }) => {
  const params = [];
  const conds = [];
  if (action) conds.push(`action ilike ${"$" + params.push(likePattern(action).replace(/^%/, ""))}`); // starts with
  if (search) {
    const p = `$${params.push(likePattern(search))}`;
    conds.push(`(actor_name ilike ${p} or target ilike ${p} or detail ilike ${p})`);
  }
  const where = conds.length ? `where ${conds.join(" and ")}` : "";
  const [items, total] = await Promise.all([
    query(`select * from audit_logs ${where} order by at desc, id limit $${params.length + 1} offset $${params.length + 2}`, [...params, limit, (page - 1) * limit]),
    query(`select count(*)::int as n from audit_logs ${where}`, params),
  ]);
  return { items: items.rows.map(rowToLog), total: total.rows[0].n };
};

// Entries are kept for one year.
const purgeOld = async () => {
  const { rowCount } = await query("delete from audit_logs where at < now() - interval '1 year'");
  return rowCount;
};

module.exports = { create, list, purgeOld };
