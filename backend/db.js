import dns from "node:dns";
import mongoose from "mongoose";

// Fix local Windows ISP SRV lookup refusals for MongoDB Atlas
dns.setServers(["8.8.8.8", "1.1.1.1"]);

let cached = false;

export async function connectDB() {
  if (cached && mongoose.connection.readyState === 1) return;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is missing in backend .env");

  await mongoose.connect(uri, { dbName: "twiggy" });
  cached = true;
  console.log("MongoDB Atlas connected");
}
