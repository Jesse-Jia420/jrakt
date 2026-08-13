# Deploying jrakt (v1.0)

> 中文版：[DEPLOY.zh-CN.md](./DEPLOY.zh-CN.md). Overview: [README.md](./README.md) / [README.zh-CN.md](./README.zh-CN.md).

Two production paths:

1. **Self-hosted Docker Compose** — Postgres + Next.js standalone (**recommended**)
2. **Vercel + managed Postgres** — PaaS-style deploy

Local development keeps **SQLite** (`DATABASE_URL="file:./prisma/dev.db"`).  
The Docker image always runs against **PostgreSQL**. The entrypoint rewrites the Prisma provider and runs `prisma db push` on boot.

---

## 1. Self-hosted Docker Compose

### Prerequisites

- Docker Engine + Compose v2
- A TMDB v3 API key: https://www.themoviedb.org/settings/api
- (Optional) IGDB / Twitch credentials for games: https://api-docs.igdb.com/#account-creation
- (Optional) reverse proxy (Caddy / nginx / Traefik) terminating TLS

### 1.1 Create env file

```bash
cp .env.example .env
```

Edit `.env` (Compose reads these via `${VAR}` interpolation):

```bash
# Required
AUTH_SECRET=$(openssl rand -base64 32)   # paste the output; never ship the compose default
AUTH_URL=https://jrakt.example.com       # or http://localhost:3000 for a LAN smoke test
TMDB_API_KEY=your_tmdb_v3_key

# Strongly recommended with --profile cron
CRON_SECRET=$(openssl rand -base64 32)

# Self-hosted integrations (Jellyfin / Netflix UI + workers)
DEPLOYMENT_TARGET=self-hosted

# Optional
IGDB_CLIENT_ID=
IGDB_CLIENT_SECRET=
SENTRY_DSN=
```

`DATABASE_URL` for the containers is set inside `docker-compose.yml`  
(`postgresql://jrakt:jrakt@db:5432/jrakt`). Change the Postgres password there before exposing the DB port publicly.

### 1.2 Bring the stack up

**Recommended v1.0 baseline** (web + Postgres + nightly cron):

```bash
docker compose --profile cron up --build -d
```

Core only (no workers):

```bash
docker compose up --build -d
```

