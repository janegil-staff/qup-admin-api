// src/middleware/security.js
import { timingSafeEqual } from "node:crypto";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { HttpError } from "../lib/HttpError.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const PROXY_SECRET_HEADER = "x-qup-proxy-secret";
const CLIENT_IP_HEADER = "x-qup-client-ip";

function secretMatches(value) {
  if (typeof value !== "string") return false;
  const a = Buffer.from(value);
  const b = Buffer.from(env.proxySecret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * When PROXY_SECRET is set (production), only requests forwarded by the qup-admin web app
 * (admin.qupda.com, which adds the secret and the visitor's real IP) are accepted.
 * Sets req.clientIp, used for rate limits and visitor ids.
 */
export function proxyGate(req, res, next) {
  if (!env.proxySecret) {
    req.clientIp = req.ip;
    return next();
  }
  if (req.path === "/health") return next();
  if (!secretMatches(req.get(PROXY_SECRET_HEADER))) {
    throw new HttpError(403, "Direct API access is not allowed", "PROXY_REQUIRED");
  }
  req.clientIp = req.get(CLIENT_IP_HEADER)?.split(",")[0].trim() || req.ip;
  next();
}

/**
 * CSRF defence for the dashboard: changes must come from the dashboard's own origin.
 * /hit is the exception — it's sent by the tracked sites on other domains.
 */
export function originCheck(req, res, next) {
  if (SAFE_METHODS.has(req.method) || req.path === "/hit") return next();
  const origin = req.get("origin");
  if (!origin || env.corsOrigins.includes(origin)) return next();
  throw new HttpError(403, "Cross-origin request blocked", "BAD_ORIGIN");
}

const keyGenerator = (req) => ipKeyGenerator(req.clientIp || req.ip || "unknown");
// Tests send many requests from one address; they turn limits on only to test them (TEST_RATE_LIMITS=1)
const skip = () => env.nodeEnv === "test" && process.env.TEST_RATE_LIMITS !== "1";
const limiter = (windowMs, limit, error) =>
  rateLimit({ windowMs, limit, keyGenerator, skip, standardHeaders: "draft-8", legacyHeaders: false, message: { error, code: "RATE_LIMITED" } });

export const authLimiter = limiter(15 * 60_000, 20, "Too many sign-in attempts. Try again in a few minutes.");
export const apiLimiter = limiter(60_000, 300, "Too many requests");
export const hitLimiter = limiter(60_000, 240, "Too many requests"); // per visitor IP
export const syncLimiter = limiter(15 * 60_000, 10, "Synced a lot just now. Try again in a few minutes."); // each sync calls npm and crates.io
