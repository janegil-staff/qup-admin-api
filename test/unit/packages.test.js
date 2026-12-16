// test/unit/packages.test.js
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildPackageStats } from "../../src/controllers/packagesController.js";
import { cleanRepoUrl, fetchPackage, parseCratesDownloads, parseNpmRange, RegistryError } from "../../src/lib/registries.js";

describe("registry answers", () => {
  test("npm range keeps only days with downloads", () => {
    const body = { start: "2026-12-10", end: "2026-12-12", package: "slotwise", downloads: [{ downloads: 0, day: "2026-12-10" }, { downloads: 12, day: "2026-12-11" }, { downloads: 3, day: "2026-12-12" }] };
    assert.deepEqual(parseNpmRange(body), [{ day: "2026-12-11", downloads: 12 }, { day: "2026-12-12", downloads: 3 }]);
    assert.throws(() => parseNpmRange({ error: "package slotwise not found" }), RegistryError);
  });

  test("crates.io adds up versions per day, old versions included", () => {
    const body = {
      version_downloads: [
        { version: 2, downloads: 3, date: "2026-12-13" },
        { version: 1, downloads: 2, date: "2026-12-13" },
        { version: 1, downloads: 1, date: "2026-12-12" },
        { version: 1, downloads: 0, date: "2026-12-11" },
      ],
      meta: { extra_downloads: [{ date: "2026-12-12", downloads: 4 }] },
    };
    assert.deepEqual(parseCratesDownloads(body), [{ day: "2026-12-12", downloads: 5 }, { day: "2026-12-13", downloads: 5 }]);
  });

  test("repository urls", () => {
    assert.equal(cleanRepoUrl({ type: "git", url: "git+https://github.com/janegil-staff/slotwise.git" }), "https://github.com/janegil-staff/slotwise");
    assert.equal(cleanRepoUrl("git@github.com:janegil-staff/tickstep.git"), "https://github.com/janegil-staff/tickstep");
    assert.equal(cleanRepoUrl("janegil-staff/fairroster"), "https://github.com/janegil-staff/fairroster");
    assert.equal(cleanRepoUrl(undefined), null);
    assert.equal(cleanRepoUrl("javascript:alert(1)"), null);
  });

  test("fetchPackage asks the right urls and sends a User-Agent", async () => {
    const calls = [];
    const fakeFetch = async (url, opts) => {
      calls.push({ url, ua: opts.headers["User-Agent"] });
      const body = url.includes("/latest")
        ? { version: "0.2.3", description: "Slots", repository: { url: "git+https://github.com/janegil-staff/slotwise.git" } }
        : { downloads: [{ day: "2026-12-15", downloads: 9 }] };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const p = await fetchPackage({ registry: "npm", name: "slotwise" }, { from: "2026-12-01", to: "2026-12-16", fetchImpl: fakeFetch });
    assert.deepEqual(calls.map((c) => c.url).sort(), ["https://api.npmjs.org/downloads/range/2026-12-01:2026-12-16/slotwise", "https://registry.npmjs.org/slotwise/latest"]);
    assert.ok(calls.every((c) => c.ua.startsWith("qup-admin")));
    assert.equal(p.version, "0.2.3");
    assert.equal(p.repository, "https://github.com/janegil-staff/slotwise");
    assert.deepEqual(p.days, [{ day: "2026-12-15", downloads: 9 }]);
  });

  test("a 404 or a network failure becomes a RegistryError", async () => {
    const notFound = async () => new Response("{}", { status: 404 });
    await assert.rejects(fetchPackage({ registry: "crates", name: "nope" }, { fetchImpl: notFound }), RegistryError);
    const offline = async () => {
      throw new TypeError("fetch failed");
    };
    await assert.rejects(fetchPackage({ registry: "npm", name: "x" }, { from: "2026-12-01", to: "2026-12-02", fetchImpl: offline }), /Could not reach/);
  });
});

describe("package stats", () => {
  const packages = [
    { registry: "npm", name: "slotwise" },
    { registry: "crates", name: "localecheck" },
    { registry: "npm", name: "brandnew" },
  ];
  const rows = [
    // previous period (11–13 Dec)
    { registry: "npm", name: "slotwise", day: "2026-12-12", downloads: 10 },
    // period (14–16 Dec)
    { registry: "npm", name: "slotwise", day: "2026-12-14", downloads: 5 },
    { registry: "npm", name: "slotwise", day: "2026-12-15", downloads: 15 },
    { registry: "crates", name: "localecheck", day: "2026-12-15", downloads: 2 },
  ];
  const infos = [
    { registry: "npm", name: "slotwise", version: "0.2.3", total: null, syncedAt: new Date("2026-12-16T12:00:00Z") },
    { registry: "crates", name: "localecheck", version: "0.5.0", total: 40, syncedAt: new Date("2026-12-16T10:00:00Z") },
  ];
  const allTime = [
    { registry: "npm", name: "slotwise", downloads: 130, lastDay: "2026-12-15" },
    { registry: "crates", name: "localecheck", downloads: 8, lastDay: "2026-12-15" },
  ];
  const s = buildPackageStats({ packages, infos, rows, allTime, from: "2026-12-14", to: "2026-12-16" });

  test("period, previous period and change", () => {
    const slot = s.packages[0];
    assert.deepEqual(s.period, { from: "2026-12-14", to: "2026-12-16", days: 3, previousFrom: "2026-12-11" });
    assert.equal(slot.downloads, 20);
    assert.equal(slot.previous, 10);
    assert.equal(slot.change, 1);
    assert.deepEqual(slot.series, [5, 15, 0]);
    assert.equal(slot.url, "https://www.npmjs.com/package/slotwise");
  });

  test("all time: crates.io's own total, npm's stored sum, 0 for a package never synced", () => {
    assert.deepEqual(s.packages.map((p) => p.allTime), [130, 40, 0]);
    assert.equal(s.packages[1].registryName, "crates.io");
    assert.equal(s.packages[2].change, null);
  });

  test("totals, combined series and the stalest sync", () => {
    assert.equal(s.totals.downloads, 22);
    assert.equal(s.totals.previous, 10);
    assert.equal(s.totals.allTime, 170);
    assert.deepEqual(s.series.map((d) => d.downloads), [5, 17, 0]);
    assert.equal(s.syncedAt.toISOString(), "2026-12-16T10:00:00.000Z");
  });
});
