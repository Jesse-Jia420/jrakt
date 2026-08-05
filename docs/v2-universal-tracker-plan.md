# jrakt v2 — Universal media tracker

Date: 2026-08-05
Decision: Make jrakt the self-hosted "track everything you consume" tool.

## Type scope (v2)

| Type | Source | Priority | Phase |
|---|---|---|---|
| Movies | TMDB | already done | — |
| TV Shows | TMDB | already done | — |
| **Anime** | AniList (GraphQL) | high | B |
| **Manga** | AniList | high | B |
| **Books** | OpenLibrary | high | B |
| **Games** | IGDB | medium | C |
| Music (albums + tracks) | MusicBrainz | medium | later |
| Board Games | BGG XML API | low | later |
| Podcasts | Podcast Index | low | later |
| Audiobooks | share schema with Books | later | — |

Out of scope (deliberately): TikTok/short video (no API, no semantics), AV (legal
risk, sparse metadata), news (consumption cycle too short), fitness/learning
(not "consumption"), live events for now.

## Architectural change: MediaItem refactor

Today: `MediaItem` is keyed on `(tmdbId, mediaType)` — TMDB-centric.

After refactor: `MediaItem` keyed on `(source, sourceId)` — source-agnostic.

```prisma
model MediaItem {
  id            String   @id @default(cuid())
  source        String   // "tmdb" | "anilist" | "openlibrary" | "igdb" | "manual" | ...
  sourceId      String   // id in that source (TMDB id, AniList id, ISBN, etc.)
  mediaType     String   // "movie" | "tv" | "anime" | "manga" | "book" | "game" | ...
  title         String
  originalTitle String?
  overview      String?
  posterPath    String?  // relative path; per-source image CDN
  backdropPath  String?
  releaseDate   String?
  year          Int?
  runtime       Int?     // minutes (movies, tv episodes, books = pages, games = main+h100%)
  rating        Float?   // 0-10 community average
  voteCount     Int?
  popularity    Float?
  genres        String?  // JSON-stringified array (sqlite portability)
  metadata      String?  // JSON-stringified source-specific extras (anilist meanScore, openlibrary authors, etc.)
  cachedAt      DateTime @default(now())

  @@unique([source, sourceId])
  @@index([source, mediaType, popularity])
  @@index([mediaType, year])
}
```

Type-specific structured data (anime episodes, book chapters, game platforms)
goes into separate tables linked by `mediaItemId`. Keep existing
`EpisodeProgress`, `WatchHistory`, `Rating`, `Review`, `WatchlistItem` schema
unchanged — they already join to `MediaItem.id` polymorphically.

### Migration strategy

1. Add new columns (`source`, `sourceId`).
2. Backfill: for all existing rows, `source = "tmdb"`, `sourceId = tmdbId.toString()`.
3. Drop old `tmdbId` column + old `@@unique([tmdbId, mediaType])` constraint.
4. Add new `@@unique([source, sourceId])`.
5. Search-replace `tmdbId` → `sourceId` in app code (keep `tmdbId` as a typed alias for `source === "tmdb"` for readability).

The `import-trakt.ts` script, all existing pages, the sync API, the NFS scraper
— all need a one-line find-replace. Estimated impact: ~50-80 files.

## Phase A — schema refactor (this PR)

Goal: clean polymorphic MediaItem, no feature loss.

### A.1 Schema + migration

- Add `source` and `sourceId` columns
- Backfill from existing `tmdbId`
- Drop old `tmdbId`
- New unique constraint

### A.2 Type aliases

`src/lib/media.ts`:
```ts
export type MediaSource = "tmdb" | "anilist" | "openlibrary" | "igdb" | "manual";
export type MediaKind =
  | "movie" | "tv" | "anime" | "manga" | "book" | "game";

export function mediaSourceFromLegacy(tmdbId: number): { source: "tmdb"; sourceId: string } {
  return { source: "tmdb", sourceId: String(tmdbId) };
}
```

### A.3 Codebase search-replace

- `prisma.mediaItem.findUnique({ where: { tmdbId_mediaType: { tmdbId, mediaType } } })`
  → `prisma.mediaItem.findUnique({ where: { source_sourceId: { source: "tmdb", sourceId: String(tmdbId) } } })`
- Same for `upsert`, `create`, `delete`
- `MediaItem.tmdbId` → `Number(MediaItem.sourceId)` for TMDB rows

### A.4 Backwards-compatible helpers

