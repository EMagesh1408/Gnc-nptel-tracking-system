const fs = require("fs");
const path = require("path");
const multer = require("multer");
const Certificates = require("../db/certificates");

// Certificates are stored in the Supabase database (db/certificates.js), NOT on disk, so they survive redeploys on hosts
// with a temporary filesystem such as Render. They are never public files: the only way to read one is
// GET /api/students/:id/records/:recordId/certificate, which checks the visitor's login and department first.
// Older certificates that were saved on disk (certificateDocUrl starting with /uploads/) are still served.
const LEGACY_DIR = path.join(__dirname, "..", "uploads", "certificates");

const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/jpg", "image/png"];
const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
// Certificates must be between 10 KB and 100 KB: big enough to be readable, small enough to keep storage and
// downloads light. The browser compresses photos to fit; the server enforces the same limits.
const MIN_FILE_SIZE = 10 * 1024; // 10 KB
const MAX_FILE_SIZE = 100 * 1024; // 100 KB

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_MIME_TYPES.includes(file.mimetype) || !ALLOWED_EXTENSIONS.includes(ext)) {
    return cb(new Error("Only PDF, JPG, JPEG, and PNG files are allowed"));
  }
  cb(null, true);
};

// The file is held in memory (at most 100 KB) until it has been checked and saved to the database.
const uploadCertificate = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 5 },
});

// The name and MIME type come from the visitor and can be faked, so the real first bytes decide what the
// file is: %PDF, a JPEG (FF D8 FF) or a PNG signature. Returns the real content type, or "" if it is none of them.
const detectContentType = (buf) => {
  if (!buf || buf.length < 8) return "";
  if (buf.slice(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return "";
};

// The message shown when the upload itself fails (wrong type or over the size limit).
const uploadErrorMessage = (uploadErr) =>
  uploadErr.code === "LIMIT_FILE_SIZE"
    ? `The certificate is too large. It must be between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.`
    : `Upload failed. Use a PDF, JPG or PNG between ${MIN_FILE_SIZE / 1024} KB and ${MAX_FILE_SIZE / 1024} KB.`;

// Checks an uploaded file's presence, size and real content. Returns { contentType } when the
// file is usable, or { error } with the exact message to show (callers word two of them).
const checkCertificateFile = (file, { noFileMessage, tooSmallMessage }) => {
  if (!file) return { error: noFileMessage };
  if (file.size < MIN_FILE_SIZE) return { error: tooSmallMessage };
  const contentType = detectContentType(file.buffer);
  if (!contentType) return { error: "This file is not a genuine PDF, JPG or PNG." };
  return { contentType };
};

const isDbRef = (url) => typeof url === "string" && url.startsWith("db:");

// Saves an uploaded file and returns the reference to keep on the record ("db:<id>").
const storeCertificate = async (file, studentId, contentType) => {
  const id = await Certificates.create({
    data: file.buffer,
    contentType,
    size: file.buffer.length,
    originalName: path.basename(file.originalname).slice(0, 150),
    studentId,
  });
  return `db:${id}`;
};

// Stores the file, then runs apply(ref) to save it on the record. If apply fails, the stored
// file is removed again so no orphan is left behind; the error is rethrown for the caller.
const saveUploadedCertificate = async (file, studentId, contentType, apply) => {
  const ref = await storeCertificate(file, studentId, contentType);
  try {
    await apply(ref);
  } catch (err) {
    await removeCertificateFile(ref);
    throw err;
  }
  return ref;
};

// Removes a stored certificate (database copy or an older file on disk). Never throws.
const removeCertificateFile = async (storedUrl) => {
  if (!storedUrl) return;
  try {
    if (isDbRef(storedUrl)) {
      await Certificates.remove(storedUrl.slice(3));
    } else {
      const target = path.join(LEGACY_DIR, path.basename(storedUrl));
      if (target.startsWith(LEGACY_DIR + path.sep)) fs.unlink(target, () => {});
    }
  } catch {
    /* an already-missing file is fine */
  }
};

// Loads a certificate for download: { buffer, contentType } or null when it cannot be found.
const readCertificate = async (storedUrl) => {
  if (!storedUrl) return null;
  try {
    if (isDbRef(storedUrl)) {
      return await Certificates.find(storedUrl.slice(3));
    }
    const target = path.join(LEGACY_DIR, path.basename(storedUrl));
    if (!target.startsWith(LEGACY_DIR + path.sep) || !fs.existsSync(target)) return null;
    const buffer = fs.readFileSync(target);
    return { buffer, contentType: detectContentType(buffer) || "application/octet-stream" };
  } catch {
    return null;
  }
};

module.exports = { uploadCertificate, MIN_FILE_SIZE, MAX_FILE_SIZE, detectContentType, storeCertificate, removeCertificateFile, readCertificate, uploadErrorMessage, checkCertificateFile, saveUploadedCertificate };
