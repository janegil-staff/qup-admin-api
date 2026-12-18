# qup-admin-api

Privacy-friendly visit analytics for the qupda.com sites (qupda.com, space, asi, recover, pulse and dating), behind **admin.qupda.com**.
Node + Express + MongoDB, deployed on DigitalOcean App Platform.

- `POST /api/hit` — page views, events and "live" pings from `t.js` on the sites (no cookies, no IP stored)
- `GET /api/stats/summary`, `GET /api/stats/live` — numbers for the dashboard (signed-in admins)
- `GET /api/packages/stats`, `POST /api/packages/sync` — download numbers for the npm packages and Rust crates (signed-in admins)
- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`

The tracked sites and their hostnames are in `src/config/sites.js`.

## Package downloads

The packages are listed in `src/config/packages.js` — add a line when you publish a new one.
Every `PACKAGE_SYNC_HOURS` (default 6) the API copies daily downloads from the public npm and crates.io APIs
into MongoDB (`packagedays`, `packageinfos`), so the dashboard never waits on the registries and the history stays
after crates.io's 90-day window. The first sync fetches up to 18 months of npm history. "Update now" in the
dashboard runs a sync straight away.

## Privacy

Visitors are counted with `sha256(daily salt + site + IP + user agent)`. The salt changes every day and
is deleted after two days, so nobody can be followed across days or traced back. No cookies → no cookie banner.
Raw visits are kept for about 13 months.

## Run locally

```bash
cp .env.example .env      # fill in MONGODB_URI and AUTH_SECRET
npm install
npm run admin:create -- you@example.com "Your Name"
npm run dev               # http://localhost:4100
npm test
```

## Environment (DigitalOcean)

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Atlas connection string, e.g. database `qup-admin` |
| `AUTH_SECRET` | 32+ random characters (`openssl rand -base64 48`) |
| `PROXY_SECRET` | 32+ random characters, the same in the qup-admin Vercel project |
| `CORS_ORIGINS` | `https://admin.qupda.com` |
| `NODE_ENV` | `production` |
| `PACKAGE_SYNC_HOURS` | Optional, default `6`; `0` turns the package sync off |

Admins: `npm run admin:create -- <email> "<Name>"`, or `<email> --reset` for a new password.
