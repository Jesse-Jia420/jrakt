# jrakt MCP server

A Model Context Protocol (MCP) server that lets AI agents query your jrakt
data with natural language. The server is a thin wrapper around jrakt's
REST API and runs as a separate stdio process — no direct database
access.

## What is MCP?

[Model Context Protocol](https://modelcontextprotocol.io) is an
open standard (JSON-RPC over stdio/HTTP) for AI agents to call
structured tools. Claude, Cursor, Aider, OpenClaw, and other agentic
clients can natively discover and invoke MCP servers, which makes
MCP the right fit for "let my AI assistant talk to my own data".

## Why jrakt chose MCP

jrakt is a self-hosted media tracker for movies, TV shows, anime,
manga, books, and (optionally) games. The user wanted to ask their own
AI assistant things like *"what did I watch last month?"* or *"summarize
my 2026 viewing report"*. MCP is:

- **Structured** — every tool has a typed input/output schema, so the
  model can't go off the rails.
- **Local-first** — the server runs alongside Next.js on the same
  machine, talks to jrakt over HTTP, and never exposes data beyond
  what the bearer token allows.
- **Natively supported** — Claude Desktop, Cursor, OpenClaw, and other
  agentic clients configure MCP servers out of the box.

The alternative — copy-pasting SQL queries into chat — doesn't scale and
doesn't give the model clean tool boundaries. MCP it is.

## Install

The MCP server lives at `mcp-server.ts` at the project root. You have
two ways to run it.

### Dev (tsx — recommended during development)

```bash
cd /path/to/jrakt
JRAKT_URL=http://localhost:3000 \
JRAKT_TOKEN=jkt_xxx... \
pnpm dlx tsx mcp-server.ts
```

or via the npm script:

```bash
JRAKT_URL=http://localhost:3000 JRAKT_TOKEN=jkt_xxx... pnpm run mcp:dev
```

### Prod (compiled)

```bash
cd /path/to/jrakt
pnpm run mcp:build       # outputs dist/mcp-server.js + dist/package.json ({"type":"module"})
JRAKT_URL=… JRAKT_TOKEN=… ./dist/mcp-server.js
```

The compiled `dist/mcp-server.js` is exposed as the `jrakt-mcp` bin
entry, so once compiled globally linked (`npm link` or `npm install -g
/path/to/jrakt`) the server is on `PATH` as `jrakt-mcp`.

## Configure in clients

All clients want the same thing: the command, the args, and the env.

### Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS)

```json
{
  "mcpServers": {
    "jrakt": {
      "command": "pnpm",
      "args": ["dlx", "tsx", "/path/to/jrakt/mcp-server.ts"],
      "env": {
        "JRAKT_URL": "http://localhost:3000",
        "JRAKT_TOKEN": "jkt_xxx..."
      }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "jrakt": {
      "command": "pnpm",
      "args": ["dlx", "tsx", "/path/to/jrakt/mcp-server.ts"],
      "env": {
        "JRAKT_URL": "http://localhost:3000",
        "JRAKT_TOKEN": "jkt_xxx..."
      }
    }
  }
}
```

### OpenClaw / Aider / other

OpenClaw configuration uses the same shape — a `command` plus `env`. Use
`pnpm dlx tsx /path/to/jrakt/mcp-server.ts` for the command and the env
vars below.

## Required environment

| Variable       | Required | Default                   | Notes                                              |
| -------------- | -------- | ------------------------- | -------------------------------------------------- |
| `JRAKT_URL`    | No       | `http://localhost:3000`   | Base URL of your running jrakt instance.           |
| `JRAKT_TOKEN`  | **Yes**  | —                         | SyncToken from Settings → Sync API tokens.        |

Generate the token in **Settings → Sync API tokens → Create token**. Copy
the raw token (it is shown once) and pass it via env. Do not commit it.

## Tools

All tools are JSON-only — they return structured text. The MCP client
(Claude/etc.) is responsible for formatting the answer for the user.

The `mediaType` enum is the v2 set:

```
'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game'
```

Every value is live: `game` routes through IGDB (search returns an
empty list if `IGDB_CLIENT_ID`/`IGDB_CLIENT_SECRET` aren't set,
and `jrakt_get_detail` returns `501 not_configured` for the same
reason).

### `jrakt_get_history`

List items from the user's watch history within a date window. Anime
returns `EpisodeProgress` (where `seasonNumber=0`), manga returns
`MangaProgress`, book returns `BookProgress`, game returns
`GameProgress`.

When `mediaType` is **omitted**, the response is a **cross-type feed**:
each item carries a `kind` discriminator
(`'movie_watched' | 'tv_episode' | 'anime_episode' | 'manga_chapter'
| 'book_progress' | 'game_progress'`) and type-specific extras
(`season`/`episode`, `chapter`, `currentPage`, `hoursPlayed`). The
output `mediaType` field follows the same v2 enum.

```ts
input: {
  since?: string,        // ISO datetime, default = 30 days ago
  until?: string,        // ISO datetime, default = now
  mediaType?: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
                       // omit for cross-type feed
  limit?: number         // 1..1000, default 100
}
output: {
  items: Array<{
    title: string,
    mediaType: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
    // kind is set on every row; per-type routes also keep kind for
    // forward-compat callers.
    kind: 'movie_watched' | 'tv_episode' | 'anime_episode'
        | 'manga_chapter' | 'book_progress' | 'game_progress',
    // For movie/tv source="tmdb", `tmdbId` is set (legacy); for v2 sources
    // set `source` + `sourceId` instead.
    source: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb',
    sourceId: string,
    tmdbId?: number,
    watchedAt: string,    // ISO
    rating?: number,      // 1..10 (only on `rating` events)
    runtime?: number,     // minutes
    genres?: string[],
    // type-specific extras (only present on the relevant kind)
    season?: number,        // tv
    episode?: number,       // tv, anime
    chapter?: number,       // manga
    currentPage?: number,   // book
    bookStatus?: string,    // book
    hoursPlayed?: number,   // game
    gameStatus?: string,    // game
    plays?: number          // re-watch / re-read counter
  }>,
  count: number
}
```

### `jrakt_get_watchlist`

List items on the user's watchlist.

```ts
input: {
  mediaType?: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
  limit?: number
}
output: {
  items: Array<{
    title: string,
    source: 'tmdb' | 'anilist' | 'openlibrary',
    sourceId: string,
    tmdbId?: number,        // only set when source === "tmdb"
    mediaType: string,
    addedAt: string,        // ISO
    status: string          // 'queued' or a ShowStatus value
  }>,
  count: number
}
```

### `jrakt_get_ratings`

List the user's ratings, optionally filtered by score, recency, or
media type.

```ts
input: {
  minRating?: number,        // 1..10
  since?: string,            // ISO
  mediaType?: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
  limit?: number
}
output: {
  items: Array<{
    title: string,
    source: 'tmdb' | 'anilist' | 'openlibrary',
    sourceId: string,
    tmdbId?: number,          // only set when source === "tmdb"
    mediaType: string,
    rating: number,           // 1..10
    ratedAt: string           // ISO
  }>,
  count: number
}
```

### `jrakt_get_stats`

Aggregated stats over a window. When `mediaType` is **omitted** the
response aggregates **across all six media types** — the response
shape is keyed by mediaType so the MCP host can show per-type
breakdowns and a cross-type total. When `mediaType` is provided, the
response is the per-type flat shape (`totalItems` etc. are numbers for
that single type) — same as before.

For v2 media types the source table changes (anime → `EpisodeProgress`,
manga → `MangaProgress`, book → `BookProgress`, game → `GameProgress`).
`totalMinutes` is `null` for book and game because we don't track
reading/playing time.

```ts
input: {
  period: 'last_30_days' | 'last_quarter' | 'last_year' | 'ytd' | 'all',
  mediaType?: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
                // omit for cross-type aggregation
  legacy?: 'true' | 'false'  // optional: force the legacy movie/tv shape
                                // even when mediaType is omitted
}

// Cross-type output (mediaType omitted):
output: {
  totalItems: {
    movie: number, tv: number, anime: number, manga: number,
    book: number, game: number
  },
  totalMinutes: {
    movie: number, tv: number, anime: number, manga: number,
    book: number | null,  // null: no reading time tracked
    game: number | null   // null: no play time tracked at session level
  },
  averageRating: {
    overall: number,
    byType: {
      movie: number, tv: number, anime: number, manga: number,
      book: number, game: number
    }
  },
  byMonth: Array<{
    month: string, // YYYY-MM
    byType: {
      movie: number, tv: number, anime: number, manga: number,
      book: number, game: number
    }
  }>,
  topGenres: Array<{ genre: string, count: number }>,
  topRated: Array<{
    title: string,
    rating: number,
    mediaType: string,
    source?: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb',
    sourceId?: string,
    tmdbId?: number
  }>
}

// Per-type output (mediaType set, or legacy=true):
output: {
  totalItems: number,
  totalMinutes: number | null,
  averageRating: number,
  byMonth: Array<{ month: string, count: number, minutes: number }>,
  topGenres: Array<{ genre: string, count: number }>,
  topRated: Array<{ title: string, rating: number, source?, sourceId?, tmdbId?: number }>
}
```

### `jrakt_search`

Search across media types:

| `mediaType` | Provider       |
| ----------- | -------------- |
| `movie`     | TMDB           |
| `tv`        | TMDB           |
| `anime`     | AniList (ANIME) |
| `manga`     | AniList (MANGA) |
| `book`      | OpenLibrary    |
| `game`      | IGDB           |

```ts
input: {
  query: string,
  mediaType?: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game'
}
output: {
  items: Array<{
    source: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb',
    sourceId: string,
    tmdbId?: number,        // only set when source === "tmdb" (backward-compat)
    title: string,
    mediaType: string,
    year?: number | null,
    posterPath?: string | null,
    overview?: string | null
  }>
}
```

### `jrakt_get_detail`

Full detail for any media item. The `id` is a source-specific string:

| `mediaType` | `id` shape                              |
| ----------- | --------------------------------------- |
| `movie` / `tv` | numeric TMDB id (legacy `tmdbId` also works) |
| `anime` / `manga` | numeric AniList id                  |
| `book`      | OpenLibrary work key, e.g. `'OL45804W'`  |
| `game`      | numeric IGDB id                         |

```ts
input: {
  id: string,             // source-specific id (string)
  mediaType: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game'
}
output: {
  mediaType: string,
  source: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb',
  sourceId: string,
  tmdbId?: number,        // only when source === "tmdb"
  // ...provider-shaped fields pass through verbatim
}
```

The MCP layer forwards whatever the source returns (TMDB's full payload,
AniList's `Media` object, OpenLibrary's work object, …) so the host LLM
sees every field the source provides.

### `jrakt_list_lists`

List the user's custom collections.

```ts
input: {}
output: {
  items: Array<{
    id: string,
    name: string,
    description?: string,
    isPublic: boolean,
    itemCount: number,
    updatedAt: string
  }>,
  count: number
}
```

### `jrakt_generate_report`

Structured report for a period. The MCP host (Claude/etc.) turns this
into prose; the server does no LLM work itself.

```ts
input: {
  period: 'YYYY' | 'YYYY-MM' | 'last_30_days' | 'last_year' | 'all',
  mediaType?: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
  format: 'summary' | 'detailed' | 'narrative'  // accepted for forward-compat
}
output: {
  period: { start: string, end: string },
  totals: { count: number, totalMinutes: number | null, averageRating: number },
  highlights: string[],
  byMonth?: Array<{ month: string, count: number, minutes: number }>,
  topItems: Array<{ title: string, rating: number, count: number, source?, sourceId?, tmdbId?: number }>,
  topGenres: Array<{ genre: string, count: number }>,
  unrated: number,
  comparison?: { vsPriorPeriod: { countDelta: number, minutesDelta: number } }
}
```

## Write tools

The server also exposes **eight mutating tools** so an AI assistant can
maintain your library over MCP — delete stray entries, dedupe a Trakt
import, mark a title watched, rate it, add it to a watchlist, or create
a new collection.

**All write tools require a `JRAKT_TOKEN` whose underlying `SyncToken`
has the `write` scope.** Tokens created today ship with
`read,write,sync` by default, so no token rotation is required — but if
you ever rotate to a read-only token the write tools will return 401.

Every write tool covers **all 6 media types** (movie, tv, anime, manga,
book, game) and their respective data sources (TMDB, AniList,
OpenLibrary, IGDB). The `source` field is mandatory on every call so
the server can route the `sourceId` to the right index:

| `source`      | mediaType compatibility         | `sourceId` shape                  |
| ------------- | ------------------------------- | --------------------------------- |
| `tmdb`        | `movie`, `tv`                   | numeric TMDB id (string)          |
| `anilist`     | `anime`, `manga`                | numeric AniList id                |
| `openlibrary` | `book`                          | work key, e.g. `'OL45804W'`       |
| `igdb`        | `game`                          | numeric IGDB id                   |
| `manual`      | any (e.g. user-typed records)   | freeform                          |

When a `MediaItem` isn't cached locally the write routes will upsert
a placeholder row from the `(source, sourceId, mediaType)` tuple so
the FK is valid; opening the detail page afterwards fills in the
real metadata via the existing `cacheMediaItem` / `upsertMediaItem`
flow.

### `jrakt_delete_history_entry`

Delete a single `WatchHistory` row by id. Returns 404 for ids that
don't exist or don't belong to the user (we don't distinguish — the
former leaks existence of someone else's id).

```ts
input: { id: string }   // WatchHistory row id (from jrakt_get_history)
output: { ok: true, deleted: 1, id: string }
```

### `jrakt_dedupe_history`

Deduplicate the user's `WatchHistory` rows.

- Default mode (`fuzzyWindowMinutes: 0`) groups by
  `(mediaItemId, watchedAt)` — same media, same exact timestamp —
  and keeps the row with the smallest id (oldest by cuid prefix);
  deletes the rest.
- Fuzzy mode (`fuzzyWindowMinutes > 0`) handles Trakt-style imports
  where the same rewatch arrives with timestamps that differ by a
  few seconds/minutes: two rows for the same media are considered
  duplicates when their `watchedAt` is within `±fuzzyWindowMinutes`
  of a kept anchor.

Always run with `dryRun: true` first to preview, then call again
with `dryRun: false` to commit. The response shape is identical in
both modes so the caller can `dryRun → inspect → dryRun: false`.

```ts
input: {
  dryRun?: boolean,            // default true — doesn't delete
  fuzzyWindowMinutes?: number  // default 0; max 1440 (24h)
}
output: {
  removed: number,
  kept: number,
  removedIds: string[],
  keptSample: string[],        // first 25 kept ids
  dryRun: boolean,
  fuzzyWindowMinutes: number
}
```

#### Example: clear all duplicate Odyssey entries

User: *"Clear those 9 duplicate Odyssey entries."*

```ts
// 1. Preview
jrakt_dedupe_history({ dryRun: true })
// → { removed: 9, kept: 183, removedIds: [...], ... }

// 2. Inspect removedIds — make sure they all look like the same movie.

// 3. Commit
jrakt_dedupe_history({ dryRun: false })
```

If the duplicates have slightly different timestamps (e.g. the import
ran twice with a few seconds between runs), bump the window:

```ts
jrakt_dedupe_history({ dryRun: true, fuzzyWindowMinutes: 5 })
```

### `jrakt_upsert_rating`

Upsert a 1–10 rating on `(userId, mediaItemId)`. If the `MediaItem`
isn't cached, a placeholder row is upserted.

```ts
input: {
  source: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb' | 'manual',
  sourceId: string,
  mediaType: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
  score: number,        // 1..10
  watchedAt?: string    // ISO datetime, default = now()
}
output: {
  ok: true,
  ratingId: string,
  mediaItemId: string,
  score: number,
  ratedAt: string       // ISO
}
```

### `jrakt_mark_watched`

Append a `WatchHistory` row for a movie or tv item. Currently limited
to `mediaType: 'movie' | 'tv'` (other types have richer progress flows
— episode, chapter, page — that aren't covered by "mark watched"
semantics). Source must be `tmdb`.

```ts
input: {
  source: 'tmdb',                                // enforced
  sourceId: string,
  mediaType: 'movie' | 'tv',                     // enforced
  watchedAt?: string                             // ISO datetime, default = now()
}
output: {
  ok: true,
  historyId: string,
  mediaItemId: string,
  watchedAt: string                              // ISO
}
```

### `jrakt_add_to_watchlist` / `jrakt_remove_from_watchlist`

Add or remove an item from the user's **default watchlist** for the
given `mediaType`. After the watchlist-unification migration the
default watchlist is a `CustomList` with `isDefault=true` (e.g.
*"Movies: Watchlist"*) — adding here creates a `ListEntry` on that
list.

```ts
// Add
input: {
  source: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb' | 'manual',
  sourceId: string,
  mediaType: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game'
}
output: { ok: true, listEntryId: string, mediaItemId: string }

// Remove — idempotent; returns { removed: 0 } if the item wasn't on the list
output: { ok: true, removed: number, mediaItemId: string }
```

### `jrakt_create_list`

Create a new custom list. `mediaType` is metadata only (the
`CustomList` table doesn't carry a media type column) but every
write tool asks for it for parity. Duplicate names return 409.

```ts
input: {
  name: string,                                  // 1..80 chars, unique per user
  description?: string,
  mediaType: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game',
  isPublic?: boolean                             // default false
}
output: { ok: true, listId: string, name: string, mediaType: string }
```

### `jrakt_add_to_list`

Add a media item to a specific `CustomList` by id. The list must
belong to the authenticated user — calling with another user's
`listId` returns 404. Idempotent (the `(customListId, mediaItemId)`
unique constraint covers re-adds).

```ts
input: {
  listId: string,                                // CustomList id (from jrakt_create_list)
  source: 'tmdb' | 'anilist' | 'openlibrary' | 'igdb' | 'manual',
  sourceId: string,
  mediaType: 'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game'
}
output: { ok: true, listId: string, listEntryId: string, mediaItemId: string }
```

## v2 media types

Most tools accept the v2 `mediaType` enum (`movie | tv | anime | manga |
book | game`). Each value routes to a different source — the REST
endpoint never queries a source directly, so MCP clients see one
unified tool surface.

| `mediaType` | Metadata source | Progress table           | Search/detail?               |
| ----------- | --------------- | ------------------------ | ---------------------------- |
| `movie`     | TMDB            | `WatchHistory`           | `tmdb.movieDetail(tmdbId)`   |
| `tv`        | TMDB            | `WatchHistory` + `EpisodeProgress` | `tmdb.tvDetail(tmdbId)` |
| `anime`     | AniList         | `EpisodeProgress` (`seasonNumber=0`) | `anilist.detail(id, "ANIME")` |
| `manga`     | AniList         | `MangaProgress`          | `anilist.detail(id, "MANGA")` |
| `book`      | OpenLibrary     | `BookProgress`           | `openlibrary.work(key)`      |
| `game`      | IGDB            | `GameProgress`           | `igdb.search` / `igdb.detail(id)` |

Where to find the implementations:

- **`src/app/api/sync/{search,detail,history,watchlist,stats,ratings}/route.ts`** —
  REST handlers, with v2 source-aware branches per route.
- **`src/lib/sources/anilist.ts`** — AniList GraphQL adapter (search, detail,
  popular, topRated, seasonal).
- **`src/lib/sources/openlibrary.ts`** — OpenLibrary adapter (search, byISBN,
  work, normalizeOpenLibrary).
- **`src/lib/sources/igdb.ts`** — IGDB v4 adapter (search, detail, popular,
  topRated, upcoming). Returns `IGDBNotConfiguredError` when
  `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` env vars are unset, which
  the search/detail endpoints gracefully degrade to `[]` / `501`.

## Example prompts

These are the kinds of questions the MCP server is designed to answer:

- *"What movies did I watch last month?"* → `jrakt_get_history({ since: '…30d…' })`.
- *"Show me my 2026 watching trends."* → `jrakt_get_stats({ period: 'ytd' })`.
- *"Generate my 2026 annual report."* → `jrakt_generate_report({ period: '2026' })`.
- *"Find me sci-fi movies I rated above 8."* → `jrakt_get_history` + filter
  by `genres contains 'Sci-Fi'` and `rating >= 8` in the prompt layer; or
  `jrakt_search({ query: 'sci-fi' })` followed by per-title ratings.
- *"What's still on my watchlist that I haven't started?"* → `jrakt_get_watchlist`
  filtered to `status === 'queued'`.
- *"Tell me about The Bear."* → `jrakt_search({ query: 'The Bear' })` then
  `jrakt_get_detail({ id: tmdbId, mediaType: 'tv' })`.
- *"What manga did I read last month?"* → `jrakt_get_history({ mediaType: 'manga', since: '…30d…' })`.
- *"Find me sci-fi books rated above 4 stars."* → `jrakt_search({ query: 'sci-fi', mediaType: 'book' })`
  then `jrakt_get_history({ mediaType: 'book' })` filtered by rating.
- *"Generate my 2026 anime report."* → `jrakt_generate_report({ period: '2026', mediaType: 'anime' })`.

## Security

A few rules worth being explicit about:

- **Token scoping.** Sync tokens are created with `read,write,sync`
  scopes by default. If you only want to use MCP for read-only querying,
  revoke the token and create a new one with `read` only — jrakt does
  not yet expose scope-aware MCP routing, so today a leaked token can
  call any sync endpoint. Treat it like a database password.
- **Network exposure.** jrakt must be reachable from where the MCP
  server runs. Default `JRAKT_URL=http://localhost:3000` assumes the
  MCP server is on the same host as jrakt. If you run the MCP server on
  a different machine, set `JRAKT_URL` to a reachable address — but
  remember that the bearer token is then transmitted over that network,
  so use HTTPS and a reverse proxy in front of jrakt in that case.
- **The MCP server is local-only.** It communicates with the host AI
  client over stdio (or, in future, a local HTTP port). It does not
  accept inbound connections from the network.
- **Never commit `JRAKT_TOKEN`.** Add `.env` to `.gitignore` if it
  isn't already.

## Backed by these REST endpoints

The MCP server doesn't talk to the database directly — every tool is a
thin client over jrakt's `/api/sync/*` routes. The endpoints backing
each tool:

| MCP tool              | jrakt endpoint                              |
| --------------------- | ------------------------------------------- |
| `jrakt_get_history`   | `GET /api/sync/history`                     |
| `jrakt_get_watchlist` | `GET /api/sync/watchlist`                   |
| `jrakt_get_ratings`   | `GET /api/sync/ratings`                     |
| `jrakt_get_stats`     | `GET /api/sync/stats`                       |
| `jrakt_search`        | `GET /api/sync/search`                      |
| `jrakt_get_detail`    | `GET /api/sync/detail`                      |
| `jrakt_list_lists`    | `GET /api/sync/lists`                       |
| `jrakt_generate_report` | `GET /api/sync/report`                    |
| `jrakt_delete_history_entry` | `POST /api/sync/history/delete`       |
| `jrakt_dedupe_history` | `POST /api/sync/history/dedupe`            |
| `jrakt_upsert_rating` | `POST /api/sync/ratings/upsert`              |
| `jrakt_mark_watched`  | `POST /api/sync/history/mark-watched`       |
| `jrakt_add_to_watchlist` | `POST /api/sync/watchlist/add`            |
| `jrakt_remove_from_watchlist` | `POST /api/sync/watchlist/remove`  |
| `jrakt_create_list`   | `POST /api/sync/lists/create`                |
| `jrakt_add_to_list`   | `POST /api/sync/lists/{listId}/add`         |

All endpoints require `Authorization: Bearer <JRAKT_TOKEN>` and are
rate-limited to 60 requests/min/user.