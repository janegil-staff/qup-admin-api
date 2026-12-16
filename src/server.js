// src/server.js
import { createApp } from "./app.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { assertEnv, env } from "./config/env.js";
import { startPackageSync } from "./lib/packageSync.js";

assertEnv();
await connectDB(env.mongoUri);
console.log("MongoDB connected");

const server = createApp().listen(env.port, () => {
  console.log(`Qup admin API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

const stopPackageSync = startPackageSync({ hours: env.packageSyncHours });

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  stopPackageSync();
  server.close(async () => {
    await disconnectDB();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
