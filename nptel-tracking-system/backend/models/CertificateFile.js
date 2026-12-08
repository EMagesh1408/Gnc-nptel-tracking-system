const mongoose = require("mongoose");

// The bytes of an uploaded certificate. Certificates are limited to 100 KB, so they are kept in MongoDB next to
// the rest of the data instead of on the server's disk: hosts such as Render wipe the disk on every redeploy,
// the database survives. The student's record only holds a reference ("db:<id>") in certificateDocUrl.
const certificateFileSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    originalName: { type: String, default: "" },
    student: { type: mongoose.Schema.Types.ObjectId, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CertificateFile", certificateFileSchema);
