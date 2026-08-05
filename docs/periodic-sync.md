# Periodic sync — Trakt / Simkl / MAL

jrakt can re-import your watch history from external services on a fixed
interval. Each enabled connection is fetched, TMDB-mapped, and upserted
into the local DB.

## Sources

| Source        | Status     | Connect method                | Interval            |
| ------------- | ---------- | ----------------------------- | ------------------- |
| **Trakt**     | Full       | Paste OAuth access token      | Every 6h (configurable) |
| **Simkl**     | Stub       | OAuth code (manual)           | Every 6h (no-op sync) |
| **MyAnimeList** | Stub     | OAuth code (manual)           | Every 6h (no-op sync) |

Simkl and MAL adapters ship as skeletons so the connection rows + UI exist;
the actual sync body is a no-op that logs `not implemented` and returns.
This is intentional — the OAuth handshakes are production-non-trivial and
out of scope for the P0 milestone. See [Open questions](#open-questions)
below.

## Trakt setup

1. Go to [trakt.tv/oauth/applications/new](https://www.trakt.tv/oauth/applications/new).
2. Create an application. Set the redirect URL to anything (`urn:ietf:wg:oauth:2.0:oob`).
3. Generate an access token in the app detail page (`Token` section).
4. In jrakt, go to `/settings/connections` → Trakt card → paste the token
   → **Connect**.
5. The worker fetches deltas since `lastSyncedAt` on every tick.

### Required env (worker only)

```sh
TRAKT_CLIENT_ID=...   # the OAuth application's Client ID
```

Without `TRAKT_CLIENT_ID` set, Trakt calls return 401 and the worker logs
errors but does not crash.

## Simkl setup (stub)

The connection flow accepts an OAuth code verbatim as the access token.
The production handshake is:

1. Redirect user to:
   ```
   https://simkl.com/oauth/authorize?client_id=...&response_type=code&redirect_uri=...
   ```
2. Exchange the returned code:
   ```
   POST https://api.simkl.com/oauth/token
   ```
3. Store the access + refresh tokens in `ExternalSourceConnection`.

See `src/lib/periodic-sync/simkl.ts:getSimklAuthorizeUrl` for the
authorize URL builder.

## MyAnimeList setup (stub)

Same pattern as Simkl. Authorize URL:

```
https://myanimelist.net/account/oauth2/authorize
  ?response_type=code
  &client_id=...
  &code_challenge=...
  &code_challenge_method=plain
  &state=...
  &redirect_uri=...
  &scope=read
```

MAL rate limits are 2 req/sec strict, so the production adapter needs a
dedicated rate limiter bucket.

## Worker

`worker/periodic-sync.ts` is a standalone process that runs on
`PERIODIC_SYNC_INTERVAL_MS` (default `21_600_000` = 6h). It scans
`ExternalSourceConnection` for enabled rows and calls the matching source
adapter.

Run locally:

```sh
npm run periodic:sync
```

In Docker:

```sh
docker compose --profile periodic-sync up -d
```

The worker image is the same `Dockerfile` as the web app — only the
command differs.

## Disabling

There are two ways to stop periodic sync:

1. Don't run the worker container. jrakt's web app doesn't depend on it.
2. Per-user: clear `ExternalSourceConnection` rows via `/settings/connections`.

To temporarily silence sync notifications without disconnecting, disable
the `sync` preference at `/settings/notifications`.

## Notifications

After each tick, the worker fires a `sync` notification to the user's
enabled Apprise channels with the item count. See
`docs/notifications.md`.

## Open questions

- **Simkl / MAL full sync body**: deferred. Each source has different rate
  limits and ID-resolution rules; needs separate PRs.
- **Token refresh**: both Simkl and MAL issue refresh tokens; the stub
  stores them in the `refreshToken` column but doesn't use them. Production
  adapter must implement refresh-on-401.
- **Multi-account**: today each user gets one connection per source. If a
  user wants to import from two Trakt accounts, they'd need a multi-tenant
  extension.