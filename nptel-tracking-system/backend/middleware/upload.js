const fs = require("fs");
const path = require("path");
const multer = require("multer");
const CertificateFile = require("../models/CertificateFile");

// Certificates are stored in MongoDB (models/CertificateFile.js), NOT on disk, so they survive redeploys on hosts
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

const isDbRef = (url) => typeof url === "string" && url.startsWith("db:");

// Saves an uploaded file and returns the reference to keep on the record ("db:<id>").
const storeCertificate = async (file, studentId, contentType) => {
  const doc = await CertificateFile.create({
    data: file.buffer,
    contentType,
    size: file.buffer.length,
    originalName: path.basename(file.originalname).slice(0, 150),
    student: studentId,
  });
  return `db:${doc._id}`;
};

// Removes a stored certificate (database copy or an older file on disk). Never throws.
const removeCertificateFile = async (storedUrl) => {
  if (!storedUrl) return;
  try {
    if (isDbRef(storedUrl)) {
      await CertificateFile.deleteOne({ _id: storedUrl.slice(3) });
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
      const doc = await CertificateFile.findById(storedUrl.slice(3)).lean();
      return doc ? { buffer: doc.data.buffer ? Buffer.from(doc.data.buffer) : Buffer.from(doc.data), contentType: doc.contentType } : null;
    }
    const target = path.join(LEGACY_DIR, path.basename(storedUrl));
    if (!target.startsWith(LEGACY_DIR + path.sep) || !fs.existsSync(target)) return null;
    const buffer = fs.readFileSync(target);
    return { buffer, contentType: detectContentType(buffer) || "application/octet-stream" };
  } catch {
    return null;
  }
};

module.exports = { uploadCertificate, MIN_FILE_SIZE, MAX_FILE_SIZE, detectContentType, storeCertificate, removeCertificateFile, readCertificate };
