// test/integration/packages.test.js
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";
import { syncPackages } from "../../src/lib/packageSync.js";
import { PackageDay } from "../../src/models/PackageDay.js";
import { PackageInfo } from "../../src/models/PackageInfo.js";

let t, api;
before(async () => (t = await startApi()));
after(() => t?.stop());
beforeEach(async () => {
  await t.reset();
  api = await t.as(await t.admin());
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** Pretends to be npm and crates.io. `fail` = package names that answer 500. */
function fakeRegistries({ fail = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const name = decodeURIComponent(url.split("/").filter(Boolean).at(url.includes("/downloads") && url.includes("crates.io") ? -2 : -1));
    if (fail.some((f) => url.includes(`/${f}`))) return json({ error: "boom" }, 500);
    if (url.startsWith("https://registry.npmjs.org/")) return json({ version: "1.0.0", description: "desc", repository: "janegil-staff/x" });
    if (url.startsWith("https://api.npmjs.org/")) {
      return json({ downloads: [{ day: "2026-12-14", downloads: 0 }, { day: "2026-12-15", downloads: 7 }, { day: "2026-12-16", downloads: 3 }] });
    }
    if (url.endsWith("/downloads")) return json({ version_downloads: [{ version: 1, downloads: 2, date: "2026-12-15" }], meta: { extra_downloads: [] } });
    if (url.includes("crates.io")) return json({ crate: { name, max_stable_version: "0.5.0", downloads: 42, repository: "https://github.com/janegil-staff/x" } });
    return json({}, 404);
  };
  return { fetchImpl, calls };
}

const PKGS = [
  { registry: "npm", name: "slotwise" },
  { registry: "crates", name: "localecheck" },
];
const now = new Date("2026-12-16T12:00:00Z");

describe("package sync", () => {
  test("stores daily downloads and info; a second sync updates instead of duplicating", async () => {
    const { fetchImpl, calls } = fakeRegistries();
    const first = await syncPackages({ packages: PKGS, fetchImpl, now });
    assert.ok(first.results.every((r) => r.ok));
    assert.equal(await PackageDay.countDocuments({ name: "slotwise" }), 2); // the 0 day isn't stored
    assert.ok(calls.some((u) => u.startsWith("https://api.npmjs.org/downloads/range/2025-06-25:2026-12-16/slotwise")));

    calls.length = 0;
    await syncPackages({ packages: PKGS, fetchImpl, now });
    assert.equal(await PackageDay.countDocuments({ name: "slotwise" }), 2);
    // only re-fetches from a few days before the last stored day
    assert.ok(calls.some((u) => u.includes("/range/2026-12-13:2026-12-16/slotwise")));

    const info = await PackageInfo.findOne({ registry: "crates", name: "localecheck" }).lean();
    assert.equal(info.version, "0.5.0");
    assert.equal(info.total, 42);
    assert.equal(info.error, null);
  });

  test("one failing package doesn't stop the others and keeps its old numbers", async () => {
    await syncPackages({ packages: PKGS, fetchImpl: fakeRegistries().fetchImpl, now });
    const { results } = await syncPackages({ packages: PKGS, fetchImpl: fakeRegistries({ fail: ["slotwise"] }).fetchImpl, now });
    assert.deepEqual(results.map((r) => r.ok), [false, true]);
    assert.equal(await PackageDay.countDocuments({ name: "slotwise" }), 2);
    const info = await PackageInfo.findOne({ name: "slotwise" }).lean();
    assert.match(info.error, /500/);
    assert.ok(info.syncedAt); // from the first, successful sync
  });
});

describe("GET /api/packages/stats", () => {
  test("needs a signed-in admin", async () => {
    await t.request().get("/api/packages/stats").expect(401);
  });

  test("every configured package, with zeros before anything is synced", async () => {
    const { body } = await api.get("/api/packages/stats?from=2026-12-14&to=2026-12-16").expect(200);
    assert.ok(body.packages.length >= 2);
    assert.ok(body.packages.every((p) => p.downloads === 0 && p.series.length === 3));
    assert.equal(body.syncedAt, null);
  });

  test("numbers for the period", async () => {
    await PackageDay.insertMany([
      { registry: "npm", name: "slotwise", day: "2026-12-12", downloads: 4 },
      { registry: "npm", name: "slotwise", day: "2026-12-15", downloads: 7 },
      { registry: "npm", name: "slotwise", day: "2026-12-16", downloads: 3 },
      { registry: "npm", name: "not-configured", day: "2026-12-15", downloads: 999 },
    ]);
    const { body } = await api.get("/api/packages/stats?from=2026-12-14&to=2026-12-16").expect(200);
    const slot = body.packages.find((p) => p.id === "npm:slotwise");
    assert.equal(slot.downloads, 10);
    assert.equal(slot.previous, 4);
    assert.deepEqual(slot.series, [0, 7, 3]);
    assert.equal(slot.allTime, 14);
    assert.equal(body.totals.downloads, 10); // the unconfigured package is left out
  });

  test("bad periods", async () => {
    await api.get("/api/packages/stats?from=2026-12-16&to=2026-12-01").expect(400);
    await api.get("/api/packages/stats?from=2024-01-01&to=2026-12-16").expect(400);
    await api.get("/api/packages/stats?from=yesterday").expect(400);
  });
});

describe("POST /api/packages/sync", () => {
  test("needs a signed-in admin", async () => {
    await t.request().post("/api/packages/sync").send({}).expect(401);
  });
});
