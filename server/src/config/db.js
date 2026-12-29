import mongoose from "mongoose";
import { env } from "./env.js";

export async function connectDB(uri = env.MONGO_URI) {
  mongoose.set("strictQuery", true);
  const conn = await mongoose.connect(uri);
  console.log(`MongoDB connected: host=${conn.connection.host} db=${conn.connection.name}`);
  return conn;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
    console.log("MongoDB disconnected");
  }
}
