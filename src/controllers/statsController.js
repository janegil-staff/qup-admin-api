// src/controllers/statsController.js
// Numbers for the dashboard. "Visitors" are unique visitors per day, added up over the period
// (visitor ids change every day, so the same person on two days counts twice — like Plausible).
import { z } from "zod";
import { SITE_IDS, SITES, siteName } from "../config/sites.js";
import { addDays, dayOf, daysBetween, isValidZone, startOfDay } from "../lib/dates.js";
import { HttpError } from "../lib/HttpError.js";
import { Hit } from "../models/Hit.js";
import { LIVE_SECONDS, LiveVisitor } from "../models/LiveVisitor.js";

export const STORE_EVENTS = ["app_store_click", "play_store_click"];
const MAX_DAYS = 400;
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const querySchema = z.object({
  site: z.enum(["all", ...SITE_IDS]).default("all"),
  from: isoDay.optional(),
  to: isoDay.optional(),
  tz: z.string().max(60).default("Europe/Oslo"),
});

function period(q) {
  if (!isValidZone(q.tz)) throw new HttpError(400, "Unknown time zone", "VALIDATION");
  const today = dayOf(new Date(), q.tz);
  const to = q.to ?? today;
  const from = q.from ?? addDays(to, -29);
  if (from > to) throw new HttpError(400, "The start date must be before the end date", "VALIDATION");
  const days = daysBetween(from, to).length;
  if (days > MAX_DAYS) throw new HttpError(400, `Choose at most ${MAX_DAYS} days`, "VALIDATION");
  return { from, to, days, start: startOfDay(from, q.tz), end: startOfDay(addDays(to, 1), q.tz) };
}

const count = (field) => [{ $group: { _id: field, v: { $addToSet: "$visitor" } } }, { $project: { _id: 0, key: "$_id", visitors: { $size: "$v" } } }, { $sort: { visitors: -1, key: 1 } }];

async function totals(match) {
  const [t] = await Hit.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        pageviews: { $sum: { $cond: [{ $eq: ["$type", "pageview"] }, 1, 0] } },
        storeClicks: { $sum: { $cond: [{ $in: ["$name", STORE_EVENTS] }, 1, 0] } },
        visitors: { $addToSet: { $cond: [{ $eq: ["$type", "pageview"] }, "$visitor", "$$REMOVE"] } },
      },
    },
    { $project: { _id: 0, pageviews: 1, storeClicks: 1, visitors: { $size: "$visitors" } } },
  ]);
  const out = t ?? { pageviews: 0, storeClicks: 0, visitors: 0 };
  return { ...out, pagesPerVisitor: out.visitors ? out.pageviews / out.visitors : 0 };
}

