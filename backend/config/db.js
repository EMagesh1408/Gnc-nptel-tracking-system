const { getPool, ping, pingError, close } = require("../db/pool");
const { applySchema } = require("../db/migrate");

// Connects to the Supabase database and makes sure the tables exist (db/schema.sql, safe to repeat).
const connectDB = async () => {
  try {
    getPool();
    if (!(await ping())) {
      const e = pingError();
      // Show the real reason (never the password): the host being used and the driver's own message.
      let host = "?"; let user = "?";
      try { const u = new URL(process.env.DATABASE_URL); host = `${u.hostname}:${u.port || 5432}`; user = decodeURIComponent(u.username); } catch { /* bad URL is reported below */ }
      const why = e ? `${e.code ? e.code + ": " : ""}${e.message}` : "no reason given";
      throw new Error(`the database did not answer -> ${why} (host ${host}, user ${user})`);
    }
    await applySchema();
    const host = new URL(process.env.DATABASE_URL).hostname;
    console.log(`Database connected (Supabase / PostgreSQL): ${host}`);
  } catch (err) {
    console.error(`Database connection error: ${err.message}`);
    console.error("\n  The backend cannot start without the Supabase database. Check these, then run again:");
    console.error("   1. DATABASE_URL in backend/.env: copy it from Supabase -> Connect -> Connection string -> \"Session pooler\"");
    console.error("      (the \"Direct connection\" only works on IPv6 networks), and put your database password in it.");
    console.error("      A password with special characters must be URL-encoded (@ becomes %40, # becomes %23).");
    console.error("   2. The Supabase project is not paused (free projects pause after a week without use:");
    console.error("      open the Supabase dashboard and click Restore).");
    console.error("   3. Your internet connection works.\n");
    await close();
    process.exit(1);
  }
};

module.exports = connectDB;
