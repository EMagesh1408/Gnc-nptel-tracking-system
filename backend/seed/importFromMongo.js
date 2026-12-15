// One-time move of your OLD MongoDB data into the new Supabase database.
//
//   1. Put BOTH addresses in backend/.env (or in the terminal):
//        MONGO_URI=<the old MongoDB address you used before>
//        DATABASE_URL=<the Supabase Session pooler address>
//   2. Install the MongoDB reader once (it is not part of the project any more):
//        npm install --no-save mongodb
//   3. Run:   npm run import-from-mongo
//
// Nothing is changed or deleted in MongoDB. You can run it again safely: rows that were already copied are skipped.
require("dotenv").config();
const connectDB = require("../config/db");
const { tx, close } = require("../db/pool");
const { importData } = require("../utils/mongoImport");

const COLLECTIONS = ["users", "sessions", "programmes", "courses", "students", "certificatefiles", "auditlogs"];

const run = async () => {
  let mongodb;
  try {
    mongodb = require("mongodb");
  } catch {
    console.error('The MongoDB reader is not installed. Run this once, then try again:\n\n  npm install --no-save mongodb\n');
    process.exit(1);
  }
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is missing. Put your OLD MongoDB address in backend/.env as MONGO_URI=... and try again.");
    process.exit(1);
  }

  console.log("Reading the old MongoDB database ...");
  const client = new mongodb.MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
  await client.connect();
  const mdb = client.db();
  const docs = {};
  for (const name of COLLECTIONS) {
    docs[name] = await mdb.collection(name).find({}).toArray();
    console.log(`  ${name}: ${docs[name].length}`);
  }
  await client.close();

  console.log("\nCopying into Supabase ...");
  await connectDB(); // also creates the tables
  const { report, warnings } = await tx((db) => importData(docs, db));
  await close();

  console.log("\nDone:");
  for (const [k, v] of Object.entries(report)) console.log(`  ${k.padEnd(15)} copied ${String(v.copied).padStart(5)}   already there / skipped ${v.alreadyThere}`);
  if (warnings.length) {
    console.log(`\n${warnings.length} item(s) need a look:`);
    warnings.slice(0, 50).forEach((w) => console.log("  - " + w));
    if (warnings.length > 50) console.log(`  ... and ${warnings.length - 50} more`);
  }
  console.log("\nNext: start the backend (npm start) and sign in with your existing username and password.");
  process.exit(0);
};

run().catch((err) => {
  console.error("Import failed:", err.message);
  process.exit(1);
});
