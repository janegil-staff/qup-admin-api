// test/integration/auth.test.js
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import request from "supertest";
import { PASSWORD, startApi } from "../helpers/api.js";
import { Admin } from "../../src/models/Admin.js";

let t;
before(async () => (t = await startApi()));
after(() => t?.stop());
beforeEach(() => t.reset());

const login = (agent, body) => agent.post("/api/auth/login").send(body);

test("signs in with email and password, and signs out", async () => {
  await t.admin({ email: "jan@qupda.com", name: "Jan" });
  const agent = request.agent(t.app);
  const res = await login(agent, { email: " JAN@qupda.com", password: PASSWORD }).expect(200);
  assert.equal(res.body.admin.name, "Jan");
  await agent.get("/api/auth/me").expect(200);
  await agent.get("/api/stats/live").expect(200);
  await agent.post("/api/auth/logout").expect(200);
  await agent.get("/api/auth/me").expect(401);
});

test("wrong password and unknown email give the same answer", async () => {
  await t.admin({ email: "jan@qupda.com" });
  const a = await login(t.request(), { email: "jan@qupda.com", password: "wrong-password" }).expect(401);
  const b = await login(t.request(), { email: "nobody@qupda.com", password: PASSWORD }).expect(401);
  assert.equal(a.body.error, b.body.error);
});

test("locks after 5 wrong passwords", async () => {
  await t.admin({ email: "jan@qupda.com" });
  for (let i = 0; i < 5; i++) await login(t.request(), { email: "jan@qupda.com", password: "wrong-password" }).expect(401);
  await login(t.request(), { email: "jan@qupda.com", password: PASSWORD }).expect(423);
});

test("a new password (admin:create --reset) ends old sessions", async () => {
  const admin = await t.admin();
  const api = await t.as(admin);
  await api.get("/api/auth/me").expect(200);
  await Admin.updateOne({ _id: admin._id }, { $inc: { tokenVersion: 1 } });
  await api.get("/api/auth/me").expect(401);
});

test("sign-in from another website is blocked", async () => {
  await t.admin({ email: "jan@qupda.com" });
  const res = await t.request().post("/api/auth/login").set("Origin", "https://evil.example").send({ email: "jan@qupda.com", password: PASSWORD });
  assert.equal(res.status, 403);
});

test("sign-in attempts are rate limited", async () => {
  process.env.TEST_RATE_LIMITS = "1";
  try {
    const statuses = [];
    for (let i = 0; i < 21; i++) statuses.push((await login(t.request(), { email: `x${i}@qupda.com`, password: "x" })).status);
    assert.equal(statuses.at(-1), 429);
  } finally {
    delete process.env.TEST_RATE_LIMITS;
  }
});
