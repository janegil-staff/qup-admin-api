// src/lib/visitor.js
// Anonymous daily visitor id: sha256(daily salt + site + IP + user agent).
// The same person gets a new id tomorrow, and the salt is deleted after two days,
// so nobody can be followed over time or traced back. No cookies are needed.
import { randomBytes } from "node:crypto";
import { sha256 } from "./crypto.js";
import { DailySalt } from "../models/DailySalt.js";

const cache = new Map(); // day → salt

export async function saltFor(day) {
  if (cache.has(day)) return cache.get(day);
  const doc = await DailySalt.findOneAndUpdate(
    { day },
    { $setOnInsert: { day, salt: randomBytes(32).toString("hex") } },
    { upsert: true, returnDocument: "after" }
  );
  cache.clear(); // only today's salt is ever needed
  cache.set(day, doc.salt);
  return doc.salt;
}

export async function visitorId({ site, ip, ua, now = new Date() }) {
  const day = now.toISOString().slice(0, 10);
  return sha256(`${await saltFor(day)}|${site}|${ip}|${ua}`).slice(0, 20);
}

/** For tests. */
export function clearSaltCache() {
  cache.clear();
}