Open `AUTH_URL` (default http://localhost:3000). Create an account on first visit.

### 1.3 Optional worker profiles

| Profile | Command shape | Needs | Docs |
| --- | --- | --- | --- |
| `cron` | `worker/cron-runner.ts` | `CRON_SECRET` (same on `app` + `cron`), `CRON_BASE_URL` defaults to `http://app:3000` | hits `/api/cron/completion`, `refresh-airing`, `calendar-reminders`, `backfill-imdb` |
| `jellyfin` (alias `jellyfin-sync`) | `worker/jellyfin-sync.ts` | `DEPLOYMENT_TARGET=self-hosted`, Jellyfin connection in Settings | [docs/jellyfin-sync.md](./docs/jellyfin-sync.md) |
| `netflix` | `worker/netflix-sync.ts` | `DEPLOYMENT_TARGET=self-hosted`, Playwright chromium in image | [docs/netflix-sync.md](./docs/netflix-sync.md) |
| `periodic-sync` | `worker/periodic-sync.ts` | provider tokens / client ids | [docs/periodic-sync.md](./docs/periodic-sync.md) |

Examples:

```bash
# Cron + Jellyfin pull sync
docker compose --profile cron --profile jellyfin up --build -d

# Netflix import worker (heavy image / Chromium)
docker compose --profile netflix up --build -d
```

Skip bundling Playwright browsers when you will never use Netflix:

```bash
docker compose build --build-arg PLAYWRIGHT_SKIP_BROWSERS=1
docker compose --profile cron up -d
```

### 1.4 Verify

```bash
docker compose ps
docker compose logs -f app
curl -sS -o /dev/null -w '%{http_code}\n' "$AUTH_URL/sign-in"   # expect 200

# Cron smoke (only if CRON_SECRET is set)
curl -sS -X POST "$AUTH_URL/api/cron/refresh-airing" \
  -H "Authorization: Bearer $CRON_SECRET"
```

### 1.5 Day-2 ops

```bash
docker compose logs -f app cron
docker compose exec app npx prisma studio
docker compose pull   # if you later publish images
docker compose up --build -d   # rebuild after git pull

# Stop
docker compose --profile cron down

# Stop + wipe Postgres volume (destroys all data)
docker compose --profile cron down -v
```

**Backups**

```bash
docker compose exec -T db pg_dump -U jrakt jrakt > jrakt-$(date +%F).sql
```

Per-user JSON export: Settings → Data → Export.

### 1.6 Reverse proxy notes

- Point TLS host → `app:3000` (or published `3000:3000`).
- Set `AUTH_URL` to the public `https://…` origin (Auth.js cookies / callbacks).
- Do not publish Postgres `5432` on the public internet; remove the ports mapping in Compose if unused.
- For webhooks (Plex / Jellyfin / Emby), allow POST to `/api/webhooks/*` — see [docs/webhooks.md](./docs/webhooks.md).

### 1.7 Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| App loops / Auth errors | `AUTH_SECRET` still the Compose default, or `AUTH_URL` ≠ browser origin |
| Cron returns 401 / 503 | `CRON_SECRET` empty or mismatched between `app` and `cron` |
| Cron cannot reach app | Inside Compose use `CRON_BASE_URL=http://app:3000` (default) |
| Jellyfin / Netflix settings missing | Set `DEPLOYMENT_TARGET=self-hosted` on **app** (and the worker) |
| Games search empty | Set `IGDB_CLIENT_ID` + `IGDB_CLIENT_SECRET` on **app** |
| `prisma db push` fails on boot | Postgres not healthy yet — check `docker compose ps` / `db` healthcheck |
| Image build huge / slow | Pass `PLAYWRIGHT_SKIP_BROWSERS=1` if Netflix profile unused |

How the container starts (`docker/entrypoint.sh`):

1. `npx prisma generate`
2. `npx prisma db push --skip-generate` (schema → Postgres)
3. `node server.js` (Next standalone)

---

## 2. Vercel + managed Postgres

1. Provision Postgres (Neon, Supabase, Vercel Postgres, …).
2. Import the Git repo into Vercel.
3. Set env vars:

| Name | Notes |
| --- | --- |
| `DATABASE_URL` | `postgresql://…` |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `AUTH_URL` | `https://your-app.vercel.app` |
| `TMDB_API_KEY` | TMDB v3 |
| `CRON_SECRET` | optional, protect `/api/cron/*` |
| `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` | optional (games) |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | optional |

4. Point Prisma at Postgres **before** the first successful build (repo schema defaults to SQLite for local/dev):

```bash
# one-time against the hosted DB
sed 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma > /tmp/schema.prisma
# or edit prisma/schema.prisma, then:
DATABASE_URL="postgresql://…" npx prisma db push
DATABASE_URL="postgresql://…" npx prisma generate
```

Vercel build command example:

```bash
prisma generate && next build
```

Add a migrate / `db push` step in CI or as an install hook once you maintain Postgres migrations.

5. Deploy. Configure SMTP (see `.env.example`) for email verification, or set `ALLOW_UNVERIFIED_SIGNIN=1` only for private smoke tests.

### Vercel Cron (optional)

```json
{
  "crons": [
    {
      "path": "/api/cron/refresh-airing",
      "schedule": "0 */6 * * *"
    }
  ]
}
```

Protect with `Authorization: Bearer $CRON_SECRET` (or `?secret=`).

> Self-hosted-only workers (Jellyfin / Netflix / compose cron profile) do **not** run on Vercel. Use external cron → `/api/cron/*` instead.

---

## 3. Environment reference

See [`.env.example`](./.env.example). Minimum:

- `DATABASE_URL`
- `AUTH_SECRET`
- `AUTH_URL`
- `TMDB_API_KEY`

---

## 4. Observability

When `SENTRY_DSN` (or `NEXT_PUBLIC_SENTRY_DSN`) is set, `@sentry/nextjs` initializes via `src/instrumentation.ts`. Leave blank to disable.
