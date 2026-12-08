const express = require("express");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { protect } = require("../middleware/authMiddleware");
const { sendError } = require("../utils/errors");
const { publicUser } = require("../utils/userDto");
const { loginLimiter, profileLimiter } = require("../middleware/security");
const { validateAvatar } = require("../utils/avatar");
const { validatePassword } = require("../utils/password");
const { str } = require("../utils/query");

const router = express.Router();

const signToken = (user) =>
  jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: process.env.JWT_EXPIRES_IN || "8h",
  });

// --- Brute-force protection -------------------------------------------------------------
// After MAX_FAILS wrong passwords for the same username from the same address, further
// attempts are refused for WINDOW_MS. In memory is enough for a single-server college app.
const MAX_FAILS = 8;
const WINDOW_MS = 10 * 60 * 1000;
const attempts = new Map(); // key -> { count, first }

const keyFor = (req, id) => `${req.ip}|${id}`;
const lockedFor = (key) => {
  const a = attempts.get(key);
  if (!a) return 0;
  if (Date.now() - a.first > WINDOW_MS) { attempts.delete(key); return 0; }
  return a.count >= MAX_FAILS ? Math.ceil((WINDOW_MS - (Date.now() - a.first)) / 60000) : 0;
};
const recordFail = (key) => {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else a.count += 1;
};

// A throwaway hash so "unknown username" takes as long as "wrong password" (no username probing).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

// POST /api/auth/login   body: { username, password }   (`email` still accepted for old clients)
router.post("/login", loginLimiter, async (req, res) => {
  try {
    const identifier = String(req.body.username ?? req.body.email ?? "").trim().toLowerCase().slice(0, 80);
    const password = String(req.body.password ?? "").slice(0, 200);
    if (!identifier || !password) {
      return res.status(400).json({ message: "Please enter your username and password" });
    }

    const key = keyFor(req, identifier);
    const wait = lockedFor(key);
    if (wait) {
      return res.status(429).json({ message: `Too many failed attempts. Try again in ${wait} minute${wait > 1 ? "s" : ""}.` });
    }

    const user = await User.findOne({ $or: [{ username: identifier }, { email: identifier }] }).select("+avatar");
    const ok = user ? await user.comparePassword(password) : (await bcrypt.compare(password, DUMMY_HASH), false);
    if (!ok) {
      recordFail(key);
      return res.status(401).json({ message: "Incorrect username or password" });
    }
    if (user.active === false) {
      return res.status(403).json({ message: "This account has been disabled. Please contact the administrator." });
    }

    attempts.delete(key);
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    sendError(err, res);
  }
});

// GET /api/auth/me  -- the app calls this on load so changes the admin made to an account
// (new name, department...) show up without the person having to log out and in again.
router.get("/me", protect, async (req, res) => {
  try {
    const me = await User.findById(req.user._id).select("+avatar");
    res.json({ user: publicUser(me || req.user) });
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/auth/avatar   body: { image: "data:image/jpeg;base64,..." }  -- the signed-in person's own photo
router.put("/avatar", protect, profileLimiter, async (req, res) => {
  try {
    const checked = validateAvatar(req.body.image);
    if (checked.error) return res.status(400).json({ message: checked.error });
    const me = await User.findByIdAndUpdate(req.user._id, { $set: { avatar: checked.value } }, { new: true }).select("+avatar");
    res.json({ user: publicUser(me) });
  } catch (err) {
    sendError(err, res);
  }
});

// DELETE /api/auth/avatar  -- remove the photo (the initials are shown again)
router.delete("/avatar", protect, profileLimiter, async (req, res) => {
  try {
    const me = await User.findByIdAndUpdate(req.user._id, { $set: { avatar: "" } }, { new: true }).select("+avatar");
    res.json({ user: publicUser(me) });
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/auth/profile   body: { fullName }  -- only the administrator can change their own display name.
// Staff and HOD names are set by the admin (Accounts tab), so nobody can rename themselves into someone else.
router.put("/profile", protect, profileLimiter, async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Your name is set by the administrator" });
    }
    const fullName = str(req.body.fullName, 80).replace(/\s+/g, " ");
    if (fullName.length < 2) return res.status(400).json({ message: "Enter a name of at least 2 characters" });
    if (/[<>{}\\]/.test(fullName)) return res.status(400).json({ message: "The name contains characters that are not allowed" });
    const me = await User.findByIdAndUpdate(req.user._id, { $set: { fullName } }, { new: true }).select("+avatar");
    res.json({ user: publicUser(me) });
  } catch (err) {
    sendError(err, res);
  }
});

// PUT /api/auth/password   body: { currentPassword, newPassword }
// The person must know the current password. Every other session is signed out (passwordChangedAt),
// and a fresh token for this browser is returned so this one stays signed in.
const pwAttempts = new Map(); // userId -> { count, first }
router.put("/password", protect, profileLimiter, async (req, res) => {
  try {
    const key = String(req.user._id);
    const a = pwAttempts.get(key);
    if (a && Date.now() - a.first < WINDOW_MS && a.count >= 6) {
      return res.status(429).json({ message: "Too many wrong attempts. Try again in a few minutes." });
    }
    const currentPassword = String(req.body.currentPassword ?? "").slice(0, 200);
    const newPassword = String(req.body.newPassword ?? "").slice(0, 200);
    const user = await User.findById(req.user._id);
    if (!user || !(await user.comparePassword(currentPassword))) {
      const fresh = !a || Date.now() - a.first >= WINDOW_MS;
      pwAttempts.set(key, fresh ? { count: 1, first: Date.now() } : { count: a.count + 1, first: a.first });
      return res.status(400).json({ message: "Your current password is not correct" });
    }
    const problem = validatePassword(newPassword);
    if (problem) return res.status(400).json({ message: problem });
    if (newPassword === currentPassword) return res.status(400).json({ message: "Choose a password you have not used before" });
    pwAttempts.delete(key);
    user.password = newPassword; // hashed by the pre-save hook, which also sets passwordChangedAt
    await user.save();
    res.json({ token: signToken(user), message: "Password changed. Other devices have been signed out." });
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
