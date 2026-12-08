// Starts the backend (5000), the main website (5173) and the student portal (5174) together.
//   node scripts/start.js      (or: npm start)      Stop everything with Ctrl+C.
const path = require("path");
const { spawn } = require("child_process");

const root = path.join(__dirname, "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const apps = [
  { name: "backend ", dir: "backend", script: "start", color: "\x1b[36m" },
  { name: "website ", dir: "frontend", script: "dev", color: "\x1b[32m" },
  { name: "students", dir: "student-portal", script: "dev", color: "\x1b[35m" },
];
const children = [];

for (const a of apps) {
  const child = spawn(npm, ["run", a.script], { cwd: path.join(root, a.dir), shell: process.platform === "win32", env: { ...process.env, FORCE_COLOR: "1" } });
  children.push(child);
  const pipe = (stream) => {
    let buf = "";
    stream.on("data", (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) if (l.trim()) console.log(`${a.color}[${a.name}]\x1b[0m ${l}`);
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);
  child.on("exit", (code) => console.log(`${a.color}[${a.name}]\x1b[0m stopped${code ? ` (exit code ${code}: read the lines above)` : ""}`));
}

console.log("\nStarting... open:\n  Main website   http://localhost:5173\n  Student portal http://localhost:5174\n  Backend check  http://localhost:5000/api/health\n  (Ctrl+C stops everything)\n");
const stop = () => { children.forEach((c) => { try { c.kill(); } catch { /* already stopped */ } }); setTimeout(() => process.exit(0), 500); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
