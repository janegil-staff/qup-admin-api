// test/unit/parsing.test.js
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { siteForHost } from "../../src/config/sites.js";
import { cleanPath, sourceOf } from "../../src/controllers/collectController.js";
import { addDays, dayOf, daysBetween, startOfDay } from "../../src/lib/dates.js";
import { browserName, deviceType, isBot, osName } from "../../src/lib/userAgent.js";
import { UA } from "../helpers/api.js";

describe("sites", () => {
  test("hosts map to sites; others are ignored", () => {
    assert.equal(siteForHost("www.qupda.com").id, "qupda");
    assert.equal(siteForHost("SPACE.qupda.com").id, "space");
    assert.equal(siteForHost("quppulse.com").id, "pulse");
    assert.equal(siteForHost("dating.qupda.com").id, "dating");
    assert.equal(siteForHost("localhost"), null);
    assert.equal(siteForHost("qup-space-81lj.vercel.app"), null);
  });
});

describe("paths and sources", () => {
  test("paths lose trailing slashes, query strings stay out", () => {
    assert.equal(cleanPath("/pricing/"), "/pricing");
    assert.equal(cleanPath("/"), "/");
    assert.equal(cleanPath("//a//b/"), "/a/b");
    assert.equal(cleanPath("/caf%C3%A9"), "/café");
  });
  test("IDs in paths become :id, so they count as one page and aren't stored", () => {
    assert.equal(cleanPath("/matches/6b254c552329875099c15a15"), "/matches/:id");
    assert.equal(cleanPath("/u/3F2504E0-4F89-11D3-9A0C-0305E82C3301/edit/"), "/u/:id/edit");
    assert.equal(cleanPath("/orders/12345678"), "/orders/:id");
    assert.equal(cleanPath("/2026"), "/2026"); // a year or short number stays
    assert.equal(cleanPath("/blog/my-post"), "/blog/my-post");
  });
  test("source is utm_source, else the referring site, never the site itself", () => {
    const site = siteForHost("space.qupda.com");
    assert.equal(sourceOf(new URL("https://space.qupda.com/?utm_source=LinkedIn"), "https://google.com/", site), "linkedin");
    assert.equal(sourceOf(new URL("https://space.qupda.com/"), "https://www.google.com/search?q=x", site), "google.com");
    assert.equal(sourceOf(new URL("https://space.qupda.com/b"), "https://space.qupda.com/a", site), null);
    assert.equal(sourceOf(new URL("https://space.qupda.com/"), "", site), null);
    assert.equal(sourceOf(new URL("https://space.qupda.com/"), "not a url", site), null);
  });
});

describe("user agents", () => {
  test("devices", () => {
    assert.equal(deviceType(UA.iphone), "mobile");
    assert.equal(deviceType(UA.android), "mobile");
    assert.equal(deviceType(UA.chromeMac), "desktop");
    assert.equal(deviceType(UA.chromeMac, true), "tablet"); // iPadOS says it's a Mac
  });
  test("browsers and systems", () => {
    assert.equal(browserName(UA.chromeMac), "Chrome");
    assert.equal(browserName(UA.iphone), "Safari");
    assert.equal(osName(UA.iphone), "iOS");
    assert.equal(osName(UA.chromeMac), "macOS");
    assert.equal(osName(UA.android), "Android");
  });
  test("bots", () => {
    assert.equal(isBot(UA.googlebot), true);
    assert.equal(isBot("curl/8.4.0"), true);
    assert.equal(isBot(""), true);
    assert.equal(isBot(UA.iphone), false);
  });
});

describe("days in Oslo time", () => {
  test("a winter day starts at 23:00 UTC the day before", () => {
    assert.equal(startOfDay("2026-12-16", "Europe/Oslo").toISOString(), "2026-12-15T23:00:00.000Z");
  });
  test("a summer day starts at 22:00 UTC", () => {
    assert.equal(startOfDay("2026-07-01", "Europe/Oslo").toISOString(), "2026-06-30T22:00:00.000Z");
  });
  test("the day the clocks change", () => {
    assert.equal(startOfDay("2026-03-29", "Europe/Oslo").toISOString(), "2026-03-28T23:00:00.000Z");
    assert.equal(startOfDay("2026-03-30", "Europe/Oslo").toISOString(), "2026-03-29T22:00:00.000Z");
  });
  test("helpers", () => {
    assert.equal(dayOf(new Date("2026-12-15T23:30:00Z"), "Europe/Oslo"), "2026-12-16");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.deepEqual(daysBetween("2026-02-27", "2026-03-01"), ["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});
