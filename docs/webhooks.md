# Webhooks — Plex, Jellyfin, Emby

jrakt accepts playback webhooks from Plex, Jellyfin, and Emby and turns each
into a scrobble event (`start` / `pause` / `stop`). When `stop` arrives with
progress ≥ 80%, the item is auto-marked watched (Movie → `WatchHistory`, TV
episode → `EpisodeProgress` + `WatchHistory`).

## Setup

1. Go to `/settings/webhooks` in your jrakt deployment.
2. For each service (Plex, Jellyfin, Emby):
   - Click **Generate secret**. The raw secret is shown **once** — copy it.
     jrakt stores only its SHA-256 hash.
   - Copy the **Webhook URL** shown on the card. It looks like:
     ```
     https://your-host/api/webhooks/plex?userId=<your-jrakt-user-id>
     ```
   - Paste that URL into your media server's webhook config (see per-service
     instructions below).
   - Configure the media server to send the secret in the appropriate header.

## Per-service setup

### Plex

- **Where**: `https://app.plex.tv/desktop/#!/settings/server/webhooks`
  (or Settings → Server → Network → Webhooks in Plex Media Server).
- Add the jrakt webhook URL above as a new webhook.
- Plex sends a multipart/form-data POST. The HMAC signature arrives in
  `X-Plex-Signature` (lowercase hex `HMAC-SHA256(body, secret)`).
- jrakt extracts `event` and the `payload` JSON field. Set `event` to
  `media.play` / `media.pause` / `media.stop`.
- Since Plex payloads include Plex's internal `ratingKey`, not TMDB IDs,
  you must include `tmdbId` and `mediaType` in the URL: append
  `&tmdbId=12345&mediaType=movie`. The simplest way is to send a test event
  from a Plex client that resolves the title to TMDB ahead of time, or use
  a small middleware (e.g. PlexWebhookBridge) that maps ratingKey → TMDB.

### Jellyfin

- **Where**: `Administration → Plugins → Catalog → Webhook`. Install the
  Webhook plugin, then add the jrakt webhook URL.
- Jellyfin sends JSON with `NotificationType` in
  `PlaybackStart` / `PlaybackPause` / `PlaybackStop`.
- The HMAC secret is sent in `X-Emby-Token` (Jellyfin kept Emby's header
  naming for backward compat).
- Same `tmdbId` / `mediaType` URL params as Plex.

### Emby

- **Where**: `Preferences → Notifications → Webhook URL`.
- Emby's payload shape is the same as Jellyfin's; the header is also
  `X-Emby-Token`, with `Authorization: Bearer <token>` accepted as a
  fallback.
- Same `tmdbId` / `mediaType` URL params.

## Authentication

Every webhook request must include either:

- The per-user secret, sent in the appropriate header:
  - Plex → `X-Plex-Signature: <hex>`
  - Jellyfin → `X-Emby-Token: <secret>`
  - Emby → `X-Emby-Token: <secret>` (or `Authorization: Bearer <token>`)
- …**or** the global `WEBHOOK_SECRET` env var (used when the user has no
  per-user secret).

If neither matches, the endpoint returns `401 bad_signature`.

## URL parameters

Every webhook URL must include:

| Param         | Required | Notes                                  |
| ------------- | -------- | -------------------------------------- |
| `userId`      | yes      | jrakt user id (from `/settings/webhooks`). |
| `tmdbId`      | yes      | TMDB id of the movie or show.          |
| `mediaType`   | yes      | `movie` or `tv`.                       |
| `seasonNumber`| tv only  | Plex/Jellyfin/Emby episode season.     |
| `episodeNumber`| tv only | Plex/Jellyfin/Emby episode number.     |

If a service supports mapping `ratingKey` → TMDB on its side, the same URL
can be reused by templating those params per library.

## Verifying it works

1. Use the **Send test event** button on the settings card. jrakt POSTs a
   fake `media.play` to its own endpoint; you should see HTTP 200 in the
   network tab.
2. Play something in Plex/Jellyfin/Emby. The webhook is logged in the
   service's webhook log. jrakt's response is logged in
   `npm run dev` / container stdout.
3. Check `/history` — the title should appear after the playback reaches
   the watched threshold.

## Notifications

When a `start` event arrives, jrakt fires a `scrobble` notification to all
of the user's enabled Apprise channels (see `docs/notifications.md`).