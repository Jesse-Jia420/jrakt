# Games (IGDB)

jrakt Phase D adds game tracking via the **Internet Game Database**
(IGDB) at `https://api.igdb.com/v4/games`. The adapter lives at
`src/lib/sources/igdb.ts`.

## Twitch / IGDB credentials

IGDB requires a Twitch OAuth **client-credentials** app. The credentials
live on the jrakt server only — end users never see Twitch or sign in to
anything.

1. Sign in (or create) a Twitch account at https://dev.twitch.tv/console/apps.
2. **Register Your Application**:
   - Name: anything (e.g. `jrakt`)
   - OAuth Redirect URLs: `http://localhost:3000` (Twitch requires a
     value; jrakt never uses it for client-credentials)
   - Category: anything
3. Once created, copy the **Client ID** and generate a **Client Secret**.
4. Add them to your jrakt env (`.env` or your platform's secret store):
   ```env
   IGDB_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxx
   IGDB_CLIENT_SECRET=yyyyyyyyyyyyyyyyyyyy
   ```
5. Restart the app. The adapter fetches a Twitch app access token on
   first use and caches it for the configured `expires_in` (default ~30
   days) minus a 5-minute safety margin. The token is auto-refreshed.

If either env var is missing, the adapter throws
`IGDBNotConfiguredError` and `/games` shows a friendly warning instead
of crashing.

## Game progress model

`GameProgress` is keyed on `(userId, mediaItemId)`. It carries:

| Column        | Type      | Notes |
|---------------|-----------|-------|
| status        | string    | `want` \| `backlog` \| `playing` \| `completed` \| `dropped` |
| hoursPlayed   | int?      | editable from the detail page |
| startedAt     | DateTime? | auto-stamped on first `playing` |
| finishedAt    | DateTime? | auto-stamped on `completed` |
| rating        | int?      | 1–10, same range as books/animes |
| createdAt     | DateTime  | row creation |
| updatedAt     | DateTime  | bumped on every edit |

### Status flow

```text
want ─► backlog ─► playing ─► completed
                       └────► dropped
```

`playing` automatically stamps `startedAt` (only on the first
transition) and `completed` stamps `finishedAt`. Re-entering `playing`
later (e.g. replay) keeps the original `startedAt`.

## Tracking UI

`/games` is a browse page (popular + top rated + upcoming tabs) and a
search bar. Detail pages (`/games/<igdbId>`) show:

- Cover, title, release date, genres, platforms
- Developers and publishers (`involved_companies`)
- Community rating
- Summary and storyline
- Screenshot carousel
- Embedded YouTube videos (IGDB videos are YouTube IDs)
- **Your progress** panel (status buttons, rating stars, hours input)

Progress is only editable when signed in; otherwise the page shows a
"sign in to track" hint.

## Sync API

`POST /api/sync/history` accepts a `games` array:

```json
{
  "games": [
    {
      "mediaType": "game",
      "mediaItemId": "1942",
      "status": "completed",
      "hoursPlayed": 85,
      "rating": 9,
      "at": "2026-08-05T19:30:00.000Z"
    }
  ]
}
```

Each item is resolved via `findMediaItem("igdb", mediaItemId)`. Items
that have not been opened in the UI yet are rejected — open the detail
page once to cache metadata, then re-sync.

The response includes a `games` counter alongside `movies`, `episodes`,
`anilist`, and `books`:

```json
{
  "added": { "movies": 0, "episodes": 0, "anilist": 0, "books": 0, "games": 1 },
  "not_found": []
}
```

## Rate limits

IGDB allows 4 requests per second per client. The adapter includes a
4-token bucket that refills at 4 tokens/sec, so well-behaved pages stay
under the limit. Twitch's OAuth endpoint is hit once per ~30 days.

## Future work

- Backfill PlayStation / Xbox / Steam account activity into GameProgress.
- A "stats" widget on `/stats` for hours played per year.
- MCP `jrakt_search` / `jrakt_get_detail` already accept generic
  `mediaType`; extending them to `mediaType: "game"` is a follow-up.
