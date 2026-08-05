# jrakt — Product Roadmap

## Positioning

**Personal-first Trakt alternative. Letterboxd-flavored UI, Trakt-grade tracking, no social pressure.**

jrakt is for the kind of person who keeps a list. They don't want activity feeds,
friend comparisons, or public shout walls — they want a beautiful, private,
deeply functional record of what they've watched, what they want to watch, and
what their taste says about them.

We compete on **UI quality, mobile experience, and Chinese-language support**,
not on social network effects. The Trakt sync API (`jkt_*` tokens) is our
extension surface — third-party scrobblers, Plex/Kodi plugins, and personal
scripts integrate via REST, not via a curated app marketplace.

### Anti-goals

- No social graph (no friends, no follows, no activity feed)
- No public shouts / threaded comments
- No community trending lists
- No list collaboration
- No ads, no data sales, no engagement metrics
- No paid tier — single feature set for everyone

### Out-of-scope (for now)

These are Trakt features we deliberately do NOT build:

- Trakt VIP (no premium tier)
- iCal / RSS feeds (use the REST API instead)
- OAuth application authorization (personal access tokens are sufficient)
- Import from CSV / JSON (REST API is the official migration path)

---

## Phase 1 — Close the hardcore-tracker gap (4–6 weeks)

The minimum bar for "Trakt alternative." Each item below is a hard blocker.

### 1.1 Show season/episode tracking

**The biggest current gap.** Movies are first-class; TV shows are second-class.

- Extend Prisma schema: `EpisodeProgress { userId, mediaItemId, seasonNumber, episodeNumber, watchedAt, plays }` with unique constraint `(userId, mediaItemId, season, episode)`.
- New routes:
  - `/shows/[id]/seasons/[n]` — season detail with episode grid (poster thumbs, watched checkmarks, ratings)
  - `/up-next` — "what to watch next" across all in-progress shows
- New server actions: `markEpisodeWatched`, `rateEpisode`, `bulkMarkSeasonWatched`
- Sync API: extend `/api/sync/history` to accept episodes with `{tmdbId, mediaType:"tv", season, episode, watchedAt}`.
- TMDB client: add `tvSeason(tvId, seasonNumber)` returning full episode list with `still_path` for thumbnails.
- UI: episode card shows S##E## + title + still + watched indicator + rating pill.

### 1.2 Scrobble API (the Trakt moat) — DONE

**What makes Trakt irreplaceable.** Without this we're just a manual tracker.

- New endpoints (REST, under `/api/scrobble/`):
  - `POST /api/scrobble/start` — body `{tmdbId, mediaType, progress}` → returns `id`
  - `POST /api/scrobble/pause` — body `{id, progress}`
  - `POST /api/scrobble/stop` — body `{id, progress}` → if `progress >= 80`, auto-create a WatchHistory entry
- Per-user rate limit: 600 req/hour (vs 60 for sync endpoints) — scrobble is high-frequency.
- Reference implementation: a tiny `scrobble-cli` npm package that wraps Plex/Kodi JSON-RPC → jrakt REST, so power users can plug it in without writing code.

### 1.3 Calendar — DONE

**Why people open Trakt daily.** "When does the next episode of X air?"

- New route: `/calendar` — three views:
  - "My shows" — only shows the user is watching/has in progress, with air dates
  - "All shows" — global upcoming premieres/finales
  - "Movies" — theatrical + streaming release dates for the next 60 days
- New server endpoints (mirrors Trakt API):
  - `GET /api/calendar/my/shows?days=14`
  - `GET /api/calendar/all/shows?days=14`
  - `GET /api/calendar/movies?days=30`
- Data: TMDB `tv/{id}/season/{n}` for known seasons; for "all shows" use TMDB `/tv/on_the_air` + a cron job to refresh weekly.

### 1.4 Watch Now (streaming availability) — DONE (detail pages + country setting)

**The single most-requested feature in 2025+ Trakt forums.**

