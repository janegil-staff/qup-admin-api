// src/lib/registries.js
// Download numbers from npm and crates.io. Both APIs are public and need no key.
//  - npm:       api.npmjs.org/downloads/range (daily, up to 18 months per request) + registry.npmjs.org for the version
//  - crates.io: /api/v1/crates/<name> (version, all-time total) + /downloads (daily, last 90 days)
// crates.io asks every client to send a User-Agent that says who it is.

const USER_AGENT = "qup-admin (https://qupda.com; admin.qupda.com download stats)";
const TIMEOUT_MS = 15_000;
export const NPM_MAX_DAYS = 540; // npm allows 18 months per range request

export class RegistryError extends Error {}

async function getJson(url, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new RegistryError(err?.name === "TimeoutError" ? `Timed out: ${url}` : `Could not reach ${new URL(url).host}`);
  }
  if (res.status === 404) throw new RegistryError(`Not found on the registry: ${url}`);
  if (!res.ok) throw new RegistryError(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

/** "git+https://github.com/x/y.git" → "https://github.com/x/y" */
export function cleanRepoUrl(repo) {
  const raw = typeof repo === "string" ? repo : repo?.url;
  if (!raw) return null;
  let url = raw.trim().replace(/^git\+/, "").replace(/\.git$/, "");
  url = url.replace(/^git:\/\//, "https://").replace(/^ssh:\/\/git@/, "https://").replace(/^git@github\.com:/, "https://github.com/");
  if (/^github:/.test(url)) url = url.replace(/^github:/, "https://github.com/");
  else if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`; // "user/repo" shorthand
  return /^https?:\/\//.test(url) ? url : null;
}

/** npm range response → [{ day, downloads }] with only the days that had downloads. */
export function parseNpmRange(body) {
  if (!Array.isArray(body?.downloads)) throw new RegistryError(body?.error ?? "Unexpected answer from npm");
  return body.downloads.filter((d) => d.downloads > 0).map((d) => ({ day: d.day, downloads: d.downloads }));
}

/** crates.io /downloads response → [{ day, downloads }], all versions added up per day. */
export function parseCratesDownloads(body) {
  if (!Array.isArray(body?.version_downloads)) throw new RegistryError("Unexpected answer from crates.io");
  const perDay = new Map();
  for (const d of [...body.version_downloads, ...(body.meta?.extra_downloads ?? [])]) {
    if (d.downloads > 0) perDay.set(d.date, (perDay.get(d.date) ?? 0) + d.downloads);
  }
  return [...perDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, downloads]) => ({ day, downloads }));
}

/**
 * Everything we need about one package.
 * `from`/`to` are UTC days; npm uses them, crates.io always gives its last 90 days.
 * Returns { version, description, repository, total, days: [{ day, downloads }] }.
 */
export async function fetchPackage({ registry, name }, { from, to, fetchImpl = fetch } = {}) {
  const n = encodeURIComponent(name);
  if (registry === "npm") {
    const [latest, range] = await Promise.all([
      getJson(`https://registry.npmjs.org/${n}/latest`, fetchImpl),
      getJson(`https://api.npmjs.org/downloads/range/${from}:${to}/${n}`, fetchImpl),
    ]);
    return {
      version: latest.version ?? null,
      description: latest.description ?? null,
      repository: cleanRepoUrl(latest.repository),
      total: null,
      days: parseNpmRange(range),
    };
  }
  if (registry === "crates") {
    const [info, downloads] = await Promise.all([
      getJson(`https://crates.io/api/v1/crates/${n}`, fetchImpl),
      getJson(`https://crates.io/api/v1/crates/${n}/downloads`, fetchImpl),
    ]);
    const c = info.crate ?? {};
    return {
      version: c.max_stable_version ?? c.default_version ?? c.max_version ?? null,
      description: c.description?.trim() ?? null,
      repository: cleanRepoUrl(c.repository),
      total: Number.isFinite(c.downloads) ? c.downloads : null,
      days: parseCratesDownloads(downloads),
    };
  }
  throw new RegistryError(`Unknown registry: ${registry}`);
}
