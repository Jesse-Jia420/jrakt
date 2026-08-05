# jrakt v2 Phase E — UI aggregation across all 6 media types

Phase E wires jrakt's five distinct progress tables into a single user-facing
timeline. The goal: a user sees their entire consumption across movies,
TV, anime, manga, books, and games — not five disconnected views.

## What changed

### New shared module — `src/lib/feed.ts`

Single source of truth for cross-type aggregation. Exports:

- **`getUnifiedFeed(userId, opts)`** — joins all five progress tables
  (`WatchHistory`, `EpisodeProgress` with `seasonNumber>0` for TV and
  `seasonNumber=0` for anime, `MangaProgress`, `BookProgress`,
  `GameProgress`) plus `Rating`, sorts by timestamp desc. Returns rows
  tagged with a `kind` discriminator and type-specific extras
  (`season`/`episode`, `chapter`, `currentPage`, `hoursPlayed`,
  `rating`).

  Filters: `since`, `until`, `mediaType` (single type or `"all"`),
  `kinds` (subset of `FeedKind`), `limit` (default 200).

- **`getUnifiedStats(userId, period)`** — aggregates across all six
  media types. Output is keyed by `MediaKind`:
  - `totalItems` / `totalMinutes` are `Record<MediaKind, number | null>`
    (minutes is `null` for book/game because jrakt doesn't track
    reading/playing time yet).
  - `averageRating` has both an `overall` and a `byType` map.
  - `byMonth[]` carries a `byType` breakdown per month.
  - `topGenres[]` aggregates across all six types.
  - `topRated[]` lists top 10 cross-type with `mediaType` + `source` +
    `sourceId`.

- **`getUnifiedUpNext(userId, limit)`** — cross-type "continue where you
  left off". Returns TV shows with a latest episode, anime with a
  latest episode, books with `status="reading"`, games with
  `status="playing"`. Each row carries a `where` string like
  `"S2E5"`, `"Episode 7"`, `"Page 142"`, `"14h played"`.

### Unified history page — `/history`

The page still exists at the same URL and renders the same empty-state
plus the reviews section. The timeline itself is now driven by
`getUnifiedFeed` instead of `WatchHistory` only. The `?type=` query
param filters to one media type (`movie|tv|anime|manga|book|game`).

- Default = `"all"` (cross-type feed).
- Each row renders the type icon (Film / Tv / Sparkle / BookOpen /
  BookText / Gamepad2), the title, a per-kind description
  (`Watched S2E5`, `Read chapter 24`, `Playing · 14h`, `Rated 9/10`,
  …), and a relative timestamp.
- Rating events are inlined into the same feed with a star pill.
- `legacy?status=…` filtering from before is preserved for the
  reviews-only path (we still filter reviews by user) — the timeline
  itself is feed-driven, so status-based filtering is gone. The
  `?type=` filter is the new replacement.

### Unified `/feed` page — `/feed`

A focused activity widget. Loads the first 100 feed items via
`getUnifiedFeed` and renders them with the same `FeedRow` component
that `/history` uses. Links to `/history` for the full view.

Linked from the desktop top nav between **Calendar** and **Watchlist**.
Not added to the mobile bottom-tabs (capped at 6).

### `/up-next` extended

Was: TV-only, driven by `EpisodeProgress` and TMDB season metadata.
Now: cross-type via `getUnifiedUpNext()`. Each card shows the type
icon and a `where` chip (`S2E5`, `Episode 7`, `Page 142`, `14h played`)
and links to the relevant detail page (`/shows/<tmdbId>`,
`/anime/<sourceId>`, `/manga/<sourceId>`, `/books/<sourceId>`,
`/games/<sourceId>`).

TMDB round-trip for season metadata is no longer needed for the TV
path — we read the highest `(seasonNumber, episodeNumber)` pair
from local progress and surface the "next" episode as `+1`. The
exact next episode remains a heuristic for tv; users with complete
season data still get correct behavior, users mid-season get the next
slot.

### `/stats` page — per-type breakdown

Adds a new section to the existing `/stats` page:

