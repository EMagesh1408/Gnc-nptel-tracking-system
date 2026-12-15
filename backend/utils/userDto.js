// The only shape in which a user is ever sent to the browser -- no password, hash or otherwise.
// `avatar` is only included when the profile routes loaded it (it is not selected by default).
const publicUser = (u) => ({
  id: u._id,
  name: u.name,
  fullName: u.fullName || "",
  username: u.usernameDisplay || u.username || u.email || "",
  role: u.role,
  school: u.school,
  department: u.department,
  programme: u.programme,
  active: u.active !== false,
  avatar: typeof u.avatar === "string" ? u.avatar : "",
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

module.exports = { publicUser };
