// test/integration/collect.test.js
// POST /api/hit: what's stored, what's ignored, and that nothing identifies a person.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { hit, settle, startApi, UA } from "../helpers/api.js";
import { visitorId } from "../../src/lib/visitor.js";
import { Hit } from "../../src/models/Hit.js";
import { LiveVisitor } from "../../src/models/LiveVisitor.js";

let t;
before(async () => (t = await startApi()));
after(() => t?.stop());
beforeEach(() => t.reset());

const pageview = (u, extra = {}) => ({ t: "pageview", u, r: "", ...extra });

describe("page views", () => {
  test("are stored for the site the page belongs to", async () => {
    await hit(t, pageview("https://space.qupda.com/features/?utm_medium=social&x=1#top", { r: "https://www.google.com/" }), {
      ua: UA.iphone,
      origin: "https://space.qupda.com",
      country: "no",
    }).expect(202);
    await settle();
    const [h] = await Hit.find().lean();
    assert.equal(h.site, "space");
    assert.equal(h.type, "pageview");
    assert.equal(h.path, "/features");
    assert.equal(h.source, "google.com");
    assert.equal(h.medium, "social");
    assert.equal(h.country, "NO");
    assert.equal(h.device, "mobile");
    assert.equal(h.browser, "Safari");
    assert.equal(h.os, "iOS");
    assert.match(h.visitor, /^[0-9a-f]{20}$/);
  });

  test("answer with a header that lets other sites' browsers accept it", async () => {
    const res = await hit(t, pageview("https://qupda.com/"), { origin: "https://qupda.com" }).expect(202);
    assert.equal(res.headers["cross-origin-resource-policy"], "cross-origin");
  });

  test("store no IP address, user agent or full address", async () => {
    await hit(t, pageview("https://qupda.com/?email=kari@example.com"), { ip: "198.51.100.23" });
    await settle();
    const doc = JSON.stringify(await Hit.findOne().lean());
    assert.ok(!doc.includes("198.51.100.23"));
    assert.ok(!doc.includes("Mozilla"));
    assert.ok(!doc.includes("kari@example.com"));
  });

  test("count the visitor as live", async () => {
    await hit(t, pageview("https://asi.qupda.com/"));
    await settle();
    const live = await LiveVisitor.find().lean();
    assert.equal(live.length, 1);
    assert.equal(live[0].site, "asi");
  });
});

describe("ignored traffic (still answered with 202)", () => {
  const cases = [
    ["unknown sites", () => hit(t, pageview("https://example.com/"))],
    ["localhost", () => hit(t, pageview("http://localhost:3000/"))],
    ["Vercel previews", () => hit(t, pageview("https://qup-space-81lj.vercel.app/"))],
    ["bots", () => hit(t, pageview("https://qupda.com/"), { ua: UA.googlebot })],
    ["automated browsers", () => hit(t, pageview("https://qupda.com/", { wd: true }))],
    ["broken JSON", () => hit(t, "{not json")],
    ["unknown types", () => hit(t, { t: "click", u: "https://qupda.com/" })],
    ["a page from another site than the sender", () => hit(t, pageview("https://qupda.com/"), { origin: "https://evil.example" })],
    ["events without a valid name", () => hit(t, { t: "event", u: "https://qupda.com/", n: "Bad Name!" })],
  ];
  for (const [name, send] of cases) {
    test(name, async () => {
      await send().expect(202);
      await settle();
      assert.equal(await Hit.countDocuments(), 0);
    });
  }
});

describe("visitor ids", () => {
  test("same person, same site, same day → same id; changes with IP, site and day", async () => {
    const now = new Date("2026-12-16T10:00:00Z");
    const a = await visitorId({ site: "space", ip: "1.1.1.1", ua: UA.iphone, now });
    assert.equal(await visitorId({ site: "space", ip: "1.1.1.1", ua: UA.iphone, now: new Date("2026-12-16T22:00:00Z") }), a);
    assert.notEqual(await visitorId({ site: "space", ip: "2.2.2.2", ua: UA.iphone, now }), a);
    assert.notEqual(await visitorId({ site: "asi", ip: "1.1.1.1", ua: UA.iphone, now }), a);
    assert.notEqual(await visitorId({ site: "space", ip: "1.1.1.1", ua: UA.iphone, now: new Date("2026-12-17T10:00:00Z") }), a);
  });

  test("two page views from one person count as one visitor", async () => {
    await hit(t, pageview("https://qupda.com/"));
    await hit(t, pageview("https://qupda.com/about"));
    await hit(t, pageview("https://qupda.com/"), { ip: "198.51.100.99" });
    await settle();
    assert.equal((await Hit.distinct("visitor")).length, 2);
  });
});

describe("events and pings", () => {
  test("App Store clicks are stored with their properties", async () => {
    await hit(t, { t: "event", u: "https://recover.qupda.com/", n: "app_store_click", p: { href: "https://apps.apple.com/app/id1" } });
    await settle();
    const [h] = await Hit.find().lean();
    assert.equal(h.type, "event");
    assert.equal(h.name, "app_store_click");
    assert.equal(h.site, "recover");
    assert.deepEqual(h.props, { href: "https://apps.apple.com/app/id1" });
  });

  test("pings keep a visitor live without counting a page view", async () => {
    await hit(t, { t: "ping", u: "https://pulse.qupda.com/feed" });
    await settle();
    assert.equal(await Hit.countDocuments(), 0);
    assert.equal((await LiveVisitor.findOne().lean()).path, "/feed");
  });
});

describe("behind the dashboard's proxy", () => {
  test("direct calls are refused when PROXY_SECRET is set, and the real IP comes from the proxy", async () => {
    const { env } = await import("../../src/config/env.js");
    env.proxySecret = "s".repeat(40);
    try {
      await hit(t, pageview("https://qupda.com/")).expect(403);
      const send = (ip) =>
        t.request().post("/api/hit").set("Content-Type", "text/plain").set("User-Agent", UA.iphone)
          .set("x-qup-proxy-secret", "s".repeat(40)).set("x-qup-client-ip", ip).send(JSON.stringify(pageview("https://qupda.com/")));
      await send("10.0.0.1").expect(202);
      await send("10.0.0.2").expect(202);
      await settle();
      assert.equal((await Hit.distinct("visitor")).length, 2);
    } finally {
      env.proxySecret = null;
    }
  });
});
