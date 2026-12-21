import { MongoClient } from "mongodb";
import dns from "node:dns";
import dotenv from "dotenv";

dotenv.config();

// Bypass ISP DNS blocks for MongoDB Atlas SRV records
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const uri = process.env.MONGODB_URI;
const dbName = process.env.DB_NAME || "spendpulse";

if (!uri) {
  throw new Error("MONGODB_URI is missing in .env");
}

const client = new MongoClient(uri);
let dbInstance = null;

export async function connectDB() {
  if (!dbInstance) {
    await client.connect();
    dbInstance = client.db(dbName);
    console.log(`Connected to MongoDB Atlas: ${dbName}`);
  }
  return dbInstance;
}

export async function closeDB() {
  await client.close();
  dbInstance = null;
}