// Changes the administrator USERNAME (and optionally the password) in one go. Run with:  npm run rename-admin
//
//   Windows (PowerShell):  $env:NEW_ADMIN_USERNAME="my.new.name"; $env:NEW_ADMIN_PASSWORD="NewPass12345"; npm run rename-admin
// Or run `npm run rename-admin` alone and answer the questions.
//
// The OLD username stops working immediately (it is renamed, not copied), and every old admin session is signed out
// when a new password is set. The script also updates ADMIN_USERNAME in backend/.env for you; on Render/Vercel you must
// set the same value in the Render dashboard (Environment) yourself.
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const User = require("../models/User");
const defaultAdmin = require("../config/defaultAdmin");
const { validatePassword } = require("../utils/password");

const ask = (q) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, (a) => { rl.close(); resolve(a); });
  });

const fail = async (msg) => {
  console.error(msg);
  try { await mongoose.connection.close(); } catch (e) { /* ignore */ }
  process.exit(1);
};

const saveToEnvFile = (username) => {
  const file = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(file)) return false;
  let text = fs.readFileSync(file, "utf8");
  if (/^ADMIN_USERNAME=.*$/m.test(text)) text = text.replace(/^ADMIN_USERNAME=.*$/m, `ADMIN_USERNAME=${username}`);
  else text += `${text.endsWith("\n") ? "" : "\n"}ADMIN_USERNAME=${username}\n`;
  fs.writeFileSync(file, text);
  return true;
};

const run = async () => {
  const newDisplay = (process.env.NEW_ADMIN_USERNAME || (await ask("New admin username (3-40 characters: letters, numbers, . _ - @): "))).trim();
  if (!User.USERNAME_RE.test(newDisplay)) return fail("The username must be 3-40 characters and use only letters, numbers, dot, underscore, hyphen or @.");
  const newKey = newDisplay.toLowerCase();

  const typedPassword = process.env.NEW_ADMIN_PASSWORD !== undefined
    ? process.env.NEW_ADMIN_PASSWORD
    : await ask("New admin password (10+ characters, letters and numbers; press Enter to keep the current one): ");
  const password = typedPassword.trim();
  if (password) {
    const problem = validatePassword(password, 10);
    if (problem) return fail(problem);
  }

  await connectDB();
  let admin = await User.findOne({ role: "admin", username: defaultAdmin.username });
  if (!admin) {
    const admins = await User.find({ role: "admin" });
    if (admins.length === 1) admin = admins[0];
  }
  if (!admin) return fail(`No admin named "${defaultAdmin.username}" was found. Set ADMIN_USERNAME in backend/.env to your current admin name and try again.`);

  const taken = await User.findOne({ $or: [{ username: newKey }, { email: newKey }], _id: { $ne: admin._id } }).select("_id");
  if (taken) return fail(`The username "${newDisplay}" is already used by another account. Choose a different one.`);

  const oldName = admin.username;
  admin.username = newKey;
  admin.usernameDisplay = newDisplay;
  if (password) admin.password = password; // hashed by the pre-save hook; also signs out every old session
  await admin.save();

  const wroteEnv = saveToEnvFile(newKey);
  console.log(`\nDone. The admin username "${oldName}" is now "${newKey}".${password ? " The password was changed too." : ""}`);
  console.log(wroteEnv
    ? "backend/.env was updated with the new ADMIN_USERNAME."
    : "backend/.env was not found: set ADMIN_USERNAME to the new name wherever the backend runs (for example in the Render dashboard).");
  console.log("If the backend is hosted, set ADMIN_USERNAME to the new name there as well, otherwise the next restart creates a second admin.");
  await mongoose.connection.close();
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
