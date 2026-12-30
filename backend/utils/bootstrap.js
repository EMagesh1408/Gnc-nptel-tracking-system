const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const Users = require("../db/users");
const Sessions = require("../db/sessions");
const Audit = require("../db/audit");
const defaultAdmin = require("../config/defaultAdmin");
const { validatePassword } = require("./password");
const { DEFAULT_SESSIONS } = require("./sessions");

// Runs on every server start; safe to run repeatedly.
//  1. Makes sure the administrator login exists.
//  2. Adds the default NPTEL sessions on the very first start.
//  3. Removes audit-log entries older than one year.
const runStartup = async () => {
  await ensureDefaultAdmin();
  await ensureDefaultSessions();
  try {
    const n = await Audit.purgeOld();
    if (n) console.log(`Audit log: removed ${n} entries older than one year`);
  } catch (err) {
    console.warn("Audit log clean-up skipped:", err.message);
  }
};

async function ensureDefaultSessions() {
  try {
    if ((await Sessions.count()) > 0) return;
    await Sessions.insertMany(DEFAULT_SESSIONS);
    console.log(`Sessions: added ${DEFAULT_SESSIONS.length} default sessions`);
  } catch (err) {
    console.warn("Could not add default sessions:", err.message);
  }
}

// 16 random characters, always containing letters and digits.
const randomPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let p = "";
  while (p.length < 16) p += chars[crypto.randomInt(chars.length)];
  return /\d/.test(p) && /[A-Za-z]/.test(p) ? p : randomPassword();
};

// Old versions shipped with this well-known password. If it still works, the admin is told to change it.
const OLD_PUBLIC_PASSWORD = "Admin123";

// An admin already exists: only act if it still has the old public password.
const handleExistingAdmin = async (existing) => {
  if (!(await bcrypt.compare(OLD_PUBLIC_PASSWORD, existing.password))) return;
  const fromEnv = defaultAdmin.password;
  if (fromEnv && fromEnv !== OLD_PUBLIC_PASSWORD && !validatePassword(fromEnv, 10)) {
    // The admin still has the old public password but a strong one is waiting in .env: swap it in.
    await Users.update(existing._id, { password: fromEnv }); // hashed here; also signs out old sessions
    console.log(`Security: the old public admin password was replaced with ADMIN_PASSWORD from backend/.env (${existing.username}).`);
  } else {
    console.warn(
      "\n!!! SECURITY WARNING !!!\n" +
        `The admin password (${existing.username}) is still the old public default; anyone who has seen the source code can sign in.\n` +
        "Fix in 1 minute: open backend/.env, set  ADMIN_PASSWORD=<10+ characters, letters and numbers>  and restart the server.\n" +
        "(Or run:  npm run reset-admin)\n"
    );
  }
};

// No admin yet: create one from .env, generating (and printing once) a password when needed.
const createDefaultAdmin = async () => {
  let password = defaultAdmin.password;
  let generated = false;
  if (!password || validatePassword(password, 10)) {
    if (password) console.warn("ADMIN_PASSWORD in .env is too weak (need 10+ characters with letters and numbers); generating a random one instead.");
    password = randomPassword();
    generated = true;
  }

  await Users.create({ name: defaultAdmin.name, username: defaultAdmin.username, password, role: "admin" });
  console.log(`Admin login created -> ${defaultAdmin.username}`);
  if (generated) {
    console.log(
      "\n================ ADMIN LOGIN (shown only once) ================\n" +
        `  Username : ${defaultAdmin.username}\n` +
        `  Password : ${password}\n` +
        "  Save it now. After signing in, create Staff/HOD accounts from the Accounts tab.\n" +
        "===============================================================\n"
    );
  }
};

const ensureDefaultAdmin = async () => {
  try {
    const existing = await Users.findByUsername(defaultAdmin.username, { password: true });
    if (existing) await handleExistingAdmin(existing);
    else await createDefaultAdmin();
  } catch (err) {
    console.warn("Could not ensure the admin account:", err.message);
  }
};

module.exports = { runStartup, ensureDefaultAdmin };