- Use TMDB `/movie/{id}/watch/providers` and `/tv/{id}/watch/providers` (covers ~150 countries).
- Cache provider data aggressively (TMDB updates weekly).
- Detail page: render "Where to watch" pill bar with provider logos (Netflix / Disney+ / Prime / Apple TV+ etc.).
- List pages: filter chip "Streaming on [provider]" — only meaningful if user picks a country. *(list filters deferred)*
- User setting: preferred country (defaults from Accept-Language header or IP geo).
- **Out of scope**: deep-links into specific services (Trakt doesn't do this either).

### 1.5 Fix toaster SSR crash — DONE

**Pre-existing bug** — `useToast` throws "must be inside <Toaster />" during SSR, breaks `/movies/[id]`, `/shows/[id]`, list edit pages.

- One-line fix in `src/components/ui/toaster.tsx`: `useToast()` returns a no-op `{push: () => {}}` when context is null instead of throwing.
- Trivial; do this first.

---

## Phase 2 — Power-user surfaces (2–3 weeks)

### 2.1 Dynamic Lists (saved filters) — DONE

**Trakt VIP's killer feature.** "Show me all sci-fi I haven't seen, rated above 7, before 1990."

- New route: `/lists/dynamic/new`
- Filter builder UI: include/exclude genres, year range, runtime range, min TMDB rating, watched status, rating status, custom list membership.
- Stored as `DynamicList { id, userId, name, query (JSON), createdAt }`.
- Evaluation: SQL-ish via Prisma joins against `MediaItem` + `WatchHistory` + `Rating`. For complex joins, fall back to in-memory filter after a `findMany` of user's media + TMDB enrichment.
- Limits: 5 dynamic lists per user (matches Trakt free tier).

### 2.2 Notes on items — DONE

**Schema already has the field, UI doesn't.**

- `WatchlistItem.note`, `ListEntry.note`, and new `MediaItemNote { userId, mediaItemId, body, createdAt }`.
- Editable inline in list rows and on detail pages (private to user, not social).

### 2.3 Year-in-Review — DONE

**Trakt VIP's retention hook.** "Your year in movies."

- New route: `/year-in-review/[year]` (auto-generated each January).
- Sections: total watched, busiest month, longest streak, top genres, decade balance, a single "your #1 film of the year" highlight.
- Pure functions in `lib/stats.ts` already provide 80% of the inputs.
- Visual: scrollable Story-style full-screen sections (one section per viewport height) — Letterboxd-style.

---

## Phase 3 — Privacy / data sovereignty (1 week)

### 3.1 Data import / export — DONE

- `GET /api/me/export.json` — full dump of all user data (Trakt-compatible shape where possible).
- `POST /api/me/import.json` — accepts Trakt-format JSON, merges intelligently.
- UI: `/settings/data` page with both buttons + last-export timestamp.

### 3.2 Account deletion — DONE

- `DELETE /api/me` — cascade-delete all user data, return confirmation.
- UI: `/settings/account` red "Delete account" button with typed-confirmation step.

---

## Phase 4 — Ship it (1 week)

### 4.1 Production deployment — DONE

- Postgres migration (current SQLite uses JSON-stringified arrays).
- Dockerfile + docker-compose for self-hosted (Postgres + Next.js standalone build).
- `DEPLOY.md` with both Docker and one-click deploy options (Vercel + Postgres provider of choice).

### 4.2 Quality — DONE

- Playwright E2E: login → mark episode watched → see in history → see on calendar.
- Sentry for error tracking (server + client).
- GitHub Actions: typecheck + test + build on every PR.

---

## Stretch ideas (Phase 5+, only if traction)

- **LLM-driven recommendations** — replace `/discover` weighted algorithm with an LLM that ingests the user's rating history and explains *why* each recommendation fits. Requires MiniMax API access.
- **Plex plugin** — official Trakt Scrobbler equivalent.
- **iOS / Android via Capacitor** — wrap the PWA in a native shell for App Store distribution. Code reuse ~95%.
- **WebSocket-based multi-device sync** — when you mark something watched on your phone, your TV's open tab updates in <1s. Needs Postgres LISTEN/NOTIFY or Redis pub/sub.

---

## Open questions for the user

1. **Phase 1 priority order** — is episode tracking the right first item, or would you rather start with scrobble (more public-facing but harder to use without a client)?
2. **Calendar "all shows" data source** — TMDB `/on_the_air` covers ~500 shows but is sparse for niche content. Acceptable trade-off?
3. **Watch Now country** — let users pick, or auto-detect once? Country switching affects the entire app, not just one filter.
4. **Year-in-Review** — every year auto-generate, or opt-in?
5. **Self-host vs SaaS** — should deployment docs prioritize one?