// GET /api/stats/summary?site=all&from=2026-11-17&to=2026-12-16&tz=Europe/Oslo
export async function summary(req, res) {
  const q = querySchema.parse(req.query);
  const p = period(q);
  const siteMatch = q.site === "all" ? {} : { site: q.site };
  const match = { ...siteMatch, ts: { $gte: p.start, $lt: p.end } };
  const hourly = p.days === 1;

  // Same number of days just before, for "+12% vs previous period"
  const prevFrom = addDays(p.from, -p.days);
  const prevMatch = { ...siteMatch, ts: { $gte: startOfDay(prevFrom, q.tz), $lt: p.start } };

  const [current, previous, [facets]] = await Promise.all([
    totals(match),
    totals(prevMatch),
    Hit.aggregate([
      { $match: match },
      {
        $facet: {
          series: [
            { $match: { type: "pageview" } },
            {
              $group: {
                _id: { bucket: { $dateToString: { format: hourly ? "%H" : "%Y-%m-%d", date: "$ts", timezone: q.tz } }, site: "$site" },
                pageviews: { $sum: 1 },
                v: { $addToSet: "$visitor" },
              },
            },
            { $project: { _id: 0, bucket: "$_id.bucket", site: "$_id.site", pageviews: 1, visitors: { $size: "$v" } } },
          ],
          bySite: [
            {
              $group: {
                _id: "$site",
                pageviews: { $sum: { $cond: [{ $eq: ["$type", "pageview"] }, 1, 0] } },
                storeClicks: { $sum: { $cond: [{ $in: ["$name", STORE_EVENTS] }, 1, 0] } },
                v: { $addToSet: { $cond: [{ $eq: ["$type", "pageview"] }, "$visitor", "$$REMOVE"] } },
              },
            },
            { $project: { _id: 0, site: "$_id", pageviews: 1, storeClicks: 1, visitors: { $size: "$v" } } },
          ],
          pages: [
            { $match: { type: "pageview" } },
            { $group: { _id: { site: "$site", path: "$path" }, pageviews: { $sum: 1 }, v: { $addToSet: "$visitor" } } },
            { $project: { _id: 0, site: "$_id.site", path: "$_id.path", pageviews: 1, visitors: { $size: "$v" } } },
            { $sort: { pageviews: -1, path: 1 } },
            { $limit: 15 },
          ],
          sources: [{ $match: { type: "pageview", source: { $ne: null } } }, ...count("$source"), { $limit: 15 }],
          countries: [{ $match: { type: "pageview" } }, ...count({ $ifNull: ["$country", "??"] }), { $limit: 15 }],
          devices: [{ $match: { type: "pageview" } }, ...count("$device")],
          browsers: [{ $match: { type: "pageview" } }, ...count("$browser"), { $limit: 8 }],
          os: [{ $match: { type: "pageview" } }, ...count("$os"), { $limit: 8 }],
          events: [
            { $match: { type: "event" } },
            { $group: { _id: { name: "$name", site: "$site" }, count: { $sum: 1 } } },
            { $project: { _id: 0, name: "$_id.name", site: "$_id.site", count: 1 } },
            { $sort: { count: -1 } },
            { $limit: 30 },
          ],
        },
      },
    ]),
  ]);

  // Every bucket present, with 0 where nothing happened, and every site in every bucket
  const buckets = hourly ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0")) : daysBetween(p.from, p.to);
  const sites = q.site === "all" ? SITE_IDS : [q.site];
  const cell = new Map(facets.series.map((r) => [`${r.bucket}|${r.site}`, r]));
  const series = buckets.map((bucket) => {
    const bySite = Object.fromEntries(
      sites.map((s) => {
        const r = cell.get(`${bucket}|${s}`);
        return [s, { visitors: r?.visitors ?? 0, pageviews: r?.pageviews ?? 0 }];
      })
    );
    const sum = (k) => Object.values(bySite).reduce((acc, x) => acc + x[k], 0);
    return { bucket, visitors: sum("visitors"), pageviews: sum("pageviews"), bySite };
  });

  const siteRows = new Map(facets.bySite.map((r) => [r.site, r]));
  const change = (a, b) => (b ? (a - b) / b : null);

  res.json({
    period: { from: p.from, to: p.to, days: p.days, tz: q.tz, granularity: hourly ? "hour" : "day", previousFrom: prevFrom },
    site: q.site,
    sites: SITES.map(({ id, name }) => ({ id, name })),
    totals: current,
    previous,
    change: {
      visitors: change(current.visitors, previous.visitors),
      pageviews: change(current.pageviews, previous.pageviews),
      storeClicks: change(current.storeClicks, previous.storeClicks),
    },
    series,
    bySite: sites.map((id) => ({ site: id, name: siteName(id), ...(siteRows.get(id) ?? { pageviews: 0, storeClicks: 0, visitors: 0 }) })),
    pages: facets.pages,
    sources: facets.sources,
    countries: facets.countries,
    devices: facets.devices,
    browsers: facets.browsers,
    os: facets.os,
    events: facets.events,
  });
}

// GET /api/stats/live — visitors seen in the last 5 minutes
export async function live(req, res) {
  const since = new Date(Date.now() - LIVE_SECONDS * 1000);
  const rows = await LiveVisitor.aggregate([
    { $match: { seenAt: { $gte: since } } },
    { $group: { _id: { site: "$site", path: "$path" }, n: { $sum: 1 } } },
    { $sort: { n: -1 } },
  ]);
  const bySite = SITES.map(({ id, name }) => {
    const pages = rows.filter((r) => r._id.site === id).map((r) => ({ path: r._id.path, visitors: r.n }));
    return { site: id, name, visitors: pages.reduce((s, x) => s + x.visitors, 0), pages: pages.slice(0, 5) };
  });
  res.json({ total: bySite.reduce((s, x) => s + x.visitors, 0), bySite, at: new Date() });
}
