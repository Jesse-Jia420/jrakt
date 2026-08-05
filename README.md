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

## Milestones

- **M1** — Skeleton (Next.js + Prisma + Auth + TMDB proxy + `/movies`)
- **M2** — Core CRUD (watchlist, history, ratings, reviews, detail page)
- **M3** — Sync API (REST + access tokens + `/docs/api`)
- **M4** — Stats + poster wall
- **M5** — PWA polish + E2E

See `/Users/jessejia/.cursor/plans/jrakt_全栈_pwa_方案_4029b0b0.plan.md` for the full plan.

## License

MIT