# Jellyfin pull sync

Self-hosted-only feature. jrakt actively polls your Jellyfin server every few
minutes to discover active sessions and "Continue Watching" rows that the
webhook receiver may have missed.

This is the **complement** to the Jellyfin webhook receiver at
`/api/webhooks/jellyfin`. It is not a replacement.

---

## Webhook (push) vs pull sync — when to use which

| Channel | Latency | Reliability | Scope | Cost |
| --- | --- | --- | --- | --- |
| **Webhook** (`/api/webhooks/jellyfin`) | Sub-second | Drops on network blip, server restart, or rate-limit. Requires the Webhook plugin on the Jellyfin server. | Only the events Jellyfin emits. Paused and stopped events are easy to miss. | One HTTP POST per playback transition. |
| **Pull sync** (`worker/jellyfin-sync.ts`) | Up to one `JELLYFIN_SYNC_INTERVAL_MS` (default 5 min) | Idempotent, retries every tick. Self-heals after jrakt restarts because it re-reads `/Sessions`, `/Items/Resume`, and recent `DatePlayed` rows. | Sees **every** active session, every "Continue Watching" row, and recently **finished** titles (`Played=true` — these leave Resume). | A few HTTP GETs per user per interval — negligible. |

**Recommendation**: turn on both. The webhook is your realtime signal; pull
sync is your safety net.

### Library index (ItemAdded → Anticipated badge)

In addition to playback scrobble, the Jellyfin webhook accepts
`ItemAdded` / `ItemDeleted`. Those events (plus a Movie/Series scan during
pull sync) populate `JellyfinLibraryItem`. The Anticipated page reads that
index first and paints a **JF** mark on posters that are already in your
Jellyfin library. Enable those notification types in the Jellyfin Webhook
plugin, and keep a Jellyfin connection configured under Settings → Jellyfin
so jrakt can resolve TMDB ids when the webhook payload omits them.

---

## How to get a Jellyfin API key

1. Sign in to your Jellyfin dashboard as an administrator (or as the user
   whose watch history you want to import — admins can issue keys for any
   user).
2. Go to **Dashboard → Users**.
3. Click the row for the user you want to sync.
4. Scroll to **API Keys** and click **+**.
5. Give the key a name (e.g. "jrakt pull sync") and copy the raw token.
6. Paste that token into **Settings → Jellyfin pull sync → API key** in jrakt.

The key only needs read access; the pull sync never modifies your library.

---

## How to configure in jrakt

1. Sign in to jrakt.
2. Go to **Settings → Jellyfin pull sync**.
3. Fill in:
   - **Server URL** — e.g. `http://jellyfin.lan:8096`. Don't add a trailing
     slash. If your Jellyfin is on a different host, use the URL your browser
     uses to reach it.
   - **API key** — paste the raw token from above. Stored as-is (no
     encryption — Jellyfin API keys are already designed to be revocable
     server-side, and a leaked key gives only read access).
   - **Jellyfin username (optional)** — if you have multiple users on the
     same Jellyfin server, set this so jrakt only imports resume data for the
     one you care about. If left blank, jrakt picks the first user it sees
     in an active session.
4. Click **Test connection** to verify the key is accepted and the server
   is reachable. The page will show how many active sessions Jellyfin
   currently reports.
5. Click **Sync now** for an immediate run, or rely on the worker (see
   below) for the periodic schedule.

You can connect multiple Jellyfin servers per jrakt user (e.g. home + work
LAN) — each gets its own card on the settings page.

---

## Docker setup

The pull sync runs in its own opt-in container so you don't have to enable it
on every jrakt install. The `app` container is unaffected.

```bash
# .env
DEPLOYMENT_TARGET=self-hosted
JELLYFIN_SYNC_INTERVAL_MS=300000   # 5 minutes (default)

# Start the worker alongside the rest of the stack
docker compose --profile jellyfin up -d
# alias: --profile jellyfin-sync
```

`JELLYFIN_SYNC_INTERVAL_MS` controls how often each connection is polled.
Lower = fresher data, more HTTP traffic. 5 minutes is a good default; you
can go up to 15 minutes if your library is large or your Jellyfin box is
underpowered.

The worker logs one line per connection per tick:

```
[jellyfin-sync] tick: 1 connection(s)
[jellyfin-sync] user=jessejia server=http://jellyfin.lan:8096 status=ok sessions=1 resumes=4 errors=0
```

If you don't use Docker, run the worker directly:

```bash
DEPLOYMENT_TARGET=self-hosted \
DATABASE_URL="file:./prisma/dev.db" \
TMDB_API_KEY=... \
npm run jellyfin:sync
```

---

## How pull sync complements webhooks

The webhook receiver is **event-driven**. It only sees what Jellyfin tells
it, and only when Jellyfin successfully POSTs. Common failure modes:

- jrakt was down (container restart, deploy, OOM) when the event fired.
- Jellyfin was momentarily unreachable; the Webhook plugin drops the event.
- The user's playback was paused or stopped while the webhook was
  delivering — Jellyfin sometimes coalesces events.
- The webhook plugin is installed but the secret rotated, so the signature
  failed.

