// src/controllers/packagesController.js
// Download numbers for the npm packages and Rust crates, from our own copy (see lib/packageSync.js).
// Registries count by UTC day and are about a day behind, so "today" is usually still 0.
import { z } from "zod";
import { PACKAGES, packageId, REGISTRIES } from "../config/packages.js";
import { addDays, daysBetween } from "../lib/dates.js";
import { HttpError } from "../lib/HttpError.js";
import { syncPackages } from "../lib/packageSync.js";
import { PackageDay } from "../models/PackageDay.js";
import { PackageInfo } from "../models/PackageInfo.js";

const MAX_DAYS = 400;
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const querySchema = z.object({ from: isoDay.optional(), to: isoDay.optional() });

const change = (a, b) => (b ? (a - b) / b : null);
const keyOf = (r) => `${r.registry}:${r.name}`;

/**
 * Pure: turns stored rows into the dashboard's numbers.
 * rows: PackageDay docs from previousFrom..to; allTime: [{ registry, name, downloads, lastDay }].
 */
export function buildPackageStats({ packages, infos, rows, allTime, from, to }) {
  const days = daysBetween(from, to);
  const previousFrom = addDays(from, -days.length);
  const info = new Map(infos.map((i) => [keyOf(i), i]));
  const sums = new Map(allTime.map((a) => [keyOf(a), a]));
  const byPkg = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!byPkg.has(k)) byPkg.set(k, new Map());
    byPkg.get(k).set(r.day, r.downloads);
  }

  const list = packages.map((p) => {
    const id = packageId(p);
    const perDay = byPkg.get(id) ?? new Map();
    const series = days.map((d) => perDay.get(d) ?? 0);
    let downloads = 0;
    let previous = 0;
    for (const [day, n] of perDay) {
      if (day >= from && day <= to) downloads += n;
      else if (day >= previousFrom && day < from) previous += n;
    }
    const i = info.get(id);
    const stored = sums.get(id);
    return {
      id,
      registry: p.registry,
      registryName: REGISTRIES[p.registry].name,
      name: p.name,
      url: REGISTRIES[p.registry].url(p.name),
      version: i?.version ?? null,
      description: i?.description ?? null,
      repository: i?.repository ?? null,
      downloads,
      previous,
      change: change(downloads, previous),
      // crates.io gives a real all-time total; npm's is the sum of what we've stored (up to 18 months back)
      allTime: i?.total ?? stored?.downloads ?? 0,
      lastDay: stored?.lastDay ?? null,
      series,
      syncedAt: i?.syncedAt ?? null,
      error: i?.error ?? null,
    };
  });

  const total = (k) => list.reduce((s, p) => s + p[k], 0);
  const synced = list.map((p) => p.syncedAt).filter(Boolean);
  return {
    period: { from, to, days: days.length, previousFrom },
    totals: { downloads: total("downloads"), previous: total("previous"), change: change(total("downloads"), total("previous")), allTime: total("allTime") },
    series: days.map((day, n) => ({ day, downloads: list.reduce((s, p) => s + p.series[n], 0) })),
    packages: list,
    // The oldest successful sync, so "updated x ago" is never more optimistic than the stalest package
    syncedAt: synced.length ? new Date(Math.min(...synced.map((d) => new Date(d).getTime()))) : null,
  };
}

// GET /api/packages/stats?from=2026-11-17&to=2026-12-16
export async function stats(req, res) {
  const q = querySchema.parse(req.query);
  const to = q.to ?? new Date().toISOString().slice(0, 10);
  const from = q.from ?? addDays(to, -29);
  if (from > to) throw new HttpError(400, "The start date must be before the end date", "VALIDATION");
  const days = daysBetween(from, to).length;
  if (days > MAX_DAYS) throw new HttpError(400, `Choose at most ${MAX_DAYS} days`, "VALIDATION");

  const configured = { $or: PACKAGES.map(({ registry, name }) => ({ registry, name })) };
  const [rows, allTime, infos] = await Promise.all([
    PackageDay.find({ ...configured, day: { $gte: addDays(from, -days), $lte: to } }).select({ _id: 0, registry: 1, name: 1, day: 1, downloads: 1 }).lean(),
    PackageDay.aggregate([
      { $match: configured },
      { $group: { _id: { registry: "$registry", name: "$name" }, downloads: { $sum: "$downloads" }, lastDay: { $max: "$day" } } },
      { $project: { _id: 0, registry: "$_id.registry", name: "$_id.name", downloads: 1, lastDay: 1 } },
    ]),
    PackageInfo.find(configured).lean(),
  ]);

  res.json(buildPackageStats({ packages: PACKAGES, infos, rows, allTime, from, to }));
}

// POST /api/packages/sync — fetch fresh numbers now instead of waiting for the next scheduled sync
export async function sync(req, res) {
  const { syncedAt, results } = await syncPackages();
  res.json({ syncedAt, ok: results.every((r) => r.ok), results });
}
