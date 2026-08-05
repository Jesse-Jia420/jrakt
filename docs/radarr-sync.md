# Radarr sync

jrakt exposes your custom lists as Radarr-compatible "Custom Lists" so Radarr
can pull missing movies on its own schedule. **jrakt is passive** — it does not
call Radarr. Radarr polls jrakt on the interval you configure inside Radarr.

This mirrors how Radarr already syncs Trakt user lists, except Trakt is
replaced by a jrakt list URL.

---

## TL;DR

1. Create (or pick) a custom list in jrakt containing the movies you want
   Radarr to grab.
2. Make sure you have at least one **Sync API token** under `Settings → Sync
   API tokens`.
3. Visit `Settings → Radarr` in jrakt, pick the list, choose an auth mode,
   and copy the URL Radarr should poll.
4. In Radarr: `Settings → Lists → Add List → Custom Lists` and paste the URL.

---

## How Radarr picks up jrakt lists

jrakt serves a Radarr-friendly JSON array from a single REST endpoint:

```
GET /api/lists/{listId}/radarr
```

The endpoint reuses the same `SyncToken` you use for the jrakt sync API:

| Auth option     | Header / query                                      |
| --------------- | --------------------------------------------------- |
| URL query param | `?token=jkt_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx` |
| Bearer header   | `Authorization: Bearer jkt_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx` |

If the token does not belong to the user who owns the list, jrakt responds
`403`. If the list does not exist, `404`. Wrong or missing token → `401`.

Rate limiting: 60 req/min per user (defense-in-depth — Radarr's default poll
interval is 6h, but a runaway client or a misconfiguration shouldn't be able
to hammer the endpoint).

---

## Response format

The endpoint returns a JSON array. This is the format Radarr's "Custom
Lists" import understands (it's the same shape MDBList / StevenLu use, which
Radarr has supported since v3).

```json
[
  {
    "title": "Fight Club",
    "tmdb": 550,
    "releaseDate": "1999-10-15",
    "year": 1999,
    "imdb": null,
    "poster_path": "https://image.tmdb.org/t/p/original/87hTDiatyGmiViyjBsJZ4RVCFr7.jpg"
  },
  {
    "title": "Past Lives",
    "tmdb": 850350,
    "releaseDate": "2023-06-02",
    "year": 2023,
    "imdb": null,
    "poster_path": "https://image.tmdb.org/t/p/original/k3waqVXSnvCZWfJYNtdamTgTtTA.jpg"
  },
  {
    "title": "Dune: Part Two",
    "tmdb": 693134,
    "releaseDate": "2024-03-01",
    "year": 2024,
    "imdb": null,
    "poster_path": "https://image.tmdb.org/t/p/original/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg"
  }
]
```

Field reference:

| Field         | Type           | Notes                                                                                                  |
| ------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| `title`       | string         | jrakt's stored TMDB title. Used as a display hint.                                                     |
| `tmdb`        | number         | **Required.** TMDB id. Radarr uses this as the primary match key.                                       |
| `releaseDate` | string \| null | ISO date `YYYY-MM-DD`. jrakt stores release dates exactly like this (SQLite portability).              |
| `year`        | number \| null | Derived from `releaseDate` when available.                                                              |
| `imdb`        | null           | jrakt does not store IMDb ids today. Always `null`. Radarr falls back to TMDB lookup, which works.    |
| `poster_path` | string \| null | Absolute TMDB image URL. Optional — Radarr ignores it, but it helps when debugging via `Test` button. |

### TV entries

Radarr only handles movies. jrakt silently skips any `mediaType === "tv"`
entry in the list. If your list is mixed (movies + TV), only movies are
forwarded.

### Empty lists

An empty list returns `[]` with HTTP 200, not 404. Radarr handles this
correctly — it will simply remove any movies that used to be in the list.

---

## Creating a jrakt list and grabbing its URL

