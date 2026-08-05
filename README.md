# jrakt

> A Letterboxd-flavored, Trakt-compatible web app for tracking what you watch, what you want to watch, and what you've already seen — built as a PWA.

## Highlights

- **Massive library** — classics through upcoming releases via TMDB.
- **Watchlist** — curated lists with drag-to-reorder.
- **History / Ratings / Reviews** — timeline view, 1-10 scoring, Markdown reviews with spoiler tags.
- **Sync API** — REST endpoints with personal access tokens (`jkt_*`) for scrobblers / Plex / Kodi integrations.
- **Stats** — annual heatmap, genre & decade breakdowns, taste-based recommendations.
- **Poster wall** — virtualized full-screen grid of everything you've seen.

## Stack

- Next.js 15 (App Router, RSC) + TypeScript
- Tailwind CSS + shadcn/ui (Radix)
- Prisma + SQLite (dev) / PostgreSQL (prod)
- Auth.js v5
- TMDB API v3
- `@tanstack/react-virtual`, Recharts

## Quick start

```bash
# 1. Install
npm install

# 2. Configure
cp .env.example .env
# fill in TMDB_API_KEY (https://www.themoviedb.org/settings/api)
# generate AUTH_SECRET: openssl rand -base64 32

# 3. Database
npx prisma migrate dev --name init

# 4. Run
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Deploy

See [DEPLOY.md](./DEPLOY.md) for Docker Compose (Postgres) and Vercel + managed Postgres.

```bash
# Self-hosted
export TMDB_API_KEY=...
export AUTH_SECRET=$(openssl rand -base64 32)
docker compose up --build -d
```

## Quality

```bash
npm run typecheck
npm test
npm run test:e2e   # needs TMDB_API_KEY + a prior `npm run build`
```

## Milestones

- **M1–M4** — Library, lists, sync/scrobble API, stats, calendar, Watch Now
- **M5** — Privacy export/import, Docker/Postgres deploy, CI + Playwright smoke

See `docs/roadmap.md` for the full product roadmap.

## License

MIT