Pull sync doesn't care about any of that. On every tick it asks Jellyfin
"What's playing right now?", "What's on Continue Watching?", and "What was
recently finished?" — i.e. ground truth. Anything it discovers is imported;
anything the webhook already wrote is upserted (or simply refreshed).

Playback triage matches the webhook / e55ba51 state machine:

| Signal | jrakt result |
| --- | --- |
| Actively playing, progress &lt; 5% | ignore (no watching card yet) |
| Actively playing, progress ≥ 5% | `watching` (even if ≥ 90% — completed only after stop) |
| Stopped / resume, progress &lt; 5% | clear any prior `watching` row |
| Stopped / resume, 5–90% | `watching` |
| Stopped with progress ≥ 90%, **or** `UserData.Played=true` | `completed` → 「最近」 |

Finished titles usually leave Resume (position cleared). Pull sync therefore
also reads recent `DatePlayed` rows so completions are not lost between ticks.

---

## What gets imported

| Source | Path | jrakt target | Status |
| --- | --- | --- | --- |
| Active session (not paused) | `GET /Sessions` → `NowPlayingItem` | `EpisodeProgress` (TV) or `WatchHistory` (movie) | `watching` when ≥5% |
| Paused / mid-watch stop | `GET /Users/{userId}/Items/Resume` | same | `watching` (5–90%) or `completed` (≥90% / Played) |
| Recently finished | `GET /Users/{userId}/Items?SortBy=DatePlayed` | same | `completed` when `Played=true` (or ≥90%) |

TMDB ids are read from `ProviderIds.Tmdb` on the Jellyfin item. If a
library item doesn't have a TMDB id (very common — Jellyfin doesn't fetch
it from TMDB unless the user has set up a metadata provider for that
library), it is silently skipped. Run Jellyfin's metadata refresh for that
library if you want more items to import.

Movies are deduped on `(userId, mediaItemId, watchedAt ± 60s)` — same
pattern as `prisma/import-trakt.ts`. TV episodes are upserted on
`(userId, mediaItemId, season, episode)` (the `EpisodeProgress` unique
key); a re-import just bumps `plays` and moves `watchedAt`.

---

## Troubleshooting

### 401 / 403 "Authentication failed"

The API key is wrong, expired, or has been revoked.

- Re-generate it in **Dashboard → Users → {user} → API Keys → +** and paste
  the new one into jrakt.
- Don't paste the Jellyfin username or password here — only the API key
  works.

### 404 "Server returned 404"

The URL is wrong, or you're hitting a path that doesn't exist on this
version of Jellyfin.

- Make sure the URL is exactly what your browser uses to reach the
  dashboard. Include the port (`http://jellyfin.lan:8096`).
- Don't add a trailing slash.
- If Jellyfin is behind a reverse proxy on a sub-path (e.g.
  `https://example.com/jellyfin/`), use the full URL.

### Connection refused / timeout / 0 status

The server is unreachable from jrakt.

- Same network? Try `curl http://jellyfin.lan:8096/System/Info/Public` from
  the jrakt container.
- HTTPS with a self-signed cert? The pull worker uses native `fetch` and
  trusts the host's CA bundle. If you have a custom CA, mount it into the
  container and set `NODE_EXTRA_CA_CERTS`.
- Behind a VPN that's not running on jrakt? Start it, or expose Jellyfin
  on a routable address.

### Status `no_user`

Neither the configured username nor an active session gave jrakt a
Jellyfin user id to read `/Items/Resume` from.

- Set the **Jellyfin username** in the connection form.
- Or: start a playback so jrakt sees an active session on the next tick.

### Status `no_sessions`

Everything is fine — jrakt polled Jellyfin, found no active sessions and
no resume items. The connection is healthy.

### Items aren't being imported

Most likely the Jellyfin library item doesn't have a TMDB id. Jellyfin
only populates `ProviderIds.Tmdb` if it was set during a metadata refresh
with a TMDB provider enabled. In Jellyfin:

1. **Dashboard → Libraries → {library} → Manage library → Metadata
   downloaders** — make sure "TheMovieDB" is enabled and at a high
   priority.
2. Refresh metadata for the affected items
   (right-click → "Refresh metadata" or run a scheduled task).

### `DEPLOYMENT_TARGET` is not `self-hosted`

The worker refuses to run unless `DEPLOYMENT_TARGET=self-hosted` is set.
This is intentional — pull sync is only safe on self-hosted infra because
it queries your Jellyfin server on a timer using your credentials.

Set it in `.env` and restart both the `app` and `jellyfin-sync`
containers.

---

## Local development

Run the worker in the foreground while iterating:

```bash
DEPLOYMENT_TARGET=self-hosted \
DATABASE_URL="file:./prisma/dev.db" \
TMDB_API_KEY=... \
JELLYFIN_SYNC_INTERVAL_MS=30000 \
npx tsx worker/jellyfin-sync.ts
```

Hit **Sync now** in the UI to trigger a one-shot from the web process
without waiting for the next tick. The result (sessions + resume count +
status) is shown inline.

The `JellyfinError` class in `src/lib/jellyfin/client.ts` is the single
source of truth for "what went wrong" — check its `status` field for the
HTTP code and `url` for the failing endpoint.
