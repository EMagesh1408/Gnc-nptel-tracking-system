// One shared connection pool to the Supabase (PostgreSQL) database.
//
// DATABASE_URL comes from Supabase: Project -> Connect -> Connection string -> "Session pooler" (works on IPv4
// networks such as home Wi-Fi and Render; the "Direct connection" is IPv6-only on the free plan).
// The pooler URL looks like:  postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
const { Pool, types } = require("pg");

// bigint (counts) would arrive as text; the app only ever counts small numbers, so read them as numbers.
types.setTypeParser(20, (v) => parseInt(v, 10));

let pool = null;

// A connection string may carry ?sslmode=require. The driver would then verify the certificate strictly, which
// fails against Supabase's pooler certificate chain. SSL is set explicitly below instead, so that parameter is removed.
const withoutSslMode = (url) => {
  if (!/[?&]sslmode=/i.test(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.delete("sslmode");
    return u.toString();
  } catch {
    return url.replace(/([?&])sslmode=[^&]*&?/i, "$1").replace(/[?&]$/, "");
  }
};

const isLocal = (url) => /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url);

const getPool = () => {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing in backend/.env");
  pool = new Pool({
    connectionString: withoutSslMode(url),
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 20000,
    // Supabase only accepts encrypted connections. A local development database does not need it.
    ssl: process.env.DATABASE_SSL === "off" || isLocal(url) ? false : { rejectUnauthorized: false },
  });
  // A dropped idle connection must not crash the server; the pool opens a new one when needed.
  pool.on("error", (err) => console.warn("[database] idle connection error:", err.message));
  return pool;
};

const query = (text, params) => getPool().query(text, params);

// Runs several statements as ONE all-or-nothing transaction.
const tx = async (fn) => {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch { /* the original error matters more */ }
    throw err;
  } finally {
    client.release();
  }
};

// The reason the last ping failed (e.g. "password authentication failed", "getaddrinfo ENOTFOUND", "ENETUNREACH"),
// so start-up can print the real cause instead of only "the database did not answer".
let lastPingError = null;
const pingError = () => lastPingError;
const ping = async () => {
  try {
    await getPool().query("select 1");
    lastPingError = null;
    return true;
  } catch (err) {
    lastPingError = err;
    return false;
  }
};

const close = async () => {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end().catch(() => {});
  }
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === "string" && UUID_RE.test(v);

module.exports = { getPool, query, tx, ping, pingError, close, isUuid, _withoutSslMode: withoutSslMode };