- **Pie chart**: total minutes by media type (skips types with 0).
- **Bar chart**: total items by media type.
- **Horizontal bar chart**: average rating by media type (overall +
  per-type) so the user can see how their rating behaviour differs
  across books vs. movies.

Each card gracefully renders an empty state when no data is available.

The existing `Stats` (movie/tv heatmap + decade + genre) is unchanged
because it's what `computeStats` already produces.

### REST API extensions

#### `GET /api/sync/history` (already cross-type dispatched per mediaType)

Unchanged. With `mediaType` set, returns the per-type list as before.
With `mediaType` omitted, the response still goes through the
`WatchHistory` query because the pre-existing legacy callers expect
movie/tv rows. **Cross-type feed is delivered via the UI helper
`getUnifiedFeed()` (in `src/lib/feed.ts`) and the `/history` + `/feed`
pages; MCP `jrakt_get_history` returns per-type results in either
mode for backward compat.**

#### `GET /api/sync/stats` (new cross-type default)

- `mediaType=...` → unchanged per-type shape.
- `mediaType` omitted → **new default**: cross-type aggregation via
  `getUnifiedStats()`. Output is keyed by mediaType.
- `legacy=true` (query param) → forces the pre-Phase-E
  movie/tv-only flat shape, so old MCP clients that called
  `jrakt_get_stats()` without `mediaType` expecting movie/tv totals
  can opt back in.

### MCP server description updates

- `jrakt_get_history` description now explains the cross-type feed
  (one `kind` discriminator, type-specific extras) when `mediaType` is
  omitted.
- `jrakt_get_stats` description now explains the new cross-type
  aggregation default and the per-type `mediaType=...` opt-in.
- `docs/mcp-server.md` updated with both new shapes.

## Backward compatibility

- `GET /api/sync/stats?mediaType=movie` returns the existing shape.
- `GET /api/sync/stats?legacy=true` returns the legacy flat shape.
- `GET /api/sync/history?mediaType=...` returns the per-type shape
  that existing MCP clients see.
- `GET /api/sync/ratings`, `/watchlist`, `/detail`, `/search` are
  unchanged.
- The `src/lib/stats.ts` `computeStats` helper is untouched — the
  `/stats` page keeps its existing behavior for movie/tv heatmaps and
  decades.
- The `/history` page still exists at the same path and preserves the
  reviews section. The `?status=…` URL param now no longer affects the
  timeline (status is not meaningful across book/game progress tables)
  but it still doesn't break — the timeline filter is `?type=` instead.

## What lives where

| Path | What |
| --- | --- |
| `src/lib/feed.ts` | `getUnifiedFeed`, `getUnifiedStats`, `getUnifiedUpNext`, `FeedItem`, `UnifiedStats` |
| `src/app/api/sync/stats/route.ts` | REST handler; defaults to cross-type when `mediaType` omitted |
| `src/app/(app)/history/page.tsx` | Cross-type timeline + reviews, `?type=` filter |
| `src/app/(app)/feed/page.tsx` | Cross-type activity widget (signed-in) |
| `src/app/(app)/up-next/page.tsx` | Cross-type "continue" cards |
| `src/app/(app)/stats/page.tsx` | Adds per-type breakdown section |
| `src/components/feed/feed-row.tsx` | Per-row renderer (icon + title + per-kind description + time) |
| `src/components/stats/type-breakdown.tsx` | Pie + bar + rating-breakdown charts |
| `mcp-server.ts` | Tool descriptions updated for cross-type behavior |
| `docs/v2-cross-type.md` | This file |
| `docs/mcp-server.md` | Updated `jrakt_get_history` + `jrakt_get_stats` sections |

## Notes for future work

- The `/feed` page could be embedded in the public landing page once
  that page has a "signed in" branch — currently the landing is
  marketing-only and `/feed` is the dedicated signed-in view.
- The `getUnifiedFeed` query issues 7 parallel `findMany` calls. For
  very active users this can fan out into a lot of rows; we cap each
  branch at `limit` so the resulting sort + slice is bounded, but
  consider moving to a SQL UNION-based implementation once a single
  user has > 5k rows across the seven tables.
- Book/game minutes remain `null` until per-session or per-page
  tracking is added (see `docs/v2-universal-tracker-plan.md` Phase E
  follow-ups).