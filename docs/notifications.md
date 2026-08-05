# Notifications — Apprise integration

jrakt ships event notifications to an [Apprise](https://github.com/caronc/apprise)
gateway, which fans them out to 100+ downstream services (Discord, Slack,
Telegram, email, push, etc.) via a single REST API.

## Kinds

| Kind        | Source                                            | When fired                                   |
| ----------- | ------------------------------------------------- | -------------------------------------------- |
| `calendar`  | `/api/cron/calendar-reminders`                    | An airing is in 30–60 minutes                |
| `sync`      | `worker/periodic-sync.ts`, `worker/netflix-sync.ts` | After each sync run, with item count         |
| `scrobble`  | `/api/webhooks/*` (Plex/Jellyfin/Emby)             | On a `start` playback event                  |

Each kind is opt-in via `/settings/notifications`.

## Setup

### 1. Run Apprise

The fastest path is the official Docker image:

```sh
docker run -d --name apprise \
  -p 8000:8000 \
  -v apprise-config:/config \
  caronc/apprise:latest
```

Or as part of `docker-compose.yml`:

```yaml
  apprise:
    image: caronc/apprise:latest
    restart: unless-stopped
    ports:
      - "8000:8000"
    volumes:
      - apprise-config:/config
    profiles: ["notify"]
```

### 2. Configure jrakt

Add to `.env` (or your container env):

```sh
APPRISE_URL=http://apprise:8000
APPRISE_KEY=jrakt
```

`APPRISE_KEY` namespaces the jrakt notifications inside Apprise so they
don't collide with anything else in the same Apprise instance. Default is
`jrakt`.

### 3. Add channels in jrakt

In `/settings/notifications`, add one row per (Apprise URL, kind). The
URL uses Apprise's standard URL syntax — examples:

| Service  | URL                                            |
| -------- | ---------------------------------------------- |
| Discord  | `discord://webhook_id/token`                   |
| Slack    | `slack://TokenA/TokenB/Channel`                |
| Telegram | `tgram://bottoken/chat_id`                     |
| Email    | `mailto://user:pass@smtp.example.com`          |
| Pushover | `pover://user@token`                           |

Full list: <https://github.com/caronc/apprise/wiki#notification-services>

Each row is independently toggleable, and you can have multiple channels
per kind (e.g. Discord + email for calendar reminders, just Slack for sync
results).

## Security

**Apprise's REST API is unauthenticated by default.** Anyone with network
access to the Apprise endpoint can POST to it.

You must:

1. **Bind Apprise to a trusted network.** Don't expose port 8000 to the
   public internet. The recommended setup is reverse-proxy (Caddy, nginx,
   Traefik) with HTTP basic auth or mTLS in front of `/notify`.
2. **Or** use Apprise's `APPRISE_STATELESS_URL` / config-file-based mode
   so it only accepts the URLs you've registered (still no auth on the REST
   endpoint itself, but at least the targets are bounded).

jrakt does not authenticate against Apprise — it expects the Apprise
instance to be reachable from jrakt but blocked from the public. The
`APPRISE_KEY` is just a namespace, not a secret.

## Disabling

To stop notifications globally, unset `APPRISE_URL`. The dispatcher will
log `apprise_not_configured` and skip the send.

To stop notifications per user, disable both the relevant kind preference
**and** its channels (or just delete the channels).

## Cron

The calendar reminder endpoint (`/api/cron/calendar-reminders`) is protected
by `CRON_SECRET` (same as `/api/cron/refresh-airing`). Schedule every 30
minutes:

```cron
*/30 * * * * curl -s -X POST http://localhost:3000/api/cron/calendar-reminders -H "Authorization: Bearer $CRON_SECRET"
```