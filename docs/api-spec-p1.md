# jrakt — Phase 1 API Specs (reference for implementation)

These are the contracts for Phase 1 features 1.2-1.4. Episode tracking (1.1) is
already being implemented; this doc covers what's next.

## 1.2 Scrobble API

### Endpoints

All routes require Bearer auth (existing `sync-auth.ts` middleware).

#### POST /api/scrobble/start

Begin a scrobble session. Returns a session id.

```json
// request
{
  "tmdbId": 1396,
  "mediaType": "tv" | "movie",
  "seasonNumber": 2,          // optional, tv only
  "episodeNumber": 5,         // optional, tv only
  "progress": 0               // 0..100, expected to be very low on start
}

// response 201
{
  "id": "cuid_session_id",
  "tmdbId": 1396,
  "mediaType": "tv",
  "seasonNumber": 2,
  "episodeNumber": 5,
  "progress": 0,
  "startedAt": "2026-08-05T12:34:56Z"
}
```

#### POST /api/scrobble/pause

```json
// request
{
  "id": "cuid_session_id",
  "progress": 47
}

// response 200
{ "id": "...", "progress": 47, "updatedAt": "..." }
```

#### POST /api/scrobble/stop

```json
// request
{
  "id": "cuid_session_id",
  "progress": 82      // if >= 80, auto-mark watched
}

// response 200
{
  "id": "...",
  "progress": 82,
  "markedWatched": true,     // or false if progress < 80
  "watchedAt": "2026-08-05T13:01:23Z"
}
```

### Storage

```prisma
model ScrobbleSession {
  id              String   @id @default(cuid())
  userId          String
  tmdbId          Int
  mediaType       String   // "movie" | "tv"
  seasonNumber    Int?
  episodeNumber   Int?
  progress        Int      @default(0)
  startedAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  endedAt         DateTime?
  markedWatched   Boolean  @default(false)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, startedAt])
}
```

### Rate limits

- scrobble endpoints: 600 req/hour per token (high-frequency by design)
- existing sync endpoints stay at 60 req/hour

### Reference client

`scrobble-cli` package — wraps Plex `getPlayingItem` + Kodi `Player.GetActivePlayers`
JSON-RPC → jrakt REST. README has copy-paste curl examples.

## 1.3 Calendar

### Endpoints

#### GET /api/calendar/my/shows?days=14

Shows the user has in progress + upcoming episodes for the next N days.

```json
{
  "from": "2026-08-05T00:00:00Z",
  "to":   "2026-08-19T00:00:00Z",
  "days": [
    {
      "date": "2026-08-08",
      "shows": [
        {
          "tmdbId": 1396,
          "title": "Breaking Bad",
          "posterPath": "/...",
          "episodes": [
            { "seasonNumber": 5, "episodeNumber": 14, "title": "Ozymandias", "stillPath": "/..." }
          ]
        }
      ]
    }
  ]
}
```

#### GET /api/calendar/all/shows?days=14

Global premiere/finale data. Powered by TMDB `/tv/on_the_air` (refreshed via cron).

Same shape as above but no user filtering — includes all currently-airing shows.

#### GET /api/calendar/movies?days=30

Theatrical + streaming release dates from TMDB `/movie/upcoming` + `/movie/now_playing`.

```json
{
  "days": [
    {
      "date": "2026-08-12",
      "movies": [
        { "tmdbId": 27205, "title": "Inception", "releaseType": "theatrical" }
      ]
    }
  ]
}
```

### UI

`/calendar` page with three tabs ("My shows" / "All shows" / "Movies"), each rendered
as a vertical timeline grouped by date. Empty days collapse (don't render).

### Cron

`src/app/api/cron/refresh-airing/route.ts` — protected by `CRON_SECRET` header.
On Vercel/standalone: scheduled via platform cron (every 6h).
- Pulls `tv/on_the_air` (500 items)
- Pulls `movie/upcoming` + `movie/now_playing`
- Upserts MediaItem + a new `Airing` table `{ tmdbId, mediaType, date, kind }`

```prisma
model Airing {
  id           String   @id @default(cuid())
  tmdbId       Int
  mediaType    String   // "movie" | "tv"
  date         DateTime
  kind         String   // "premiere" | "finale" | "release" | "episode"

  @@unique([tmdbId, mediaType, date, kind])
  @@index([date])
}
```

## 1.4 Watch Now

### Source

TMDB `/movie/{id}/watch/providers` and `/tv/{id}/watch/providers`.

Response shape:
```ts
interface WatchProvidersResponse {
  id: number;
  results: Record<string, {
    link: string;
    flatrate?: { provider_id: number; provider_name: string; logo_path: string }[];
    rent?:     { ... }[];
    buy?:      { ... }[];
    free?:     { ... }[];
    ads?:      { ... }[];
  }>;
}
```

### Storage

```prisma
model WatchProvider {
  id        Int      @id // TMDB provider_id
  name      String
  logoPath  String
  // for monogram display
  domain    String?
}
```

We cache the **link to the watch page** (`results[country].link`) on a per-(media, country) basis in a KV-style column or in `MediaItem.metadata`. For simplicity in Phase 1, fetch lazily on detail page render with `revalidate: 604800` (7 days).

### UI

On detail page (`/movies/[id]` and `/shows/[id]`):

```
WHERE TO WATCH

🇺🇸  Netflix, Disney+
🇨🇳  iQiyi, Bilibili (subscription)
```

Click provider logo → opens TMDB link in new tab.

List pages (`/movies`, `/shows`, `/watchlist`):
- Filter bar gets a new "Streaming on" multi-select chip group
- User setting: preferred country (default from `Accept-Language` or geo)

### Country selector

`src/app/(app)/settings/page.tsx` adds a "Watch Now country" form (dropdown of ISO codes).

Stored on `User` model: `watchCountry String? @default("US")`.

### Out of scope for v1

- Deep-links into specific provider apps
- Affiliate link tracking
- Provider availability notifications ("notify when on Netflix")