Add `src/lib/media.ts` helpers:
```ts
export async function getMediaItem(source: MediaSource, sourceId: string): Promise<MediaItem | null>;
export async function upsertMediaItem(input: { source: MediaSource; sourceId: string; mediaType: MediaKind; data: ... }): Promise<MediaItem>;
```

So new code (Phase B/C) uses these helpers and never writes raw Prisma queries.

### A.5 Test fixtures

Re-run `import-trakt.ts` against the existing data. Verify count matches.

## Phase B — Anime + Manga (AniList)

Two media types, one source.

### B.1 Source adapter

`src/lib/sources/anilist.ts`:
- `search(query, type) → AniListMedia[]`
- `detail(id, type) → AniListMedia` with full metadata
- `genres() → { id, name }[]`

### B.2 MediaItem creation

`cacheMediaItem(detail, "anime" | "manga")` writes with `source = "anilist"`.

### B.3 List pages

- `/anime` — popular + top + seasonal + airing (AniList equivalents of TMDB's discover)
- `/manga` — popular + top + trending

### B.4 Detail pages

- `/anime/[id]` — `anilistId` (numeric), not `tmdbId`
- `/manga/[id]`

### B.5 Tracking

Reuse `WatchHistory` for movies/anime movies. New:
- `AnimeProgress { userId, mediaItemId, episode, watchedAt, plays }`
- `MangaProgress { userId, mediaItemId, chapter, readAt, volumes? }`

## Phase C — Books (OpenLibrary)

### C.1 Source adapter

`src/lib/sources/openlibrary.ts`:
- `searchByISBN(isbn)` or `searchByTitle(title, author)`
- `bookDetail(isbn)` → authors, page count, publisher, publish date, subjects

### C.2 List pages

- `/books` — popular (computed from OpenLibrary's trending lists) + recently read

### C.3 Tracking

- `BookProgress { userId, mediaItemId, status: "reading" | "finished" | "dnf", startedAt, finishedAt, currentPage }`

## Phase D — Games (IGDB)

### D.1 IGDB setup

IGDB requires Twitch OAuth client_id + client_secret. Free tier, 4 req/sec.

### D.2 Source adapter

`src/lib/sources/igdb.ts` — IGDB uses POST with body like `fields name,rating; where id = 123;`. Different from AniList's GraphQL.

### D.3 Tracking

- `GameProgress { userId, mediaItemId, status: "playing" | "completed" | "backlog" | "dropped", hoursPlayed, startedAt, finishedAt, rating }`

## Phase E — UI unification

After B/C/D, the UI needs:

- Top-bar: replace "Movies | TV" with a "Library" dropdown containing all enabled types
- Bottom tabs: rethink — too many to fit
- Settings: "Which types do you want to track?" toggle per user
- Empty states per type

## Phase F — Migration of existing data

For users on v1 (movies + tv), the v2 migration is:
- TMDB rows already migrated in Phase A. No data loss.
- New schema unlocks adding new types incrementally.

For Yamtrack/Trakt users importing:
- Trakt export: only movies/tv → import as before
- Simkl export: same
- MAL/AniList export: NEW importer writes Anime/Manga via AniList mapping
- Goodreads export: NEW importer writes Books via ISBN lookup

## Risks

- **Schema migration is breaking.** Estimated 50-80 files touched in Phase A. Requires thorough testing.
- **AniList rate limits** are generous (~90 req/min) but not unlimited.
- **OpenLibrary** has no API key requirement but is slower (~200-500ms per request).
- **IGDB** requires OAuth app creation; users need to bring their own client_id/client_secret.
- **Books/Authors** schema is genuinely different — authors aren't a column, they're entities. May need `Author` + `MediaItemAuthor` tables.

## Estimated effort

| Phase | Effort | Notes |
|---|---|---|
| A — schema refactor | 3-5 days | touches 50-80 files |
| B — anime + manga | 5-7 days | UI + adapter + progress table |
| C — books | 5-7 days | authors schema is the surprise |
| D — games | 5-7 days | IGDB OAuth setup |
| E — UI unification | 5-10 days | design-heavy |
| F — import scripts | 2-3 days | |

Total v2: 25-40 days. Realistic for jrakt: 6-12 months of part-time work.

## Decision points (next)

1. **Phase A timing**: do we do it now, or after P0/P1/P2 etc. are done?
2. **Books schema**: separate `Author` table (relational) or just store authors as JSON string on MediaItem (simpler, less queryable)?
3. **User-custom types**: should users be able to add custom media types, or are these 6 hardcoded?

These block Phase A — once decided I can write the migration plan in detail.