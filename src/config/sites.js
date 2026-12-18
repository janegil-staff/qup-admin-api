// src/config/sites.js
// The sites that are tracked. A visit counts for the site whose host it came from;
// any other host (localhost, Vercel previews) is ignored. Order = order in the dashboard.
export const SITES = [
  { id: "qupda", name: "qupda.com", hosts: ["qupda.com", "www.qupda.com"] },
  { id: "space", name: "Qup Space", hosts: ["space.qupda.com"] },
  { id: "asi", name: "Qup ASI", hosts: ["asi.qupda.com", "qupasi.com", "www.qupasi.com"] },
  { id: "recover", name: "Qup Recover", hosts: ["recover.qupda.com"] },
  { id: "pulse", name: "Qup Pulse", hosts: ["pulse.qupda.com", "quppulse.com", "www.quppulse.com"] },
  { id: "dating", name: "Qup Dating", hosts: ["dating.qupda.com"] },
];

export const SITE_IDS = SITES.map((s) => s.id);

const byHost = new Map(SITES.flatMap((s) => s.hosts.map((h) => [h, s])));

/** The site a hostname belongs to, or null. */
export function siteForHost(hostname) {
  return byHost.get(String(hostname ?? "").toLowerCase()) ?? null;
}

export function siteName(id) {
  return SITES.find((s) => s.id === id)?.name ?? id;
}
