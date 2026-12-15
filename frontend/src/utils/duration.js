// One format for the length of an NPTEL course: "<number> Weeks" ("4 Weeks", "8 Weeks", "12 Weeks" ...).
// Same rules as the server (backend/utils/duration.js), so what is shown is exactly what is stored.
export const DURATION_PRESETS = ["4 Weeks", "8 Weeks", "12 Weeks"];
export const MIN_WEEKS = 1;
export const MAX_WEEKS = 52;

export const normalizeDuration = (value) => {
  if (value === null || value === undefined) return "";
  const text = String(value).replace(/\s+/g, " ").trim();
  if (!text) return "";
  const m = /^(\d{1,3})(?:\.0+)?\s*[- ]?\s*(?:weeks?|wks?|w)?$/i.exec(text);
  if (m) {
    const n = Number(m[1]);
    if (n >= MIN_WEEKS && n <= MAX_WEEKS) return `${n} Weeks`;
  }
  return text;
};

// "6 Weeks" -> "6" (what the custom box shows); anything else -> "".
export const weeksOf = (value) => {
  const m = /^(\d{1,2}) Weeks$/.exec(normalizeDuration(value));
  return m ? m[1] : "";
};
