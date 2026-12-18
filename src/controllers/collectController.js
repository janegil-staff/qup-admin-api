// src/controllers/collectController.js
// POST /api/hit — sent by t.js on the tracked sites with navigator.sendBeacon.
// Always answers 202 (the tracker ignores the answer); bad or unknown traffic is just not stored.
import { z } from "zod";
import { siteForHost } from "../config/sites.js";
import { browserName, deviceType, isBot, osName } from "../lib/userAgent.js";
import { visitorId } from "../lib/visitor.js";
import { Hit } from "../models/Hit.js";
import { LiveVisitor } from "../models/LiveVisitor.js";

const propValue = z.union([z.string().max(100), z.number(), z.boolean()]);
const hitSchema = z.object({
  t: z.enum(["pageview", "event", "ping"]),
  u: z.string().max(2000), // page address
  r: z.string().max(2000).optional().default(""), // document.referrer
  n: z.string().regex(/^[a-z0-9_]{1,60}$/).optional(), // event name
  p: z.record(z.string().max(40), propValue).optional(), // event properties
  tc: z.boolean().optional(), // touch screen
  wd: z.boolean().optional(), // navigator.webdriver (automated browser)
});

const clip = (s, n) => (s ? String(s).slice(0, n) : null);
const bareHost = (h) => String(h ?? "").toLowerCase().replace(/^www\./, "");

/** "/pricing/" → "/pricing"; query strings and #fragments are dropped. */
export function cleanPath(pathname) {
  const p = decodeURIComponent(pathname || "/").replace(/\/{2,}/g, "/");
  const trimmed = p.length > 1 ? p.replace(/\/$/, "") : p;
  // IDs in a path become ":id", so /matches/6b25…a15 and /matches/7c1d…b02 count as one page, and no chat or
  // profile ID is stored (Qup Dating's signed-in pages, for example)
  return trimmed
    .split("/")
    .map((part) => (ID_PART.test(part) ? ":id" : part))
    .join("/")
    .slice(0, 300);
}

/** A MongoDB ObjectId, a UUID, or a long number. */
const ID_PART = /^(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{6,})$/i;

/** Where the visit came from: a utm_source, else the referring site (not the site itself). */
export function sourceOf(url, referrer, site) {
  const utm = url.searchParams.get("utm_source");
  if (utm) return utm.toLowerCase().slice(0, 120);
  if (!referrer) return null;
  try {
    const host = bareHost(new URL(referrer).hostname);
    if (!host || site.hosts.some((h) => bareHost(h) === host)) return null;
    return host.slice(0, 120);
  } catch {
    return null;
  }
}

function parseBody(raw) {
  if (raw && typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function collect(req, res) {
  // Sent from the other sites: let their browsers accept the (empty) answer
  res.set("Cross-Origin-Resource-Policy", "cross-origin");
  res.status(202).end(); // answer at once; storing happens after

  const parsed = hitSchema.safeParse(parseBody(req.body));
  if (!parsed.success) return;
  const hit = parsed.data;
  const ua = req.get("user-agent") ?? "";
  if (isBot(ua) || hit.wd) return;

  let url;
  try {
    url = new URL(hit.u);
  } catch {
    return;
  }
  const site = siteForHost(url.hostname);
  if (!site) return; // localhost, previews, other people's sites

  // The browser sets Origin on beacons; it must be the page's own site
  const origin = req.get("origin");
  if (origin) {
    try {
      if (siteForHost(new URL(origin).hostname)?.id !== site.id) return;
    } catch {
      return;
    }
  }

  const now = new Date();
  const visitor = await visitorId({ site: site.id, ip: req.clientIp ?? req.ip ?? "", ua, now });
  const path = cleanPath(url.pathname);

  await LiveVisitor.updateOne(
    { site: site.id, visitor },
    { $set: { path, seenAt: now } },
    { upsert: true }
  );
  if (hit.t === "ping") return;
  if (hit.t === "event" && !hit.n) return;

  const country = String(req.get("x-client-country") ?? "").toUpperCase();
  await Hit.create({
    site: site.id,
    type: hit.t,
    name: hit.t === "event" ? hit.n : null,
    path,
    source: sourceOf(url, hit.r, site),
    medium: clip(url.searchParams.get("utm_medium")?.toLowerCase(), 120),
    campaign: clip(url.searchParams.get("utm_campaign")?.toLowerCase(), 120),
    props: hit.t === "event" && hit.p ? Object.fromEntries(Object.entries(hit.p).slice(0, 10)) : undefined,
    country: /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null,
    device: deviceType(ua, hit.tc),
    browser: browserName(ua),
    os: osName(ua),
    visitor,
    ts: now,
  });
}

/** Express wrapper: storage errors are logged, never sent back (the answer has already gone). */
export function collectHandler(req, res) {
  collect(req, res).catch((err) => console.error("[collect]", err));
}
