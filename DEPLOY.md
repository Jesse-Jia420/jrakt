# Deploying jrakt

jrakt supports two production paths:

1. **Self-hosted Docker** — Postgres + Next.js standalone (recommended for privacy / data sovereignty)
2. **Vercel + managed Postgres** — one-click style PaaS deploy

Local development can keep using SQLite (`DATABASE_URL="file:./prisma/dev.db"`).  
The Docker image always targets **PostgreSQL**. Genre arrays stay JSON-encoded strings, so the same Prisma models work on both engines.

---

## 1. Self-hosted with Docker Compose

### Prerequisites

- Docker + Compose v2
- A TMDB API key: https://www.themoviedb.org/settings/api

### Quick start

```bash
cp .env.example .env
# fill TMDB_API_KEY and a strong AUTH_SECRET:
#   openssl rand -base64 32

export TMDB_API_KEY=...
export AUTH_SECRET=$(openssl rand -base64 32)
export AUTH_URL=http://localhost:3000   # or your public URL

docker compose up --build -d
```

Open http://localhost:3000.

### Useful commands

```bash
docker compose logs -f app
docker compose exec app npx prisma studio
docker compose down          # stop
docker compose down -v       # stop + wipe Postgres volume
```

### Calendar cron (optional)

Hit the airing cache refresher every 6 hours:

```bash
curl -X POST "$AUTH_URL/api/cron/refresh-airing" \
  -H "Authorization: Bearer $CRON_SECRET"
```

---

## 2. Vercel + Postgres

1. Create a Postgres database (Neon, Supabase, Vercel Postgres, etc.).
2. Import the Git repo into Vercel.
3. Set environment variables:

| Name | Notes |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (`postgresql://…`) |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `AUTH_URL` | `https://your-app.vercel.app` |
| `TMDB_API_KEY` | TMDB v3 key |
| `CRON_SECRET` | optional, for `/api/cron/refresh-airing` |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | optional |

4. **Important:** before the first deploy, point Prisma at Postgres:

```bash
# one-time, against your hosted DB
sed 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma > /tmp/schema.prisma
# or temporarily edit prisma/schema.prisma, then:
DATABASE_URL="postgresql://…" npx prisma db push
DATABASE_URL="postgresql://…" npx prisma generate
```

On Vercel, add a build command:

```bash
prisma generate && next build
```

and a post-install / migrate step that runs `prisma db push` (or `prisma migrate deploy` once you maintain Postgres migrations).

5. Deploy. Sign in via the credentials provider (dev) or configure GitHub OAuth (`AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET`).

### Vercel Cron (optional)

`vercel.json` example:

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

Protect the route with `CRON_SECRET` (send as `Authorization: Bearer …` or `?secret=`).

---

## 3. Environment reference

See `.env.example` for the full list. Minimum for a working deploy:

- `DATABASE_URL`
- `AUTH_SECRET`
- `AUTH_URL`
- `TMDB_API_KEY`

---

## 4. Observability

When `SENTRY_DSN` (or `NEXT_PUBLIC_SENTRY_DSN`) is set, `@sentry/nextjs` initializes on the Node server via `src/instrumentation.ts`. Leave them blank to disable. Full browser/session replay can be added later with the Sentry Next.js wizard.

---

## 5. Backups

- **Docker:** `docker compose exec db pg_dump -U jrakt jrakt > backup.sql`
- **App-level:** Settings → Data → Export (`GET /api/me/export.json`) for per-user dumps
