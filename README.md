# qup-admin-api

Privacy-friendly visit analytics for the qupda.com sites, behind **admin.qupda.com**.
Node + Express + MongoDB, deployed on DigitalOcean App Platform.

- `POST /api/hit` — page views, events and "live" pings from `t.js` on the sites (no cookies, no IP stored)
- `GET /api/stats/summary`, `GET /api/stats/live` — numbers for the dashboard (signed-in admins)
- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`

The tracked sites and their hostnames are in `src/config/sites.js`.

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

Admins: `npm run admin:create -- <email> "<Name>"`, or `<email> --reset` for a new password.
