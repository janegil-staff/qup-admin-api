// test/helpers/api.js
// A real MongoDB (in memory) and the real Express app for integration tests.
//
//   const t = await startApi();       in before()
//   await t.reset();                  in beforeEach() — empties every collection
//   const api = await t.as(await t.admin());
//   await api.get("/api/stats/summary").expect(200);
//   await t.stop();                   in after()
import "./env.js";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { clearSaltCache } from "../../src/lib/visitor.js";
import { SESSION_COOKIE, signSession } from "../../src/lib/session.js";
import { Admin } from "../../src/models/Admin.js";

export const PASSWORD = "correct-horse-battery";
let counter = 0;

export async function startApi() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "qup-admin-test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  const app = createApp();
  const passwordHash = await bcrypt.hash(PASSWORD, 4);

  return {
    app,
    request: () => request(app),
    async reset() {
      clearSaltCache();
      await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
    },
    async stop() {
      await mongoose.disconnect();
      await mongod.stop();
    },
    admin(fields = {}) {
      const n = ++counter;
      return Admin.create({ name: `Admin ${n}`, email: `admin${n}@qupda.com`, passwordHash, ...fields });
    },
    /** A client signed in as `admin`. */
    async as(admin) {
      const cookie = `${SESSION_COOKIE}=${await signSession({ sub: String(admin._id), tv: admin.tokenVersion ?? 0 })}`;
      const call = (method) => (path) => request(app)[method](path).set("Cookie", cookie);
      return { get: call("get"), post: call("post") };
    },
  };
}

/** Sends a hit like t.js does (text/plain JSON). */
export function hit(t, body, { ua = UA.chromeMac, origin, ip = "203.0.113.7", country } = {}) {
  const req = t.request().post("/api/hit").set("Content-Type", "text/plain").set("User-Agent", ua).set("X-Forwarded-For", ip);
  if (origin) req.set("Origin", origin);
  if (country) req.set("X-Client-Country", country);
  return req.send(typeof body === "string" ? body : JSON.stringify(body));
}

export const UA = {
  chromeMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  googlebot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
};

/** The collect endpoint answers before it stores; wait for the write. */
export const settle = () => new Promise((r) => setTimeout(r, 60));
