# P0 — Yamtrack feature parity plan

User requested all 5 P0 items on 2026-08-05.

## Items

1. **P0-1** Real multi-user + OIDC (Auth.js v5 expansion)
2. **P0-2** Status machine (planning / watching / completed / paused / dropped / rewatching)
3. **P0-3** Plex / Jellyfin / Emby webhook integration
4. **P0-4** Periodic auto-sync (Trakt / Simkl / MAL re-import)
5. **P0-5** Apprise notifications (100+ channels via REST)

## Dependency graph

```
P0-1 ─┬─→ P0-2 ─┐
      │         ├─→ P0-3
      │         ├─→ P0-4
      └─────────→ P0-5 (almost independent)
```

- P0-2/3/4 need P0-1's userId model and real auth (no point building them on dev auth).
- P0-5 only loosely coupled — only needs the Apprise URL env var, which is independent of auth.

## Execution order

Run sequentially. P0-1 first (already in flight). Then:

| Step | Subagent | ETA | Notes |
|---|---|---|---|
| P0-1 | f7014779 (running) | ~30-45 min | foundation |
| P0-2 | next | ~25 min | small, additive — new enum + new column on Track/EpisodeProgress |
| P0-3 | next | ~30 min | webhook receiver at `/api/webhooks/{plex,jellyfin,emby}` |
| P0-4 | next | ~45 min | biggest — needs YAML config + cron per-source + dedup |
| P0-5 | next | ~15 min | smallest — just HTTP POST client + settings page |

Total wall-clock: ~2.5-3 hours.

## Commit plan

One commit per P0 item, plus a final docs commit:

```
[commits to main]
P0-1: feat(auth): real multi-user + OIDC + email verification
P0-2: feat(track): status machine + UI
P0-3: feat(webhooks): plex/jellyfin/emby auto-scrobble
P0-4: feat(sync): periodic re-import from external services
P0-5: feat(notify): apprise integration for 100+ channels
P0-x: docs: yamtrack parity summary + roadmap delta
```

## What each item delivers

### P0-1 (auth)
- bcrypt-hashed passwords, email verification (SMTP), GitHub + Google + generic OIDC
- Account linking by email
- Dev user `dev@jrakt.local` migrated with password `dev123`
- Settings: linked accounts UI, change password, resend verification
- Docs: `docs/auth.md`

### P0-2 (status machine)
- New enum on `WatchHistory` / `EpisodeProgress` / `WatchlistItem`: `planning | watching | completed | paused | dropped | rewatching`
- Default: `completed` for existing rows (backward compatible)
- Per-show status override via new `ShowStatus { userId, mediaItemId, status, updatedAt }` table — independent of per-episode progress
- UI: status pill on poster cards; status filter on /watchlist and /history
- Status change is a new server action `setStatus({ tmdbId, mediaType, status })`

### P0-3 (webhooks)
- 3 POST endpoints under `/api/webhooks/{plex,jellyfin,emby}`
- Each accepts the service's native payload (Plex: `event=media.play|media.stop|media.pause`, Jellyfin: `NotificationType`, Emby: `event`)
- Translates to jrakt's scrobble/start|pause|stop
- HMAC verification via env `WEBHOOK_SECRET`
- Settings: add webhook URL per service + test button

### P0-4 (periodic sync)
- New `ExternalSourceConnection` model: `(userId, source, accessToken, refreshToken, lastSyncedAt, enabled)`
- Initial sources: Trakt (already have import), Simkl (new), MyAnimeList (new) — schema-only stubs for now, full impl for Trakt first
- Cron: every 6h, fetch deltas since lastSyncedAt
- Per-source fetcher modules: `src/lib/periodic-sync/{trakt,simkl,mal}.ts`
- Worker entrypoint: `worker/periodic-sync.ts` (like Netflix worker, opt-in profile)
- Settings: source list + connect/disconnect/sync-now per source

### P0-5 (apprise)
- Env: `APPRISE_URL=http://localhost:8000`, `APPRISE_KEY=jrakt`
- Settings UI: add/remove notification URLs (Apprise URL syntax)
- `NotificationChannel { userId, appriseUrl, label }` model
- Notify hooks:
  - Calendar: "X airs in 1 hour"
  - Netflix sync: "N new items imported"
  - Webhook: realtime scrobble status
- New `src/lib/notifications/apprise.ts` (lazy fetch)
- Notification preferences per user: opt-in per channel type

## Risk notes

- P0-1 SMTP: if user doesn't set SMTP_*, email signup is silently broken. Solution: refuse to enable signup unless SMTP configured; show clear error in dev mode.
- P0-3 webhooks: any external service can POST to our endpoint. HMAC verification is required.
- P0-4 Simkl / MAL: rate limits differ. Simkl 60 req/h. MAL 2 req/sec strict. Need per-source rate limiter in `src/lib/sync.ts` pattern.
- P0-5 Apprise: no built-in auth. Document reverse-proxy requirement in docs/notifications.md.

## Open questions for user (ask after P0-1)

1. Calendar notifications: "X airs in 1 hour" vs "X airs tomorrow" — pick threshold.
2. Periodic sync default interval: 6h vs 12h vs 24h.
3. Should /discover use watched status (planning/watching/dropped) to filter recommendations?