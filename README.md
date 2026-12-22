# Ear Candy

A self-hostable podcast webapp. Each deployment hosts a single podcast. Listeners browse seasons and episodes and play audio in the browser. Admins manage all content through a built-in web interface.

![Ear Candy listener UI in dark mode](docs/images/screenshot-dark.png)

## Stack

- **Server**: Fastify 5 + SQLite (via `better-sqlite3`) + TypeScript
- **Client**: React 19 + Vite 5 + Tailwind CSS + Zustand
- **Auth**: Single admin password stored as a bcrypt hash — set initially by an environment variable, changeable on the admin Settings page (the new hash is kept in the database)
- **Storage**: SQLite database + local audio/image file uploads, both in `server/data/`

---

## Development

### Prerequisites

- Docker and Docker Compose

### Quickest path: Makefile

```bash
PASSWORD='a-long-passphrase-16+-chars' make setup   # generates .env (bcrypt hash + cookie secret), Docker-only, no local Node needed
make up                                              # docker compose up --build
```

**Choose a strong admin password — at least 16 characters** (a passphrase of several random words is ideal). It is the only thing between the internet and full control of the site: there is no second factor. You can change it on the admin Settings page, which signs out every session. The login endpoint locks an IP out after 10 failed attempts, but that and bcrypt's cost only slow a guesser down — a long password is what actually stops one. `make setup` warns (but doesn't refuse) below 16 characters, never prints the password, and hashes it at bcrypt cost 12. To keep it out of your shell history, use `read -rs PASSWORD && export PASSWORD && make setup`.

Run `make help` for the full list of shortcuts (`test`, `lint`, `e2e`, `e2e-ui`, `build-prod`, `up-prod`, ...).

### Manual path

If you'd rather not use the Makefile:

**1. Generate a password hash**

```bash
cd server
node -e "
const bcrypt = require('bcrypt');
bcrypt.hash('your-password', 12).then(h => console.log(h));
"
```

Use a password of at least 16 characters. Or use the helper script (requires Node + bcrypt installed locally):

```bash
./scripts/hash-password.sh your-password
```

**2. Set environment variables**

Create a `.env` file in the project root:

```env
ADMIN_PASSWORD_HASH=$2b$12$...   # output from step 1
COOKIE_SECRET=a-long-random-string
```

**3. Start**

```bash
docker compose up
```

| Service | URL |
|---------|-----|
| Listener UI | http://localhost:5173 |
| API | http://localhost:3001/api |

Both services hot-reload on file changes.

---

## Production

### Build and run

```bash
docker compose -f docker-compose.prod.yml up -d
```

This builds and runs the root `Dockerfile` — a single multi-stage image where the Fastify server serves the built client directly (`SERVE_CLIENT=true`) on port 3000, no separate nginx container involved. Native addons (bcrypt, better-sqlite3) are compiled for Alpine Linux in an intermediate build stage; the final image ships only the compiled output, no compilers.

The live production deployment (via GitHub Actions, see `.github/workflows/ci-cd.yml`) doesn't use `docker-compose.prod.yml` directly — it builds the same `Dockerfile`, pushes it to GHCR, and runs it with a plain `docker run` on the target host. Functionally equivalent; `docker-compose.prod.yml` is the convenient local/manual equivalent of that same image.

### Required environment variables

| Variable | Description |
|----------|-------------|
| `ADMIN_PASSWORD_HASH` | bcrypt hash of the initial admin password (cost 12 recommended — what `make setup` and `scripts/hash-password.sh` use; existing lower-cost hashes keep working). Use a password of at least 16 characters. Once the password is changed in the app, the stored one is used instead; if you forget it, set this to a new hash and redeploy (with Docker Compose, run `docker compose up -d`; `docker compose restart` does not re-read `.env`). |
| `COOKIE_SECRET` | Secret used to sign session cookies — use a long random string |

`COOKIE_SECRET` is required: the server refuses to start without it, or with one under 32 characters. Keep `ADMIN_PASSWORD_HASH` set too: `docker-compose.prod.yml` refuses to start without it, it is the only password until the first in-app change, and a redeploy with a different value is the way back in if the in-app password is forgotten.

### Optional environment variables

