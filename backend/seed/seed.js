// Creates the tables in your Supabase database and makes sure the administrator login exists.
// Run with:  npm run seed   (or  npm run db:setup)
//
// The admin username/password come from backend/.env (ADMIN_USERNAME / ADMIN_PASSWORD). If no
// password is set, a random one is generated and printed ONCE below. Nothing else is created:
// Staff and HOD logins are made by the admin from the Accounts tab, student data is not touched.
require("dotenv").config();
const connectDB = require("../config/db");
const { runStartup } = require("../utils/bootstrap");
const { close } = require("../db/pool");

const run = async () => {
  await connectDB();
  await runStartup();
  await close();
  console.log("Database is ready.");
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
