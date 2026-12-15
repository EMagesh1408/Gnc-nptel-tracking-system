// Checks backend/.env once at start-up and refuses to run with an unsafe configuration,
// instead of silently running with weak defaults.
const fail = (message) => {
  console.error(`\n[config] ${message}\n`);
  process.exit(1);
};

const validateEnv = () => {
  const dbUrl = String(process.env.DATABASE_URL || "").trim();
  if (!dbUrl) fail("DATABASE_URL is missing in backend/.env. Copy it from Supabase -> Connect -> Connection string -> Session pooler.");
  if (!/^postgres(ql)?:\/\//i.test(dbUrl)) fail("DATABASE_URL must start with postgresql:// (copy the connection string from Supabase).");
  if (/\[YOUR-PASSWORD\]|YOUR[-_]PASSWORD|YOUR[-_]PROJECT[-_]REF|YOUR[-_]REGION|<password>/i.test(dbUrl)) fail("DATABASE_URL still contains placeholders. Paste the real Session pooler address from Supabase (Connect -> Connection string) and put your database password in it.");

  const secret = process.env.JWT_SECRET || "";
  const weakSecret = new Set(secret).size < 10 || /^\d+$/.test(secret) || /change_this|secret123|example|password|12345/i.test(secret);
  if (secret.length < 32 || weakSecret) {
    fail(
      "JWT_SECRET must be a random string of at least 32 characters, not a guessable pattern like 1234567890....\n" +
        "Generate one with:\n  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }

  const origins = String(process.env.CLIENT_ORIGIN || "")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean);
  if (!origins.length || origins.includes("*")) {
    fail("CLIENT_ORIGIN must be the exact address of your website, e.g. https://nptel.yourcollege.edu (\"*\" is not allowed).");
  }

  return {
    port: Number(process.env.PORT) || 5000,
    origins,
    // Set TRUST_PROXY=1 when the app runs behind nginx / Render / Railway so rate limits see the real visitor IP.
    trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : false,
  };
};

module.exports = { validateEnv };