1. In jrakt, navigate to `Lists → New list`. Name it (e.g. "Weekend
   marathon"). You can leave it private; Radarr uses token auth, not list
   visibility.
2. Add movies. The `/lists/{id}` page lets you paste TMDB ids; the detail
   page has an "Add to list" popover.
3. Make sure you have at least one Sync API token. If not, go to
   `Settings → Sync API tokens → Create token`, name it (e.g. "Radarr on
   home server"), and **copy the raw token** that appears once. jrakt only
   stores its SHA-256 hash.
4. Open `Settings → Radarr`. Pick the list you want to expose. Pick which
   token Radarr will use.
5. Copy the URL. Two modes:

   - **URL query (default)** — simplest. The URL Radarr polls ends with
     `?token=jkt_...`. Paste it directly into Radarr's list URL field.
   - **Bearer header** — paste the bare URL (no `?token=`) into Radarr, then
     add `Authorization: Bearer jkt_...` as a request header. Most Radarr
     list fields don't support headers, so this mode is only practical when
     you front Radarr with a proxy that injects the header.

---

## Configuring Radarr

Inside Radarr:

1. `Settings → Lists → + (Add List)`.
2. Choose **Custom Lists** (sometimes shown as "Other > Custom" depending on
   your Radarr version).
3. Give it a name (e.g. "jrakt — Weekend marathon").
4. **URL**: paste the URL you copied above.
5. **Root Folder**: where Radarr should drop grabbed movies.
6. **Quality Profile**, **Tags**, **Monitor**, **Minimum Availability**:
   same as any other list.
7. Click **Test**. Radarr will fetch the URL once and report how many movies
   it parsed. If you see "0 movies", hit Test again and check the Radarr
   log — usually means the token is wrong or the list is empty.
8. **Add**. Radarr will poll the URL on its configured interval (default
   6 hours, configurable in Radarr's `Settings → General → List Refresh
   Interval`).

When jrakt wants Radarr to grab a new movie, just add it to the list.
Radarr will pick it up on its next poll.

When you want Radarr to *stop* trying to grab a movie, remove it from the
list. Radarr respects list churn — on the next sync it will see the movie is
gone and remove it from its monitored set. (Whether it then deletes the file
depends on your Radarr `Manage Movie` settings — that's outside jrakt's
control.)

---

## Security

The Radarr URL contains a bearer token (or one sits in the `Authorization`
header). Treat it like any other API key.

- **Reverse proxy + IP allowlist**: if your jrakt instance is behind nginx /
  Caddy / Traefik, lock `/api/lists/*/radarr` to Radarr's LAN IP. jrakt
  itself only checks the token, not the source IP.
- **Rotate the token**: from `Settings → Sync API tokens`, **revoke** the
  one Radarr uses and **create a new one**, then update the URL in Radarr.
  Revoking instantly 401s Radarr's next poll.
- **Dedicated token**: it's worth giving Radarr its own token (name it
  "Radarr") so you can revoke Radarr's access without revoking your other
  scrobblers.
- **HTTPS**: serve jrakt behind TLS. The token will otherwise traverse
  plaintext on the LAN.
- **No CORS / public listing needed**: Radarr talks to jrakt server-to-server.
  There's no need for jrakt to expose the list publicly; the token alone is
  enough.

---

## What jrakt does NOT do

- It does not call Radarr's API. No outbound HTTP. No reverse direction.
- It does not mark items as watched in jrakt when Radarr grabs them. That's a
  separate concern handled by Plex/Jellyfin/Emby webhooks (see
  `docs/webhooks.md`) — Radarr tells your download client, your download
  client feeds your media server, your media server pings jrakt.
- It does not provide a "pull my Radarr library back into jrakt" endpoint.
  jrakt is read-only from Radarr's perspective.

---

## Troubleshooting

**Radarr says "0 movies" after Test.**
Hit `curl '<the-url>'` from the Radarr host. You should see a JSON array.
If you see `401`, the token is wrong. If you see `403`, the token belongs to
a different user than the list. If you see `[]`, the list is empty in jrakt.

**Radarr warns about parsing failures.**
Radarr's parser is permissive (Newtownsoft.Json, case-insensitive). The
shape above is the documented community-standard for "StevenLu-style"
custom lists and is what MDBList exports. If you change it, test against a
known Radarr version before relying on it.

**List contains a movie but Radarr doesn't add it.**
Most often: TMDB id mismatch. Radarr resolves `tmdb` → a movie record. If
TMDB's metadata has changed (id renumbering, very rare), Radarr will skip.
Click the title in Radarr's list view to see what Radarr actually resolved.

**Want to expose more than one list?**
Create as many jrakt lists as you like, and add each one as a separate
"Custom Lists" entry in Radarr. Each list URL is independent — use the same
token or different ones, your call.