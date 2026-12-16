// src/config/env.js
const list = (v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProd: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT) || 4100,
  mongoUri: process.env.MONGODB_URI,
  // The dashboard's address, e.g. https://admin.qupda.com (browser calls that change data must come from here)
  corsOrigins: list(process.env.CORS_ORIGINS ?? "http://localhost:3000"),
  // Shared with the qup-admin web app. When set, only requests forwarded by it are accepted.
  proxySecret: process.env.PROXY_SECRET || null,
  trustProxy: process.env.TRUST_PROXY ?? "loopback, linklocal, uniquelocal",
  // How often npm / crates.io download numbers are fetched; 0 turns the schedule off
  packageSyncHours: process.env.PACKAGE_SYNC_HOURS === undefined ? 6 : Number(process.env.PACKAGE_SYNC_HOURS),
};

export function assertEnv() {
  const required = ["MONGODB_URI", "AUTH_SECRET"];
  if (env.isProd) required.push("PROXY_SECRET", "CORS_ORIGINS");
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  if (process.env.AUTH_SECRET.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  if (env.proxySecret && env.proxySecret.length < 32) throw new Error("PROXY_SECRET must be at least 32 characters");
}
