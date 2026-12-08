// Turns a picture the person picked into a small square JPEG (a data URL) for the profile photo.
// The middle of the picture is cropped to a square, scaled to `size` pixels and compressed until it is
// small enough. Doing this in the browser keeps uploads tiny; the server checks the result again anyway.
const loadBitmap = async (file) => {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file); } catch { /* fall back to <img> below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That file could not be read as a picture."));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
};

export async function fileToAvatarDataUrl(file, { size = 256, maxBytes = 90 * 1024 } = {}) {
  if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error("Choose a JPG, PNG or WebP picture.");
  if (file.size > 12 * 1024 * 1024) throw new Error("That picture is too large (12 MB at most).");

  const bmp = await loadBitmap(file);
  const w = bmp.width || bmp.naturalWidth;
  const h = bmp.height || bmp.naturalHeight;
  if (!w || !h) throw new Error("That file could not be read as a picture.");
  const side = Math.min(w, h);
  const sx = (w - side) / 2;
  const sy = (h - side) / 2;

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background instead of black
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  bmp.close?.();

  for (const q of [0.86, 0.78, 0.7, 0.6, 0.5]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if ((url.length - 23) * 0.75 <= maxBytes) return url;
  }
  throw new Error("Could not make that picture small enough. Try a different one.");
}

// Certificates must be 10-100 KB. A photo or scan that is too big is shrunk here (resized and re-saved as JPEG)
// until it fits, so staff do not have to resize pictures by hand. PDFs cannot be shrunk in the browser.
export async function compressImageToFit(file, { maxBytes, minBytes = 0 }) {
  const bmp = await loadBitmap(file);
  const w0 = bmp.width || bmp.naturalWidth;
  const h0 = bmp.height || bmp.naturalHeight;
  if (!w0 || !h0) throw new Error("That file could not be read as a picture.");

  let best = null;
  for (const longSide of [1800, 1500, 1200, 1000, 800, 640]) {
    const scale = Math.min(1, longSide / Math.max(w0, h0));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const q of [0.85, 0.75, 0.65, 0.55, 0.45, 0.35]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", q));
      if (!blob) continue;
      if (blob.size <= maxBytes) { best = blob; break; }
    }
    if (best) break;
  }
  bmp.close?.();
  if (!best) throw new Error("Could not make that picture small enough. Try a smaller or lower-quality picture.");
  if (best.size < minBytes) throw new Error(`The picture is only ${Math.max(1, Math.round(best.size / 1024))} KB. Certificates must be at least ${Math.round(minBytes / 1024)} KB, so use a clearer picture.`);
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([best], name, { type: "image/jpeg" });
}
