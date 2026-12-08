const mongoose = require("mongoose");

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
    console.log(`MongoDB connected: ${conn.connection.host}`);
  } catch (err) {
    console.error(`MongoDB connection error: ${err.message}`);
    console.error("\n  The backend cannot start without MongoDB. Fix one of these, then run again:");
    console.error("   1. Local MongoDB: install and start it (Windows: Services -> MongoDB Server -> Start).");
    console.error("   2. MongoDB Atlas: put your connection string in MONGO_URI inside backend/.env");
    console.error("      (and allow your IP address in Atlas -> Network Access).\n");
    process.exit(1);
  }
};

module.exports = connectDB;
