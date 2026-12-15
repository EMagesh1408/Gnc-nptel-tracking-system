// Helpers that make sure values from the URL are plain text before they reach a database query.
// (Express can turn ?year[$ne]=x into an object -- these make that impossible to exploit.)
const str = (v, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// For SQL  ILIKE  searches: turns text typed by a person into a "contains" pattern. The characters that have a
// special meaning in LIKE (% _ \) are escaped, so a search for "50%" finds "50%" and nothing else.
const likePattern = (s) => `%${String(s).replace(/[\\%_]/g, "\\$&")}%`;

module.exports = { str, escapeRegex, likePattern };
