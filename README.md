# jrakt · 追

**English** · [中文](./README.zh-CN.md)

**Personal media tracker — clean, distraction-free UI, full-featured logging, no social pressure.**

jrakt is a self-hostable Progressive Web App for people who keep a list. Track movies, TV, anime, manga, books, and games in one place: watch history, ratings, reviews, lists, calendar, completion, and a Sync API for scrobblers.

**Status: v1.0**

> **Note — v1.0 is currently polished for movies and TV only.** Anime, manga, and games are fully tracked but receive less targeted optimization (no OMDb enrichment on cards, lighter type-specific UI affordances). Movies and TV are the focus of the v1.0 release.

## Why jrakt

- **Cross-type** — movies · TV · anime · manga · books · games
- **Bilingual** — English / 中文 UI
- **Self-hosted first** — Docker Compose + Postgres; optional Jellyfin / Netflix / cron workers
- **Integrations** — personal access tokens (`jkt_*`), webhooks (Plex / Jellyfin / Emby), Radarr list URL, iOS Scriptable widget, MCP tools for agents

## Features (v1.0)

| Area | What you get |
| --- | --- |
| Library | TMDB / AniList / Open Library / IGDB browse + search |
| Tracking | Watched / reading / playing status, custom watched dates, ratings (1–10), Markdown reviews |
| Home | Continue · Recently · Anticipated · Completion · Recommendations |
| Lists | Manual lists, per-type defaults, dynamic saved filters |
| Calendar | My shows / on the air / movie releases |
| Completion | Per-person progress (director / actor / writer / …) |
| Stats | Heatmap, genres, decades, year-in-review, Top 100 poster wall |
| Sync API | History, ratings, watchlist, scrobble start/pause/stop |
| Self-hosted extras | Jellyfin pull sync, Netflix import, Apprise notifications |

Longer product notes live under [`docs/`](./docs/).

## Stack

- **Next.js 14** (App Router) + TypeScript + Tailwind
- **Prisma** — SQLite for local/dev, **PostgreSQL** in Docker / production
- **Auth.js v5** — email/password (+ optional GitHub OAuth, SMTP verification)
- Upstream: TMDB, AniList, Open Library, IGDB

## Quick start (development)

```bash
git clone <your-gitea-url>/jessejia/jrakt.git
cd jrakt
npm ci
cp .env.example .env
# Required:
#   TMDB_API_KEY   — https://www.themoviedb.org/settings/api
#   AUTH_SECRET    — openssl rand -base64 32
# Optional for games: IGDB_CLIENT_ID / IGDB_CLIENT_SECRET

npx prisma migrate dev
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Deploy with Docker (recommended for v1.0)

Production path is **Compose = Postgres + app (+ optional workers)**. Full walkthrough: **[DEPLOY.md](./DEPLOY.md)** ([中文](./DEPLOY.zh-CN.md)).

Prebuilt image (linux/arm64): [`jessejiaclick1001/jrakt:1.0`](https://hub.docker.com/r/jessejiaclick1001/jrakt). Compose uses that tag by default and still supports `docker compose build` from source.

```bash
cp .env.example .env
# Set at least:
#   AUTH_SECRET=$(openssl rand -base64 32)
#   AUTH_URL=http://localhost:3000          # must match the URL you open in the browser
#   AUTH_TRUST_HOST=true                    # recommended behind Docker / reverse proxy
#   TMDB_API_KEY=...
#   CRON_SECRET=$(openssl rand -base64 32)  # required if you enable the cron profile
#   DEPLOYMENT_TARGET=self-hosted           # enables Jellyfin / Netflix UI + workers
# Optional: OMDB_API_KEY, IGDB_CLIENT_ID / IGDB_CLIENT_SECRET

# Pull prebuilt image (or omit --pull to build locally with --build)
docker compose --profile cron pull
docker compose --profile cron up -d

# From source instead:
# docker compose --profile cron up --build -d
```

App listens on **http://localhost:3000**. Create an account at `/sign-in`.

Practical notes from a real bring-up:

- **`.env` is required** — Compose mounts `env_file: .env`; copy from `.env.example` before `up`.
- **`DATABASE_URL`** — may stay as the SQLite path for local `npm run dev`; Compose **overrides** it to Postgres inside containers.
- **Ports** — if host `3000` / `5432` are busy, change the left side in `docker-compose.yml` (e.g. `"3100:3000"`, `"5433:5432"`) or use a local `docker-compose.override.yml`. Keep container ports `3000` / `5432`. Set `AUTH_URL` to the URL you actually open (e.g. `http://localhost:3100`).
- **First boot** — `app` runs `prisma generate` + `db push` before Next listens; wait until `docker compose logs app` shows the server ready.
- **Sign-in without SMTP** — verification links are printed in `app` logs. For a private smoke box only, set `ALLOW_UNVERIFIED_SIGNIN=1`. Prefer real `SMTP_*` for anything shared.
- **Cron** — do not set `CRON_BASE_URL` to a host `localhost` / `127.0.0.1` URL; Compose hardcodes `http://app:3000` for the worker.
- **Hub arch** — published `1.0` tags are **linux/arm64**; on amd64 run `docker compose build` instead of relying on `pull`.

Useful profiles (see DEPLOY.md):

| Profile | Worker | Purpose |
| --- | --- | --- |
| `cron` | `worker/cron-runner.ts` | Nightly completion + calendar + imdb-metadata jobs |
| `jellyfin` (alias `jellyfin-sync`) | `worker/jellyfin-sync.ts` | Poll Jellyfin sessions / resume (add the server in Settings → Jellyfin) |
| `netflix` | `worker/netflix-sync.ts` | Headless Netflix history import |
| `periodic-sync` | `worker/periodic-sync.ts` | Simkl / MAL re-import |

## Configuration

Minimum for a working instance:

| Variable | Dev (SQLite) | Docker |
| --- | --- | --- |
| `DATABASE_URL` | `file:./prisma/dev.db` | set by Compose to Postgres |
| `AUTH_SECRET` | required | required (do not keep the Compose default) |
| `AUTH_URL` | `http://localhost:3000` | public URL of the app |
| `TMDB_API_KEY` | required | required |

Full list: [`.env.example`](./.env.example). Feature deep-dives:

- [Auth](./docs/auth.md) · [Jellyfin](./docs/jellyfin-sync.md) · [Netflix](./docs/netflix-sync.md)
- [Webhooks](./docs/webhooks.md) · [Radarr](./docs/radarr-sync.md) · [Widget](./docs/widget.md)
- [MCP server](./docs/mcp-server.md) · [Notifications](./docs/notifications.md)

## Quality

```bash
npm run typecheck
npm test
npm run test:e2e   # needs TMDB_API_KEY + `npm run build`
```

## License

MIT
