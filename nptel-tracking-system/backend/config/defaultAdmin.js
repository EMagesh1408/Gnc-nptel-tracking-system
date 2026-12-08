// The administrator login that is stored in the database the first time the server starts.
// Every Staff and HOD login is created by this admin from the Accounts tab.
//
// Set both in backend/.env:
//   ADMIN_USERNAME=...   (not case-sensitive)
//   ADMIN_PASSWORD=...   (at least 10 characters, with letters and numbers)
//
// Neither a real username nor a password is stored in the source code. The username below is only a
// placeholder: set your own in backend/.env. There is NO built-in password. If ADMIN_PASSWORD is not set when the admin is first created,
// a random one is generated and printed once in the server console (see utils/migrate.js).
module.exports = {
  name: "NPTEL Admin",
  username: (process.env.ADMIN_USERNAME || "admin@example.com").trim().toLowerCase(),
  password: process.env.ADMIN_PASSWORD || "",
};
