// Tells you what is wrong, in plain words:  node scripts/check.js   (or: npm run check)
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const API = process.env.API || "http://localhost:5000";
let bad = 0;
const ok = (m) => console.log(`  OK    ${m}`);
const no = (m, fix) => { bad++; console.log(`  FAIL  ${m}\n        -> ${fix}`); };

const read = (f) => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return null; } };
const val = (txt, key) => (txt && (txt.match(new RegExp(`^${key}=(.*)$`, "m")) || [])[1] || "").trim();

(async () => {
  console.log("\nFiles");
  const env = read("backend/.env");
  if (!env) no("backend/.env is missing", "run: npm run setup");
  else {
    ok("backend/.env exists");
    const origins = val(env, "CLIENT_ORIGIN").split(",").map((s) => s.trim().replace(/\/$/, ""));
    for (const o of ["http://localhost:5173", "http://localhost:5174"]) origins.includes(o) ? ok(`CLIENT_ORIGIN allows ${o}`) : no(`CLIENT_ORIGIN does not allow ${o}`, "run: npm run setup, then restart the backend");
    const dbUrl = val(env, "DATABASE_URL");
    if (!dbUrl || /YOUR[-_]PASSWORD|YOUR[-_]PROJECT[-_]REF|YOUR[-_]REGION|\[YOUR-PASSWORD\]/i.test(dbUrl)) no("DATABASE_URL in backend/.env is not set", "Supabase -> Connect -> Connection string -> Session pooler: copy it into backend/.env and put your database password in it");
    else ok("DATABASE_URL is set");
    if (val(env, "JWT_SECRET").length < 32) no("JWT_SECRET is missing or too short", "run: npm run setup (on a copy without .env) or paste a 48+ character random string");
  }
  for (const d of ["backend", "frontend", "student-portal"]) fs.existsSync(path.join(root, d, "node_modules")) ? ok(`${d}: packages installed`) : no(`${d}: packages are not installed`, "run: npm run setup");
  for (const d of ["frontend", "student-portal"]) {
    const dev = read(`${d}/.env.development.local`);
    if (!dev) no(`${d}/.env.development.local is missing, so ${d} may call another server`, "run: npm run setup");
    else ok(`${d} calls ${val(dev, "VITE_API_URL")}`);
  }

  console.log("\nBackend at " + API);
  let health;
  try {
    const r = await fetch(`${API}/api/health`);
    const text = await r.text();
    try { health = JSON.parse(text); } catch { health = null; }
    if (!health || !health.status) no(`Something answered on ${API} but it is NOT the NPTEL backend (status ${r.status})`, "close the other program using port 5000, or change PORT in backend/.env and VITE_API_URL to match, then run npm start");
    else if (health.database !== "connected") no("The backend is running but the database is not connected", "check DATABASE_URL in backend/.env (Supabase Session pooler address) and that the Supabase project is not paused");
    else ok("backend is running and connected to the database");
  } catch {
    no(`Nothing answers on ${API}`, "start it: npm start   (read the [backend] lines for errors such as a wrong DATABASE_URL)");
  }

  if (health && health.status) {
    const who = await (await fetch(`${API}/`)).json().catch(() => ({}));
    who.app === "nptel-backend" ? ok(`backend version ${who.version}, student portal ${who.portal ? "ready" : "MISSING (old backend)"}`) : no("This backend is an OLD version (no student portal)", "stop it and start the backend from the NEW folder");
    for (const o of ["http://localhost:5173", "http://localhost:5174"]) {
      const r = await fetch(`${API}/api/health`, { headers: { Origin: o } });
      r.headers.get("access-control-allow-origin") === o ? ok(`browser calls from ${o} are allowed`) : no(`browser calls from ${o} are BLOCKED`, "add it to CLIENT_ORIGIN in backend/.env and restart the backend");
    }
    const p = await fetch(`${API}/api/portal/lookup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ registerNumber: "CHECK", name: "check" }) });
    const pj = await p.json().catch(() => ({}));
    p.status === 404 && pj.message && /could not find a student/i.test(pj.message) ? ok("student portal route works") : no(`student portal route answered ${p.status}`, "the backend is not the new version");
  }

  console.log(bad ? `\n${bad} problem(s) found. Fix them in order, then run npm run check again.\n` : "\nEverything looks right. Open http://localhost:5173 and http://localhost:5174\n");
  process.exit(bad ? 1 : 0);
})();