| Variable | Description |
|----------|-------------|
| `PUBLIC_ORIGIN` | Pins the origin (`scheme://host[:port]`, no trailing slash) used in Open Graph preview tags served to link-preview crawlers, instead of trusting the request's `Host` header. Fine to leave unset for most deployments, but note that **while it's unset the preview origin is whatever `Host` the request carries** — an attacker can reflect their own hostname into `og:url` (low severity, HTML-escaped metadata only). A value that isn't a bare `scheme://host[:port]` (e.g. one with a path) is ignored and falls back silently, so double-check what you set. With this repo's `ci-cd.yml`, set it as the GitHub repository *variable* `PUBLIC_ORIGIN`; leaving the variable unset keeps the fallback. |
| `TRUSTED_PROXY_IPS` | Comma-separated IPs Fastify trusts to set `X-Forwarded-For` (your reverse proxy's address, as seen from inside the app's own network namespace). Defaults to loopback only (`127.0.0.1,::1`). If your reverse proxy runs on the host while the app runs in a container, this is likely your Docker bridge gateway address, not loopback — check with `docker network inspect bridge`. |
| `EVENTS_RETENTION_DAYS` | Optional, **off by default**. Keep analytics events for this many days and permanently delete older ones (at startup, then every 24 hours). Must be a whole number of at least 30; anything else — including unset or empty — means nothing is ever deleted. Only the analytics `events` table is affected. Deletion can't be undone, so older history survives only in your database backups. With this repo's `ci-cd.yml`, set it as the GitHub repository *variable* `EVENTS_RETENTION_DAYS`. |
| `GEOIP_DB_PATH` | Path to a local `.mmdb` GeoIP database, used to resolve listener country (and, with the bigger City Lite database, state/province) for the analytics dashboard's geography breakdowns. Optional — analytics work fully without it, the country and region breakdowns are just empty until it's set. Run `scripts/fetch-geoip-db.sh [path]` to download a free, no-signup-required database (DB-IP's "IP to Country Lite", CC BY 4.0 — attribute DB-IP.com wherever the data is shown), or add `--city` for DB-IP's "IP to City Lite" database — the one the region breakdown needs (a region is the state or province name as DB-IP spells it, prefixed by the country code, e.g. `US / California`). Re-run that script periodically (roughly monthly) to keep the database current and restart the app afterwards; nothing does this automatically. |

### Data persistence

Mount `./data` to persist the SQLite database and uploaded audio files across restarts. The production compose file does this automatically:

```yaml
volumes:
  - ./data:/app/data
```

Back up the `data/` directory to preserve all podcast content. On the production Droplet, nightly DB backups and a weekly uploads tarball are made by `/opt/ear-candy/backup.sh`, and `scripts/pull-offhost-backup.sh` pulls verified copies to a separate machine — see `docs/runbooks/droplet-host.md`.

---

## Admin interface

Navigate to the listener UI and click the gear icon (bottom of the left rail) to reach the admin login page.

From the admin panel you can:

- **Episodes tab**: Create and manage seasons and episodes, set episode metadata (guests, tags, publish date, audio source, cover art). Episode duration is detected automatically from the audio file/URL — no manual entry.
- **Settings tab**: Update the podcast name, a separate browser-tab title (falls back to the podcast name if unset), tagline, description, accent color, site favicon, and analytics preferences (see below).
- **Analytics tab**: Traffic and episode-listening dashboard — see [Analytics](#analytics) below.

Audio can be provided as an external URL or uploaded directly through the episode form; the same is true for episode cover art (resized to thumbnail + detail sizes automatically) and the site favicon (PNG/ICO only).

---

## Analytics

Ear Candy includes first-party, self-hosted analytics — page views, episode plays/completions, and lightweight audience-shape breakdowns (country, region — state/province, device/browser/OS, referrer). Everything is stored in your own SQLite database; nothing is sent to a third party, and no external account is required for it to work.

It's **on by default** — a fresh deployment shows working analytics immediately, since the data never leaves your host either way. Two independent toggles are available from the admin Settings tab:

- **Enable analytics** — turns data collection off entirely if you'd rather not collect anything, even locally.
- **Track returning listeners** — uses a persistent, random, non-identifying id (stored in the listener's own browser) to distinguish new vs. returning visits in the dashboard. When off, a fresh id is used per visit instead, and analytics still work fully — you just won't get the new-vs-returning split.

Geography is optional and degrades gracefully: without a `.mmdb` database configured (see `GEOIP_DB_PATH` above), the country and region breakdowns are simply empty — nothing else is affected.

**The region (state/province) breakdown needs the bigger database.** `scripts/fetch-geoip-db.sh` downloads DB-IP's free "IP to Country Lite" file by default, and that tier carries no subdivision data at all — with it, the dashboard's `Regions` panel stays empty no matter how much traffic you get. Fetch DB-IP's free "IP to City Lite" file instead with `--city`, then point `GEOIP_DB_PATH` at whatever the script wrote and restart the app:

```bash
scripts/fetch-geoip-db.sh --city <your-data-dir>/geoip/dbip-city-lite.mmdb
```

A region is stored as the state or province name as DB-IP spells it, prefixed by the country code — `US / California`, `FR / Île-de-France` — rather than an ISO 3166-2 code, because City Lite's subdivisions carry names but no codes.

Three things to weigh before you switch:

- **It's a much larger file, read into memory.** City Lite is about 60 MB to download and about 120 MB uncompressed (measured 2026-12), against a few MB for Country Lite — and the app reads the whole database into memory once, on first use, so expect the server process to grow by around 120 MB.
- **DB-IP's spelling of a name can change between monthly releases.** If DB-IP renames a state or province, the old and new spellings are separate values in `events.region`, so the counts for that region split across two rows of the panel. Nothing to fix — that is the cost of storing names instead of codes.
- **State-level resolution is noisier than country-level.** Mobile carriers, VPNs and other shared exit points routinely resolve to the wrong state even when the country is right. Read `Regions` as a rough signal of geographic spread, not as precise data — it isn't a strictly-better version of the country breakdown.

The same CC BY 4.0 attribution applies to the region data: credit DB-IP.com wherever it's shown (the admin analytics page's existing "IP geolocation by DB-IP" credit covers it). **Monthly refresh:** follow `docs/runbooks/geoip-refresh.md`. **Already have a database configured?** Re-run the script with `--city` and update `GEOIP_DB_PATH` to the new path — deployments don't upgrade themselves, and events recorded before the swap have no `region` to break down.

**The GitHub Actions `deploy` job picks the database by itself:** if `/opt/ear-candy/data/geoip/dbip-city-lite.mmdb` exists on the Droplet it sets `GEOIP_DB_PATH` to the City Lite file, otherwise to Country Lite, and prints which one it chose. Download City Lite there to switch the region breakdown on, delete it to switch it off; either takes effect on the next deploy.

**Setting it up:** `docker-compose.prod.yml` (and the deploy job, when no City Lite file is present) points `GEOIP_DB_PATH` at the same conventional location — `/app/data/geoip/dbip-country-lite.mmdb` inside the container, i.e. `<your data dir>/geoip/dbip-country-lite.mmdb` on the host (the same bind-mounted directory that holds `db.sqlite` and `uploads/`). Setting the env var alone isn't enough, though — a file also has to actually exist there. On any host with SSH access to where the container's data directory lives:
```bash
scripts/fetch-geoip-db.sh <your-data-dir>/geoip/dbip-country-lite.mmdb
```
run it locally against a bind-mounted volume, or copy the script up and run it directly on the host (same pattern as the one-off maintenance scripts in `server/scripts/`). If you switch to the City Lite file for region breakdowns, `GEOIP_DB_PATH` has to be changed to that new path too — this repo's `docker-compose.prod.yml` and `ci-cd.yml` still point at `dbip-country-lite.mmdb`. Re-run it periodically (roughly monthly) — nothing does this automatically. If you're deploying your own fork via a different pipeline than this repo's `ci-cd.yml`, make sure whatever starts your production container also sets `GEOIP_DB_PATH` — a new env var doesn't take effect just because a file appears on disk; the running container has to be told where to look at start time (see issue #106, which is exactly this mistake happening once already).

**Known limitation:** raw analytics events currently accumulate indefinitely — there's no built-in pruning/retention policy in this version. This is fine at small-to-moderate scale, but worth knowing if you're running a very high-traffic deployment for a long time. Tracked in [issue #102](https://github.com/midden-lab/ear-candy/issues/102).

Listeners can toggle light/dark mode via the theme badge — dark is the default.

---

## API

All public endpoints are under `/api`. Admin endpoints require a valid session cookie (obtained via `POST /api/admin/login`).

### Public

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | Liveness/health check |
| `GET` | `/api/settings` | Podcast metadata |
| `GET` | `/api/seasons` | All visible seasons, ordered by number |
| `GET` | `/api/episodes` | All visible episodes; accepts `?season_id=N` |
| `GET` | `/api/episodes/:id` | Single visible episode |

### Admin

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/admin/login` | Authenticate; sets session cookie |
| `POST` | `/api/admin/logout` | Clear session cookie |
| `GET` | `/api/admin/session` | Check whether the current session is authenticated |
| `POST` | `/api/admin/change-password` | Change the admin password; signs out every session |
| `POST/PUT/PATCH/DELETE` | `/api/admin/seasons/:id` | Season CRUD |
| `POST/PUT/PATCH/DELETE` | `/api/admin/episodes/:id` | Episode CRUD |
| `POST` | `/api/admin/upload` | Upload an audio file |
| `POST` | `/api/admin/upload/image` | Upload episode cover art (returns thumb + detail WebP paths) |
| `POST` | `/api/admin/upload/favicon` | Upload the site favicon (PNG/ICO only) |
| `PUT/PATCH` | `/api/admin/settings` | Update podcast settings |

---

## Project structure

```
ear-candy/
├── server/
│   ├── src/
│   │   ├── app.ts              # Fastify app factory
│   │   ├── server.ts           # Entry point
│   │   ├── auth.ts             # requireAdmin preHandler
│   │   ├── types.ts            # Shared TypeScript types
│   │   ├── db/
│   │   │   ├── index.ts        # DB initialisation
│   │   │   └── migrate.ts      # Schema creation + guarded ALTER TABLE migrations
│   │   ├── routes/
│   │   │   ├── health.ts
│   │   │   ├── settings.ts
│   │   │   ├── seasons.ts
│   │   │   ├── episodes.ts
│   │   │   └── admin/          # Auth, CRUD, audio/image/favicon upload, settings
│   │   └── utils/               # duration parsing, media path validation
│   ├── scripts/                 # One-off maintenance scripts (see CLAUDE.md)
│   ├── tests/
│   ├── data/                   # SQLite DB + uploaded audio/images (gitignored)
│   └── Dockerfile.dev
├── client/
│   ├── src/
│   │   ├── App.tsx             # Root component + view routing
│   │   ├── api.ts              # Typed fetch client
│   │   ├── types.ts            # Shared TypeScript types
│   │   ├── store/
│   │   │   └── playerStore.ts  # Zustand audio player state
│   │   ├── hooks/
│   │   │   ├── useTheme.ts       # Dark/light mode + accent color/contrast
│   │   │   └── useBreakpoint.ts  # Responsive layout hook
│   │   ├── utils/
│   │   │   └── color.ts        # Accent-color contrast computation
│   │   ├── components/         # Listener UI: player, episode list/detail, cover art, theme toggle, etc.
│   │   └── pages/               # AdminLogin, admin/ layout + pages
│   └── Dockerfile.dev
├── scripts/
│   ├── hash-password.sh         # bcrypt password hash helper
│   └── downsample-audio-dir.sh  # local tool: downsample a directory of audio files (see CLAUDE.md)
├── docker-compose.yml          # Dev
├── docker-compose.prod.yml     # Production (builds/runs the root Dockerfile)
└── Dockerfile                  # The actual production image (multi-stage; server serves client directly)
```

---

## CI/CD

`.github/workflows/ci-cd.yml` runs on push to `main` or `dev`, and on PRs targeting `main`. Doc-only commits (touching only `*.md` files) skip the whole pipeline.

1. `lint` — ESLint on server + client
2. `test` — Vitest server (node) + client (jsdom)
3. `typecheck` — `tsc --noEmit` on client
4. `build` — builds the production Docker image and pushes it to GHCR
5. `e2e` — runs the built image, waits for it to be healthy, then runs Playwright against it. Only on `main` pushes or PRs targeting `main` — `dev` pushes get the fast lint/test/build safety net without the slower e2e stage.
6. `deploy` (main only) — SSHes to the production host, pulls the new image, and restarts the container

All work happens on `dev`, promoted to `main` via a reviewed PR — see `CLAUDE.md` for the full workflow convention.

## Testing

```bash
# Server (272 tests)
cd server && npm test

# Client (449 tests + 1 skipped)
cd client && npm test

# E2E (52 tests, requires the dev stack running)
make up      # start the dev stack first, if it isn't already running
make e2e     # NOT `cd e2e && npm test` — this resets the dev DB to a clean
             # state first (see CLAUDE.md) and running the raw npm command
             # skips that, which can cascade into unrelated test failures
```

Lint:

```bash
cd server && npm run lint
cd client && npm run lint
```
