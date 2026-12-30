// Certificate rules, the same as the server's: PDF / JPG / JPEG / PNG, between 10 KB and 100 KB.
// A picture that is too big is compressed in the browser; a PDF cannot be, so the student is told what to do.
const MIN = 10 * 1024;
const MAX = 100 * 1024;
export const RULE = "PDF, JPG or PNG, between 10 KB and 100 KB";
const TYPES = ["application/pdf", "image/jpeg", "image/jpg", "image/png"];
export const kb = (n) => `${Math.max(1, Math.round(n / 1024))} KB`;

const loadBitmap = async (file) => {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file); } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((ok, no) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => no(new Error("That file could not be read as a picture."));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
};

async function compress(file) {
  const bmp = await loadBitmap(file);
  const w = bmp.width || bmp.naturalWidth;
  const h = bmp.height || bmp.naturalHeight;
  if (!w || !h) throw new Error("That file could not be read as a picture.");
  let best = null;
  for (const longSide of [1800, 1500, 1200, 1000, 800, 640]) {
    const scale = Math.min(1, longSide / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const q of [0.85, 0.75, 0.65, 0.55, 0.45, 0.35]) {
      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", q));
      if (blob && blob.size <= MAX - 2048) { best = blob; break; }
    }
    if (best) break;
  }
  bmp.close?.();
  if (!best) throw new Error("Could not make that picture small enough. Try a smaller picture.");
  if (best.size < MIN) throw new Error(`The picture is only ${kb(best.size)}. Use a clearer picture (at least 10 KB).`);
  return new File([best], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}

// Returns { file, note }, or throws an Error that explains the problem in plain words.
export async function prepareCertificate(file) {
  if (!file || !TYPES.includes(file.type)) throw new Error("Only PDF, JPG or PNG files are allowed.");
  if (file.size < MIN) throw new Error(`This file is only ${kb(file.size)}. A certificate must be between 10 KB and 100 KB, so choose a clearer copy.`);
  if (file.size <= MAX) return { file, note: "" };
  if (file.type === "application/pdf") throw new Error(`This PDF is ${kb(file.size)}. It must be at most 100 KB. Make the PDF smaller with a PDF compressor, or save the certificate as a picture, and try again.`);
  const small = await compress(file);
  return { file: small, note: `The picture was ${kb(file.size)}, so it was reduced to ${kb(small.size)}.` };
}
