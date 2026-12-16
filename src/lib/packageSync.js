// src/lib/packageSync.js
// Copies daily download numbers from npm and crates.io into our own database, so the dashboard
// never waits on the registries and the history stays even when the registries stop giving it
// (crates.io only gives the last 90 days).
import { PACKAGES, packageId } from "../config/packages.js";
import { PackageDay } from "../models/PackageDay.js";
import { PackageInfo } from "../models/PackageInfo.js";
import { addDays } from "./dates.js";
import { fetchPackage, NPM_MAX_DAYS } from "./registries.js";

// Registries revise the last day or two, so each sync fetches a few days it already has again
const REFETCH_DAYS = 3;

const utcDay = (d) => d.toISOString().slice(0, 10);

async function syncOne(pkg, { today, fetchImpl, now }) {
  const key = { registry: pkg.registry, name: pkg.name };
  const oldest = addDays(today, -(NPM_MAX_DAYS - 1));
  const last = await PackageDay.findOne(key).sort({ day: -1 }).select({ day: 1 }).lean();
  const from = last ? [addDays(last.day, -REFETCH_DAYS), oldest].sort().at(-1) : oldest;

  try {
    const data = await fetchPackage(pkg, { from, to: today, fetchImpl });
    if (data.days.length) {
      await PackageDay.bulkWrite(
        data.days.map((d) => ({
          updateOne: { filter: { ...key, day: d.day }, update: { $set: { downloads: d.downloads } }, upsert: true },
        })),
        { ordered: false }
      );
    }
    await PackageInfo.updateOne(
      key,
      { $set: { version: data.version, description: data.description?.slice(0, 500) ?? null, repository: data.repository, total: data.total, syncedAt: now, error: null, errorAt: null } },
      { upsert: true }
    );
    return { id: packageId(pkg), ok: true, days: data.days.length };
  } catch (err) {
    const error = String(err?.message ?? err).slice(0, 300);
    await PackageInfo.updateOne(key, { $set: { error, errorAt: now } }, { upsert: true });
    return { id: packageId(pkg), ok: false, error };
  }
}

let running = null;

/**
 * Syncs every package in config/packages.js. One package failing doesn't stop the others.
 * Calls while a sync is running get the running sync's result.
 */
export function syncPackages({ packages = PACKAGES, fetchImpl = fetch, now = new Date() } = {}) {
  running ??= (async () => {
    const today = utcDay(now);
    const results = [];
    // One at a time: crates.io asks for at most one request per second-ish, and there are only a few
    for (const pkg of packages) results.push(await syncOne(pkg, { today, fetchImpl, now }));
    return { syncedAt: now, results };
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Syncs shortly after start, then every `hours`. Returns a function that stops it. */
export function startPackageSync({ hours = 6, firstDelayMs = 10_000, log = console } = {}) {
  if (!(hours > 0)) return () => {};
  const run = () =>
    syncPackages()
      .then(({ results }) => {
        const failed = results.filter((r) => !r.ok);
        if (failed.length) log.warn(`Package sync: ${failed.length} failed — ${failed.map((f) => `${f.id}: ${f.error}`).join("; ")}`);
      })
      .catch((err) => log.error("Package sync failed", err));
  const first = setTimeout(run, firstDelayMs);
  const every = setInterval(run, hours * 3_600_000);
  first.unref();
  every.unref();
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}
