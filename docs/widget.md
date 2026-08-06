# jrakt iOS widget

The jrakt iOS widget shows your **single most recently watched title** across
all six media types (movie / tv / anime / manga / book / game) on your iPhone
home screen. It uses Apple's free **Scriptable** app — no App Store review,
no extra jrakt dependencies.

## How it works

```
┌─────────────────────────┐                ┌──────────────────────────�
│ Scriptable (iPhone)     │   GET          │ jrakt                    │
│                         │ ─────────────► │ /api/widget/latest       │
│ const JRAKT_URL   = …   │  ?token=jkt_…  │   ↑ SyncToken auth       │
│ const JRAKT_TOKEN = …   │ ◄───────────── │   ↑ union of 6 progress  │
│                         │  JSON {title,  │     tables, top-1 by ts  │
│ ListWidget              │   posterUrl,   │                          │
│   ├ posterImage (60×90) │   kind, year,  │                          │
│   ├ title (bold)        │   link}        │                          │
│   ├ kind · year         │                │                          │
│   ├ ★ score             │                │                          │
│   └ watchedAt (relative)│                │                          │
└─────────────────────────┘                └──────────────────────────┘
```

When you tap the widget, jrakt opens at the matching detail page
(`/shows/1396`, `/movies/550`, `/anime/21`, `/manga/1`, `/books/OL45804W`,
`/games/1942`).

## Install

1. Install **[Scriptable](https://scriptable.app)** from the App Store (free).
2. In jrakt, open **Settings → Sync tokens** and create a new token if you
   don't already have one. Tokens are shown once at creation — copy it.
3. Open **Settings → iOS widget** in jrakt. Pick the token from the
   dropdown. Then tap **Copy script** (or **Open raw file** on your phone)
   to get the script body.
4. In Scriptable, create a new script and paste the file contents.
5. Set the two `const`s at the top of the script:
   - `JRAKT_URL` — the public base URL of your jrakt instance
     (e.g. `https://jrakt.example.com`).
   - `JRAKT_TOKEN` — the raw SyncToken from step 2.
6. Long-press your iPhone home screen, tap **+**, search **Scriptable**,
   pick the **Small** widget size, then choose the script you just
   created.

iOS refreshes widgets roughly every five minutes. To force a refresh,
tap the widget, then long-press → **Refresh widget**.

## Endpoint

`GET /api/widget/latest`

Auth: `Authorization: Bearer <SyncToken>` **or** `?token=<SyncToken>` query
string (the widget can use either — iOS widgets don't always support
custom headers).

Response:

```json
{
  "title": "Breaking Bad",
  "kind": "tv",
  "year": 2008,
  "posterUrl": "https://image.tmdb.org/t/p/w185/…jpg",
  "watchedAt": "2026-08-05T20:34:00.000Z",
  "score": 9,
  "mediaItemId": "ckxyz…",
  "link": "/shows/1396"
}
```

When there's no history, all fields are `null` and the status is `200`.
When the token is missing/invalid, the status is `401`. The endpoint is
rate-limited to 60 req/min/user (same budget as the rest of the Sync API).

## Security

**Your SyncToken grants full read/write access to your jrakt account.**

That's true for every external integration today (Radarr, MCP, scrobblers,
etc.) — there's no read-only scope yet. Until we add one (see below),
follow these rules for the widget:

- Create a **dedicated** SyncToken just for the widget. Name it
  `iOS widget (iPhone)` so it's easy to identify.
- Don't paste the token into a shared Screenshot, a public gist, or a
  screenshot of your Scriptable editor.
- If your phone is lost or compromised, open **Settings → Sync tokens**
  in jrakt and **Revoke** the widget token immediately.
- If your reverse proxy logs URLs, prefer the `Authorization` header path
  by editing the script (`req.headers = { Authorization: … }` and dropping
  the `?token=` from the URL). The current script ships with the query
  string for simplicity — change it to your taste.

### Future: read-only scope

This endpoint is **read-only** but currently shares its auth with the
rest of the Sync API. A future change will introduce a `scope` column
on `SyncToken` (default `read_write`) and gate `/api/widget/latest`
to tokens with `scope: "read"`. Tracking issue: TBD.

## Where the latest row comes from

The endpoint issues one `findFirst` per progress table:

| Table              | Sort key                                          |
|--------------------|---------------------------------------------------|
| `WatchHistory`     | `watchedAt desc`, `mediaType = "movie"`           |
| `EpisodeProgress`  | `watchedAt desc`, `mediaType = "tv"`              |
| `EpisodeProgress`  | `watchedAt desc`, `mediaType = "anime"`           |
| `MangaProgress`    | `readAt desc`                                     |
| `BookProgress`     | `finishedAt desc, startedAt desc, updatedAt desc` |
| `GameProgress`     | `finishedAt desc, startedAt desc, updatedAt desc` |

Each row is joined to its `MediaItem` for `title`, `posterPath`, `source`,
and `year`. The six candidates are sorted in memory by their timestamp;
ties resolve in the order listed above.

Poster URLs are fully qualified before being returned:

- TMDB posters are stored as `/abc.jpg` paths; we expand them via
  `tmdbImage(path, "w185")`.
- AniList / OpenLibrary / IGDB posters are stored as absolute URLs and
  pass through unchanged.

## Files

| Layer        | File                                                  |
|--------------|-------------------------------------------------------|
| API route    | `src/app/api/widget/latest/route.ts`                  |
| Helper       | `src/lib/widget.ts` (`getWidgetLatest`)               |
| Preview      | `src/app/(app)/widget-preview/route.ts`               |
| Settings UI  | `src/app/(app)/settings/widget/page.tsx`              |
| Setup client | `src/app/(app)/settings/widget/widget-setup.tsx`      |
| Script       | `public/scriptable/jrakt-widget.js`                   |
| Tests        | `tests/widget.test.ts`                                |

## Limitations / known issues

- **No per-type filter** in the MVP. The widget always aggregates across
  all six types. Per-type filtering can be added with a `?type=movie|...`
  query param without changing the response shape.
- **No widget configuration UI on iOS** — users edit the `JRAKT_URL` /
  `JRAKT_TOKEN` constants in Scriptable directly. We could add a
  `jrakt://…` deep-link from jrakt to set them via URL-scheme, but it's
  out of scope for this MVP.
- **Rate limit is per user, not per token.** If you run two widgets
  (e.g. iPhone + iPad) on the same token, they share the 60 req/min
  budget.
