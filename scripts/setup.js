// One-time local setup:  node scripts/setup.js   (or: npm run setup)
//  - creates backend/.env with a fresh secret if it does not exist (never overwrites yours)
//  - makes both websites call the LOCAL backend while you develop (frontend/.env.development.local and
//    student-portal/.env.development.local). These files are used only by "npm run dev", never by a production build,
//    and they win over any VITE_API_URL left in a normal .env, so a leftover Render address cannot break local work.
//  - installs the packages of all three programs
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { LOCAL_ORIGINS } = require("./shared");

const root = path.join(__dirname, "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const say = (m) => console.log(m);

// ---- backend/.env ----
const envPath = path.join(root, "backend", ".env");
const origins = LOCAL_ORIGINS.join(",");
if (!fs.existsSync(envPath)) {
  const example = fs.readFileSync(path.join(root, "backend", ".env.example"), "utf8");
  const secret = crypto.randomBytes(48).toString("hex");
  // A strong admin password is generated for you (never a shared default). It is printed once below.
  const adminPassword = crypto.randomBytes(9).toString("base64").replace(/[^A-Za-z0-9]/g, "") + "a7";
  const env = example
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`)
    .replace(/^ADMIN_PASSWORD=.*$/m, `ADMIN_PASSWORD=${adminPassword}`)
    .replace(/^CLIENT_ORIGIN=.*$/m, `CLIENT_ORIGIN=${origins}`);
  fs.writeFileSync(envPath, env);
  say("Created backend/.env (new secret, both local websites allowed).");
  say(`  -> Admin password for the first start: ${adminPassword}   (also in backend/.env; set ADMIN_USERNAME there too)`);
  say("  -> Never share backend/.env or a screenshot of it.");
  say("  -> Open it and paste your Supabase address into DATABASE_URL (Supabase -> Connect -> Session pooler).");
} else {
  let env = fs.readFileSync(envPath, "utf8");
  const m = env.match(/^CLIENT_ORIGIN=(.*)$/m);
  const have = (m ? m[1] : "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  const missing = origins.split(",").filter((o) => !have.includes(o));
  if (missing.length) {
    const merged = [...have, ...missing].join(",");
    env = m ? env.replace(/^CLIENT_ORIGIN=.*$/m, `CLIENT_ORIGIN=${merged}`) : `${env.trimEnd()}\nCLIENT_ORIGIN=${merged}\n`;
    fs.writeFileSync(envPath, env);
    say(`Updated backend/.env: CLIENT_ORIGIN now also allows ${missing.join(", ")}`);
  } else {
    say("backend/.env already allows both local websites.");
  }
}

// ---- local API address for the two websites ----
for (const dir of ["frontend", "student-portal"]) {
  fs.writeFileSync(path.join(root, dir, ".env.development.local"), "# Local development only (created by npm run setup)\nVITE_API_URL=http://localhost:5000/api\n");
  say(`Wrote ${dir}/.env.development.local (calls http://localhost:5000/api)`);
}

// ---- packages ----
for (const dir of ["backend", "frontend", "student-portal"]) {
  say(`\nInstalling packages in ${dir} ...`);
  const r = spawnSync(npm, ["install", "--no-audit", "--no-fund"], { cwd: path.join(root, dir), stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) {
    console.error(`\nnpm install failed in ${dir}. Fix the error above and run "npm run setup" again.`);
    process.exit(1);
  }
}
say("\nSetup finished.  Next:  1) put your Supabase address in backend/.env (DATABASE_URL, see README: Set up your Supabase database)\n                      2) npm start      (then, any time:  npm run check)");
