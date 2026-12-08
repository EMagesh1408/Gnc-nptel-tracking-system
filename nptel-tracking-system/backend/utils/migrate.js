const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Session = require("../models/Session");
const Student = require("../models/Student");
const { normalizeDuration } = require("./duration");
const AuditLog = require("../models/AuditLog");
const defaultAdmin = require("../config/defaultAdmin");
const { validatePassword } = require("./password");
const { DEFAULT_SESSIONS } = require("./sessions");
const { gradeFromScore } = require("./academic");

// Runs on every server start; safe to run repeatedly.
//  1. Drops the old unique index on `email` (admin-created accounts have no email).
//  2. Gives every pre-existing account a username (its old email), so nobody is locked out.
//  3. Permanently erases the old "viewable password" copies that earlier versions kept
//     (passwords are now stored ONLY as one-way bcrypt hashes).
//  4. Makes sure the administrator login exists.
//  5. Adds the default NPTEL sessions on the very first start.
const migrateUsers = async () => {
  try {
    const indexes = await User.collection.indexes();
    if (indexes.some((i) => i.name === "email_1")) {
      await User.collection.dropIndex("email_1");
      console.log("Migration: dropped legacy unique index on users.email");
    }
  } catch (err) {
    console.warn("Migration (email index) skipped:", err.message);
  }

  try {
    const legacy = await User.find({ $or: [{ username: { $exists: false } }, { username: null }, { username: "" }] });
    for (const u of legacy) {
      const candidate = (u.email || "").toLowerCase();
      if (candidate) await User.updateOne({ _id: u._id }, { $set: { username: candidate } });
    }
    if (legacy.length) console.log(`Migration: gave ${legacy.length} existing account(s) a username`);
    await User.init();
  } catch (err) {
    console.warn("Migration (usernames) skipped:", err.message);
  }

  try {
    // Native driver on purpose: the field no longer exists in the schema.
    const wiped = await User.collection.updateMany({ passwordCipher: { $exists: true } }, { $unset: { passwordCipher: "" } });
    if (wiped.modifiedCount) console.log(`Security: erased stored recoverable passwords of ${wiped.modifiedCount} account(s)`);
  } catch (err) {
    console.warn("Migration (password copies) skipped:", err.message);
  }

  try {
    // The administrator is now called "NPTEL Admin" (the admin can change the name from Profile).
    const renamed = await User.updateMany({ role: "admin", name: "System Admin", $or: [{ fullName: "" }, { fullName: { $exists: false } }] }, { $set: { name: "NPTEL Admin" } });
    if (renamed.modifiedCount) console.log("Migration: renamed the administrator to \"NPTEL Admin\"");
  } catch (err) {
    console.warn("Migration (admin name) skipped:", err.message);
  }

  await migrateSessionNames();
  await migrateExamAndGrades();
  await migrateDurations();
  await ensureStudentIndexes();
  await ensureDefaultAdmin();
  await ensureDefaultSessions();
};

// The first term of the year is Jan-June, not Jan-April. Renames the session list and every student's course
// records once; safe to run on every start (nothing matches afterwards).
const OLD_TERM = /^(\d{4}-\d{2}) Jan-April$/;
async function migrateSessionNames() {
  try {
    for (const s of await Session.find({ name: /Jan-April$/ })) {
      const m = OLD_TERM.exec(s.name);
      if (!m) continue;
      const wanted = `${m[1]} Jan-June`;
      if (await Session.exists({ name: wanted })) await Session.deleteOne({ _id: s._id }); // already there: drop the old copy
      else { s.name = wanted; await s.save(); }
    }
    const ops = [];
    const cursor = Student.collection.find({ "nptelRecords.session": /Jan-April$/ }, { projection: { nptelRecords: 1 } });
    for await (const st of cursor) {
      for (const r of st.nptelRecords || []) {
        const m = OLD_TERM.exec(r.session || "");
        if (m) ops.push({ updateOne: { filter: { _id: st._id }, update: { $set: { "nptelRecords.$[r].session": `${m[1]} Jan-June` } }, arrayFilters: [{ "r._id": r._id }] } });
      }
    }
    if (ops.length) {
      const res = await Student.collection.bulkWrite(ops, { ordered: false });
      console.log(`Migration: renamed Jan-April sessions to Jan-June on ${res.modifiedCount} course record(s)`);
    }
  } catch (err) {
    console.warn("Migration (session names) skipped:", err.message);
  }
}

// Course lengths are stored in one format, "<n> Weeks" ("12 weeks", "12", "12-week" all become "12 Weeks"). Brings old
// records in line once; safe to run on every start (an already tidy value is never touched).
async function migrateDurations() {
  try {
    const ops = [];
    const cursor = Student.collection.find({ "nptelRecords.courseDuration": { $regex: "^(?!\\d{1,2} Weeks$).+" } }, { projection: { nptelRecords: 1 } });
    for await (const st of cursor) {
      for (const r of st.nptelRecords || []) {
        const wanted = normalizeDuration(r.courseDuration);
        if (wanted !== (r.courseDuration || "")) {
          ops.push({ updateOne: { filter: { _id: st._id }, update: { $set: { "nptelRecords.$[r].courseDuration": wanted } }, arrayFilters: [{ "r._id": r._id }] } });
        }
      }
    }
    if (ops.length) {
      const res = await Student.collection.bulkWrite(ops, { ordered: false });
      console.log(`Migration: tidied the course length format on ${res.modifiedCount} course record(s)`);
    }
  } catch (err) {
    console.warn("Migration (course length format) skipped:", err.message);
  }
}

