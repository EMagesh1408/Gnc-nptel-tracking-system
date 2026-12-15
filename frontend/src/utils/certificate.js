import { compressImageToFit } from "./image";

// Certificate rules, the same as the server's: PDF / JPG / JPEG / PNG, between 10 KB and 100 KB.
export const CERT_MIN_BYTES = 10 * 1024;
export const CERT_MAX_BYTES = 100 * 1024;
export const CERT_RULE = "PDF, JPG, JPEG or PNG, between 10 KB and 100 KB";
const TYPES = ["application/pdf", "image/jpeg", "image/jpg", "image/png"];
const kb = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

// Returns { file, note }: the file to upload (a picture that was too big is compressed to fit) and an optional
// message to show. Throws an Error with a plain explanation when the file cannot be accepted.
export async function prepareCertificate(file) {
  if (!file || !TYPES.includes(file.type)) throw new Error("Only PDF, JPG, JPEG or PNG files are allowed.");
  const isPdf = file.type === "application/pdf";

  if (file.size < CERT_MIN_BYTES) {
    throw new Error(`This file is only ${kb(file.size)}. A certificate must be between 10 KB and 100 KB, so choose a clearer copy.`);
  }
  if (file.size <= CERT_MAX_BYTES) return { file, note: "" };

  if (isPdf) {
    throw new Error(`This PDF is ${kb(file.size)}. A certificate must be between 10 KB and 100 KB. Reduce the PDF size (for example with a PDF compressor, or save the certificate as a picture) and try again.`);
  }
  const small = await compressImageToFit(file, { maxBytes: CERT_MAX_BYTES - 2048, minBytes: CERT_MIN_BYTES });
  return { file: small, note: `The picture was ${kb(file.size)}, so it was compressed to ${kb(small.size)}.` };
}
