# jrakt Netflix Sync (NFS)

> Self-hosted, opt-in, single-user, experimental. Server-side headless browser polling of Netflix.com's "Viewing Activity" page.

## What it does

The `netflix-sync` worker runs alongside the Next.js app and, every `NETFLIX_SYNC_INTERVAL_MS` (default 30 min), opens a real Chromium browser, logs into Netflix as you, and pulls the last 90 days of viewing activity. For each row it:

1. Parses the raw title (`"Breaking Bad: Season 5: Ozymandias"` → show + season + episode name).
2. Resolves the show/movie on TMDB.
3. Writes a jrakt `WatchHistory` row (and an `EpisodeProgress` row for TV).
4. Persists a `NetflixViewingSync` audit log keyed on `(userId, netflixTitle, watchedAt)` so we never re-import the same watch.

If you rewatch something, the next sync bumps the `plays` counter on the corresponding `EpisodeProgress` row.

## Why a server-side browser and not a browser extension

You watch Netflix via the Apple TV client. The Apple TV app uploads viewing events to Netflix's cloud, where they show up alongside browser-based watches. The only way to read them programmatically — without an official Netflix partner agreement — is to authenticate as you in a real browser and scrape the page. This mirrors how Trakt's "Streaming Scrobbler" works under the hood.

## Threat model

| What | How |
| --- | --- |
| Credentials at rest | AES-256-GCM, key derived from `AUTH_SECRET` via scrypt. A database dump alone is **not** enough to recover the password. |
| Credentials in transit | Decrypted only in the worker process, only at sync time, and never written to logs. |
| Server compromise | **Cannot** be protected against. If an attacker controls the running jrakt process, they can call `decrypt()` as easily as the legitimate worker. Self-host on infrastructure you trust. |

This is the same trust model as the existing `SyncToken` table (the `jkt_*` tokens are also just hashes of an `AUTH_SECRET`-derived value). Netflix credentials are a *new* sensitive secret because they grant access to a third-party service — but the trust model is unchanged.

## Account risk

Netflix's anti-bot heuristics actively block headless browsers on cloud IPs. The worker:

- Uses `--disable-blink-features=AutomationControlled` and a real Chrome User-Agent.
- Persists Playwright cookies between runs and tries a warm re-login before falling back to password.
- Sleeps 2–4s between page loads and caps each sync at 5 minutes.
- Aborts cleanly on the first sign of trouble (no retries, no exponential backoff).

**If you turn on 2FA, the sync will fail with `auth_failed`.** Do not enable 2FA on the account that jrakt is using. The spec assumes 2FA is off.

## Setup

1. **Enable the feature** in `.env`:
   ```
   DEPLOYMENT_TARGET=self-hosted
   NETFLIX_SYNC_INTERVAL_MS=1800000   # 30 min default
   ```

2. **Install Playwright + browsers** (in dev, before building the image):
   ```bash
   npm install --include=dev
   npx playwright install chromium
   ```
   In Docker, the `Dockerfile` already does this at build time (skippable with `PLAYWRIGHT_SKIP_BROWSERS=1` if you're not using the profile).

3. **Run the worker**:
   ```bash
   # Local dev
   DEPLOYMENT_TARGET=self-hosted npm run netflix:sync

   # Docker (uses the `netflix` compose profile)
   docker compose --profile netflix up -d netflix-sync
   ```

4. **Connect your account**: visit `/settings/netflix`, enter your Netflix email, password, and profile name, hit "Connect Netflix". The first sync kicks off in the background; refresh the page to see the result.

5. **Add a link to your settings dashboard**: the new card on `/settings` (under "API tokens") links to `/settings/netflix`.

## What gets imported

For each `(netflixTitle, watchedAt)` pair:

- If a row already exists in `NetflixViewingSync` for that user → skipped.
- Otherwise: parsed, mapped to TMDB, and written to jrakt's standard `WatchHistory` (+ `EpisodeProgress` for TV episodes). The same Netflix item rewatched later → existing `EpisodeProgress.plays` increments.

Unmappable titles (TMDB returns no good match, or vote_average < 5) are stored with `tmdbId = null` so you can audit them in the DB later.

## Failure modes + recovery

| `lastSyncStatus` | Meaning | What to do |
| --- | --- | --- |
| `ok` | All activity was imported. | Nothing. |
| `partial` | Some items imported, some couldn't be mapped to TMDB. | Inspect the unmapped rows in `NetflixViewingSync`; usually it's an obscure title. |
| `auth_failed` | Netflix rejected the password, asked for a device verification, or wants you to "update your password". | Reconnect on `/settings/netflix` with the new password. If you have 2FA on, you cannot use this feature. |
| `ratelimited` | Netflix returned HTTP 429 or similar. | Wait for the next interval. Cookies may be stale — reconnection helps. |
| `scrape_failed` | Browser crash, navigation timeout, or Netflix changed their DOM. | Reconnect; if it persists, file an issue and the scraper needs an update. |
| `not_deployed` | Worker tried to run with `DEPLOYMENT_TARGET != "self-hosted"`. | Set the env var. |

The settings UI shows the last status + a human-readable message; full server-side errors are in the worker logs.

## Privacy

- This feature only ever runs against **your own** Netflix account. There is no multi-tenant sharing, no profile picker at the server level (the profile name is configured per user on `/settings/netflix`).
- jrakt stores your Netflix password encrypted at rest. The password is only ever used to log into Netflix and is never transmitted to any third party except Netflix itself.
- Disconnecting (`Disconnect` button on `/settings/netflix`) cascades to delete the `NetflixConnection` row and the `NetflixViewingSync` audit log. The imported `WatchHistory` rows are kept — they look identical to a manual mark-watched from your perspective.

## File map

```
prisma/schema.prisma                          # NetflixConnection, NetflixViewingSync
prisma/migrations/20260805_add_netflix_sync/  # generated migration
src/lib/netflix/crypto.ts                     # AES-256-GCM helpers
src/lib/netflix/parser.ts                     # title → show/season/episode + TMDB mapper
src/lib/netflix/scraper.ts                    # Playwright-driven scrape
src/lib/netflix/sync.ts                       # runSyncForUser orchestrator
worker/netflix-sync.ts                        # standalone worker entrypoint
src/app/(app)/settings/netflix/               # UI: page, actions, form
docs/netflix-sync.md                          # this file
docker-compose.yml                            # netflix-sync service (profile: ["netflix"])
Dockerfile                                    # installs Playwright chromium at build
.env.example                                  # DEPLOYMENT_TARGET, NETFLIX_SYNC_INTERVAL_MS
```

## Out of scope (deliberately)

- Multi-profile Netflix support. The `NetflixConnection.userId` is `@unique`; we don't model per-profile viewing activity.
- 2FA flows. If 2FA is on, `auth_failed` is the only outcome.
- Region-specific catalogs. We only pull the *viewing activity* the user already saw, not the catalog.
- Real-time scrobbling. The worker polls every 30 minutes; it's an "import", not a "now playing" hook.
