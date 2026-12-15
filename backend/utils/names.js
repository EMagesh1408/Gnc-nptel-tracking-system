// Text helpers shared by the course catalogue and the student portal.

// "  Python  for   Data Science " -> "Python for Data Science"
const tidy = (value) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();

// Used to compare names that people type: ignores capital letters, spaces, dots and other punctuation, so
// "A. Kumar", "a kumar" and "A KUMAR" are the same person, while "Kumar A" is not.
const nameKey = (value) => tidy(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

const sameName = (a, b) => {
  const x = nameKey(a);
  return x.length > 0 && x === nameKey(b);
};

// Same idea for the course catalogue key (keeps single spaces so "AB C" and "A BC" stay different).
const courseKey = (value) => tidy(value).toLowerCase();

module.exports = { tidy, nameKey, sameName, courseKey };
