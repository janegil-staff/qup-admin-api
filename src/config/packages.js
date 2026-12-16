// src/config/packages.js
// The published packages whose downloads are shown on the dashboard. Order = order in the dashboard.
// Add a line here when you publish a new one; the next sync picks it up.
export const PACKAGES = [
  { registry: "npm", name: "tickstep" },
  { registry: "npm", name: "symptomkit" },
  { registry: "npm", name: "fairroster" },
  { registry: "npm", name: "recoverykit" },
  { registry: "npm", name: "fieldsync" },
  { registry: "npm", name: "slotwise" },
  { registry: "crates", name: "localecheck" },
  { registry: "crates", name: "tickstep" },
];

export const REGISTRIES = {
  npm: { name: "npm", url: (name) => `https://www.npmjs.com/package/${name}` },
  crates: { name: "crates.io", url: (name) => `https://crates.io/crates/${name}` },
};

export const packageId = (p) => `${p.registry}:${p.name}`;
