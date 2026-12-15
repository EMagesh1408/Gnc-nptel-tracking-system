const bcrypt = require("bcryptjs");
const { query, isUuid } = require("./pool");
const { likePattern } = require("../utils/query");

// Letters, digits and . _ - @ (the @ keeps accounts that used to log in with an email working).
const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]{2,39}$/;
const BCRYPT_ROUNDS = 12;

const BASE = "id, name, full_name, username, username_display, email, role, school, department, programme, active, password_changed_at, created_at, updated_at";

// Row -> the same object shape the rest of the code (and publicUser) has always used.
const rowToUser = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    name: r.name,
    fullName: r.full_name || "",
    username: r.username || undefined,
    usernameDisplay: r.username_display || "",
    email: r.email || undefined,
    password: r.password, // only present when it was asked for (login, password change)
    avatar: r.avatar, // only present when it was asked for (profile routes)
    role: r.role,
    school: r.school,
    department: r.department,
    programme: r.programme,
    active: r.active,
    passwordChangedAt: r.password_changed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const cols = ({ avatar, password }) => `${BASE}${avatar ? ", avatar" : ""}${password ? ", password" : ""}`;

const findById = async (id, opts = {}) => {
  if (!isUuid(id)) return null;
  const { rows } = await query(`select ${cols(opts)} from users where id = $1`, [id]);
  return rowToUser(rows[0]) || null;
};

// Sign-in: the lower-case username, or the old email of a legacy account.
const findByIdentifier = async (identifier, opts = {}) => {
  const { rows } = await query(`select ${cols(opts)} from users where username = $1 or email = $1 limit 1`, [identifier]);
  return rowToUser(rows[0]) || null;
};

const findByUsername = async (username, opts = {}) => {
  const { rows } = await query(`select ${cols(opts)} from users where username = $1`, [username]);
  return rowToUser(rows[0]) || null;
};

const findAdmins = async (opts = {}) => {
  const { rows } = await query(`select ${cols(opts)} from users where role = 'admin' order by created_at`);
  return rows.map(rowToUser);
};

const usernameTaken = async (username, exceptId) => {
  const { rows } = await query("select id from users where (username = $1 or email = $1) and ($2::uuid is null or id <> $2::uuid) limit 1", [
    username,
    isUuid(exceptId) ? exceptId : null,
  ]);
  return rows.length > 0;
};

// filter: { roles: [...], school, department, search }  -> sorted for the Accounts list
const list = async ({ roles, school, department, search } = {}) => {
  const params = [];
  const conds = [];
  if (roles && roles.length) conds.push(`role = any($${params.push(roles)}::text[])`);
  if (school) conds.push(`school = $${params.push(school)}`);
  if (department) conds.push(`department = $${params.push(department)}`);
  if (search) {
    const p = `$${params.push(likePattern(search))}`;
    conds.push(`(name ilike ${p} or full_name ilike ${p} or username ilike ${p} or email ilike ${p} or department ilike ${p})`);
  }
  const where = conds.length ? `where ${conds.join(" and ")}` : "";
  const { rows } = await query(`select ${BASE} from users ${where} order by school, department, role, name`, params);
  return rows.map(rowToUser);
};

const hash = (plain) => bcrypt.hash(String(plain), BCRYPT_ROUNDS);

// Creates an account. `password` is the plain text; only its bcrypt hash is stored.
const create = async (u) => {
  const passwordHash = await hash(u.password);
  const { rows } = await query(
    `insert into users (name, full_name, username, username_display, email, password, role, school, department, programme, password_changed_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning ${BASE}`,
    [u.name, u.fullName || "", u.username || null, u.usernameDisplay || "", u.email || null, passwordHash, u.role, u.school || null, u.department || null, u.programme || null, new Date()]
  );
  return rowToUser(rows[0]);
};

const COLUMN_FOR = {
  name: "name", fullName: "full_name", username: "username", usernameDisplay: "username_display", email: "email",
  role: "role", school: "school", department: "department", programme: "programme", active: "active", avatar: "avatar",
};

// patch: any of the keys above, plus `password` (plain text: hashed here, and every older sign-in is cancelled).
const update = async (id, patch) => {
  if (!isUuid(id)) return null;
  const sets = [];
  const params = [id];
  for (const [key, col] of Object.entries(COLUMN_FOR)) {
    if (patch[key] !== undefined) sets.push(`${col} = $${params.push(patch[key])}`);
  }
  if (patch.password) {
    sets.push(`password = $${params.push(await hash(patch.password))}`);
    sets.push(`password_changed_at = $${params.push(new Date())}`);
  }
  if (!sets.length) return findById(id, { avatar: true });
  const { rows } = await query(`update users set ${sets.join(", ")} where id = $1 returning ${BASE}, avatar`, params);
  return rowToUser(rows[0]) || null;
};

const remove = async (id) => {
  if (!isUuid(id)) return false;
  const { rowCount } = await query("delete from users where id = $1", [id]);
  return rowCount > 0;
};

const countByOrg = async (school, department) => {
  const { rows } = await query("select count(*)::int as n from users where school = $1 and department = $2", [school, department]);
  return rows[0].n;
};

const comparePassword = (user, candidate) => bcrypt.compare(String(candidate), user.password);

module.exports = { USERNAME_RE, findById, findByIdentifier, findByUsername, findAdmins, usernameTaken, list, create, update, remove, countByOrg, comparePassword, hash };