// 1. "Not Attended" is no longer an exam status; those courses simply have no exam result recorded yet.
// 2. Grades now always follow the score (90+ Elite+Gold, 75-89 Elite+Silver, 60-74 Elite, 40-59 Successfully Completed),
//    so older grades are brought in line once. Safe to run on every start.
async function migrateExamAndGrades() {
  try {
    const cleared = await Student.collection.updateMany(
      { "nptelRecords.examStatus": "Not Attended" },
      { $set: { "nptelRecords.$[r].examStatus": "" } },
      { arrayFilters: [{ "r.examStatus": "Not Attended" }] }
    );
    if (cleared.modifiedCount) console.log(`Migration: cleared "Not Attended" exam status on ${cleared.modifiedCount} student(s)`);
  } catch (err) {
    console.warn("Migration (exam status) skipped:", err.message);
  }
  try {
    const ops = [];
    const cursor = Student.collection.find({ "nptelRecords.certificateStatus": { $in: ["Qualified", "Received"] } }, { projection: { nptelRecords: 1 } });
    for await (const s of cursor) {
      for (const r of s.nptelRecords || []) {
        if (r.certificateStatus !== "Qualified" && r.certificateStatus !== "Received") continue;
        const wanted = gradeFromScore(r.score);
        if ((r.grade || "") !== wanted) {
          ops.push({ updateOne: { filter: { _id: s._id }, update: { $set: { "nptelRecords.$[r].grade": wanted } }, arrayFilters: [{ "r._id": r._id }] } });
        }
      }
    }
    // Courses that are not Qualified never keep a grade (the old "No Certificate" grade is gone).
    ops.push({ updateMany: { filter: { nptelRecords: { $elemMatch: { grade: { $nin: ["", null] }, certificateStatus: { $nin: ["Qualified", "Received"] } } } }, update: { $set: { "nptelRecords.$[r].grade": "" } }, arrayFilters: [{ "r.grade": { $nin: ["", null] }, "r.certificateStatus": { $nin: ["Qualified", "Received"] } }] } });
    const result = await Student.collection.bulkWrite(ops, { ordered: false });
    if (result.modifiedCount) console.log(`Migration: updated grades on ${result.modifiedCount} student(s) to follow the score`);
  } catch (err) {
    console.warn("Migration (grades) skipped:", err.message);
  }
}

// Creates the indexes that autoIndex no longer builds. The unique register-number index cannot be built while
// duplicate register numbers exist in old data; the server still starts, lists the duplicates, and retries
// on the next start once they are removed.
async function ensureStudentIndexes() {
  try {
    await AuditLog.init();
    await Student.createIndexes();
  } catch (err) {
    console.warn("Could not build the student indexes:", err.message);
    try {
      const dups = await Student.aggregate([
        { $group: { _id: "$registerNumber", n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
        { $limit: 20 },
      ]);
      if (dups.length) {
        console.warn(
          "\n!!! DUPLICATE REGISTER NUMBERS !!!\n" +
            `These register numbers exist more than once: ${dups.map((d) => d._id).join(", ")}${dups.length === 20 ? " ..." : ""}\n` +
            "Delete the extra entries (Admin: Records tab); the unique index is built automatically on the next start.\n"
        );
      }
    } catch { /* the warning above is enough */ }
  }
}

async function ensureDefaultSessions() {
  try {
    if ((await Session.countDocuments()) > 0) return;
    await Session.insertMany(DEFAULT_SESSIONS.map((name) => ({ name })), { ordered: false });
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

const LEGACY_ADMIN_USERNAMES = ["admin@college.edu", "admin"];
// Old versions shipped with this well-known password. If it still works, the admin is told to change it.
const OLD_PUBLIC_PASSWORD = "Admin123";

const ensureDefaultAdmin = async () => {
  try {
    const existing = await User.findOne({ username: defaultAdmin.username });
    if (existing) {
      if (await bcrypt.compare(OLD_PUBLIC_PASSWORD, existing.password)) {
        const fromEnv = defaultAdmin.password;
        if (fromEnv && fromEnv !== OLD_PUBLIC_PASSWORD && !validatePassword(fromEnv, 10)) {
          // The admin still has the old public password but a strong one is waiting in .env: swap it in.
          existing.password = fromEnv; // hashed by the pre-save hook; also signs out old sessions
          await existing.save();
          console.log(`Security: the old public admin password was replaced with ADMIN_PASSWORD from backend/.env (${existing.username}).`);
        } else {
          console.warn(
            "\n!!! SECURITY WARNING !!!\n" +
              `The admin password (${existing.username}) is still the old public default; anyone who has seen the source code can sign in.\n` +
              "Fix in 1 minute: open backend/.env, set  ADMIN_PASSWORD=<10+ characters, letters and numbers>  and restart the server.\n" +
              "(Or run:  npm run reset-admin)\n"
          );
        }
      }
      return;
    }

    let password = defaultAdmin.password;
    let generated = false;
    if (!password || validatePassword(password, 10)) {
      if (password) console.warn("ADMIN_PASSWORD in .env is too weak (need 10+ characters with letters and numbers); generating a random one instead.");
      password = randomPassword();
      generated = true;
    }

    const legacy = await User.findOne({ role: "admin", username: { $in: LEGACY_ADMIN_USERNAMES } });
    if (legacy) {
      legacy.username = defaultAdmin.username;
      legacy.password = password; // hashed by the pre-save hook
      legacy.email = undefined;
      await legacy.save();
    } else {
      await User.create({ name: defaultAdmin.name, username: defaultAdmin.username, password, role: "admin" });
    }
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
  } catch (err) {
    console.warn("Could not ensure the admin account:", err.message);
  }
};

module.exports = { migrateUsers, ensureDefaultAdmin };
