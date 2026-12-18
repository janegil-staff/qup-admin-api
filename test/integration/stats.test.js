// test/integration/stats.test.js
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { startApi } from "../helpers/api.js";
import { Hit } from "../../src/models/Hit.js";
import { LiveVisitor } from "../../src/models/LiveVisitor.js";

let t, api;
before(async () => (t = await startApi()));
after(() => t?.stop());
beforeEach(async () => {
  await t.reset();
  api = await t.as(await t.admin());
});

const view = (site, ts, visitor, extra = {}) => ({ site, type: "pageview", path: "/", device: "desktop", visitor, ts: new Date(ts), ...extra });
const click = (site, ts, visitor, name = "app_store_click") => ({ site, type: "event", name, path: "/", device: "mobile", visitor, ts: new Date(ts) });
const range = "from=2026-12-14&to=2026-12-16&tz=Europe/Oslo";

async function seed() {
  await Hit.insertMany([
    // 14 Dec: two visitors on space, one with two pages
    view("space", "2026-12-14T09:00:00Z", "a", { path: "/", source: "google.com", country: "NO" }),
    view("space", "2026-12-14T09:01:00Z", "a", { path: "/features", source: null, country: "NO" }),
    view("space", "2026-12-14T12:00:00Z", "b", { path: "/", source: "linkedin", country: "SE", device: "mobile", browser: "Safari", os: "iOS" }),
    // 15 Dec 23:30 UTC = 16 Dec 00:30 in Oslo
    view("asi", "2026-12-15T23:30:00Z", "c", { path: "/", source: "google.com", country: "NO" }),
    view("recover", "2026-12-16T10:00:00Z", "d", { path: "/download", country: "DK" }),
    click("recover", "2026-12-16T10:01:00Z", "d"),
    click("recover", "2026-12-16T10:02:00Z", "d", "play_store_click"),
    click("recover", "2026-12-16T10:03:00Z", "d", "newsletter_signup"),
    // before the period (previous 3 days: 11–13 Dec)
    view("space", "2026-12-12T10:00:00Z", "e"),
    view("space", "2026-12-12T10:05:00Z", "e"),
    // after the period
    view("space", "2026-12-17T10:00:00Z", "f"),
  ]);
}

describe("summary", () => {
  test("needs a signed-in admin", async () => {
    await t.request().get(`/api/stats/summary?${range}`).expect(401);
  });

  test("totals, comparison and the previous period", async () => {
    await seed();
    const { body } = await api.get(`/api/stats/summary?${range}`).expect(200);
    assert.deepEqual(body.period, { from: "2026-12-14", to: "2026-12-16", days: 3, tz: "Europe/Oslo", granularity: "day", previousFrom: "2026-12-11" });
    assert.equal(body.totals.pageviews, 5);
    assert.equal(body.totals.visitors, 4);
    assert.equal(body.totals.storeClicks, 2); // not the newsletter event
    assert.equal(body.totals.pagesPerVisitor, 5 / 4);
    assert.equal(body.previous.pageviews, 2);
    assert.equal(body.previous.visitors, 1);
    assert.equal(body.change.visitors, 3);
  });

  test("a day per bucket in Oslo time, with zeros and every site", async () => {
    await seed();
    const { body } = await api.get(`/api/stats/summary?${range}`).expect(200);
    assert.deepEqual(body.series.map((s) => s.bucket), ["2026-12-14", "2026-12-15", "2026-12-16"]);
    assert.deepEqual(body.series.map((s) => s.visitors), [2, 0, 2]); // asi's late-night visit lands on the 16th
    assert.equal(body.series[2].bySite.asi.visitors, 1);
    assert.equal(body.series[2].bySite.recover.pageviews, 1);
    assert.deepEqual(Object.keys(body.series[0].bySite), ["qupda", "space", "asi", "recover", "pulse", "dating"]);
  });

  test("breakdowns", async () => {
    await seed();
    const { body } = await api.get(`/api/stats/summary?${range}`).expect(200);
    assert.deepEqual(body.bySite.map((s) => [s.site, s.visitors, s.pageviews, s.storeClicks]), [
      ["qupda", 0, 0, 0], ["space", 2, 3, 0], ["asi", 1, 1, 0], ["recover", 1, 1, 2], ["pulse", 0, 0, 0], ["dating", 0, 0, 0],
    ]);
    assert.deepEqual(body.pages[0], { site: "space", path: "/", pageviews: 2, visitors: 2 });
    assert.deepEqual(body.sources, [{ key: "google.com", visitors: 2 }, { key: "linkedin", visitors: 1 }]);
    assert.deepEqual(body.countries[0], { key: "NO", visitors: 2 });
    assert.deepEqual(body.devices, [{ key: "desktop", visitors: 3 }, { key: "mobile", visitors: 1 }]);
    assert.equal(body.events.find((e) => e.name === "play_store_click").count, 1);
  });

  test("one site only", async () => {
    await seed();
    const { body } = await api.get(`/api/stats/summary?site=space&${range}`).expect(200);
    assert.equal(body.totals.pageviews, 3);
    assert.deepEqual(body.bySite.map((s) => s.site), ["space"]);
    assert.deepEqual(Object.keys(body.series[0].bySite), ["space"]);
  });

  test("a single day is shown per hour", async () => {
    await seed();
    const { body } = await api.get("/api/stats/summary?from=2026-12-14&to=2026-12-14").expect(200);
    assert.equal(body.period.granularity, "hour");
    assert.equal(body.series.length, 24);
    assert.equal(body.series[10].pageviews, 2); // 09:00 UTC = 10:00 Oslo
  });

  test("bad input", async () => {
    await api.get("/api/stats/summary?from=2026-12-16&to=2026-12-01").expect(400);
    await api.get("/api/stats/summary?from=2024-01-01&to=2026-12-01").expect(400);
    await api.get("/api/stats/summary?tz=Mars/Base").expect(400);
    await api.get("/api/stats/summary?site=nope").expect(400);
  });
});

describe("live", () => {
  test("visitors seen in the last 5 minutes, per site and page", async () => {
    const now = Date.now();
    await LiveVisitor.insertMany([
      { site: "space", visitor: "a", path: "/", seenAt: new Date(now - 30_000) },
      { site: "space", visitor: "b", path: "/", seenAt: new Date(now - 60_000) },
      { site: "space", visitor: "c", path: "/features", seenAt: new Date(now - 90_000) },
      { site: "asi", visitor: "d", path: "/", seenAt: new Date(now - 10 * 60_000) }, // gone
    ]);
    const { body } = await api.get("/api/stats/live").expect(200);
    assert.equal(body.total, 3);
    const space = body.bySite.find((s) => s.site === "space");
    assert.equal(space.visitors, 3);
    assert.deepEqual(space.pages[0], { path: "/", visitors: 2 });
    assert.equal(body.bySite.find((s) => s.site === "asi").visitors, 0);
  });

  test("needs a signed-in admin", async () => {
    await t.request().get("/api/stats/live").expect(401);
  });
});
