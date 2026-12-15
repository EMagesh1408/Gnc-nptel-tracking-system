// One format for the length of an NPTEL course: "<number> Weeks" (for example "4 Weeks", "8 Weeks", "12 Weeks").
// Whatever is typed, imported from Excel or already stored ("12 weeks", "12 WEEKS", "12", "12-week", 12) ends up the same.
const MIN_WEEKS = 1;
const MAX_WEEKS = 52;

const normalizeDuration = (value) => {
  if (value === null || value === undefined) return "";
  const text = String(value).replace(/\s+/g, " ").trim();
  if (!text) return "";
  const m = /^(\d{1,3})(?:\.0+)?\s*[- ]?\s*(?:weeks?|wks?|w)?$/i.exec(text);
  if (m) {
    const n = Number(m[1]);
    if (n >= MIN_WEEKS && n <= MAX_WEEKS) return `${n} Weeks`;
  }
  return text; // anything that is not a number of weeks is kept as typed (only the spacing is tidied)
};

module.exports = { normalizeDuration, MIN_WEEKS, MAX_WEEKS };
