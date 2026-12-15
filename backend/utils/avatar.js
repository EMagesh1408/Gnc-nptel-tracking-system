// Profile photos are small square images sent by the browser as a data URL, e.g.
//   data:image/jpeg;base64,/9j/4AAQ...
// The browser already crops and shrinks the picture (see frontend/src/utils/image.js), but the server never
// trusts that: it re-checks the format, the size and the real file signature before anything is stored.
// SVG is refused on purpose (it can carry scripts).
const MAX_BYTES = 120 * 1024; // decoded size; a 256x256 JPEG is normally 15-40 KB
const RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

const signatureOk = (type, buf) => {
  if (type === "jpeg") return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (type === "png") return buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === "webp") return buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  return false;
};

// Returns { value } (the data URL to store) or { error }.
const validateAvatar = (raw) => {
  if (typeof raw !== "string" || raw.length > MAX_BYTES * 1.4 + 64) return { error: "That picture is too large. Choose a smaller one." };
  const m = RE.exec(raw.trim());
  if (!m) return { error: "Use a JPG, PNG or WebP picture." };
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length || buf.length > MAX_BYTES) return { error: "That picture is too large. Choose a smaller one." };
  if (!signatureOk(m[1], buf)) return { error: "That file is not a valid picture." };
  return { value: `data:image/${m[1]};base64,${m[2]}` };
};

module.exports = { validateAvatar, MAX_BYTES };
