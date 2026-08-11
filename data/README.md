# jrakt — Test fixture

This directory holds a SQLite snapshot of jrakt populated with real
data imported from a Trakt personal export (`jiaxinhua`, 2026-08-05).

## What it contains

- 1 user (`jessejia1001@gmail.com`, name "Xinhua Jia")
- 422 MediaItems (326 movies + 96 TV shows) cached from TMDB
- 429 WatchHistory rows (movies)
- 1420 EpisodeProgress rows (episodes of in-progress shows)
- 69 Rating rows (68 movies + 1 show)
- 22 WatchlistItem rows (2 watchlisted + 21 from collection import)
- Schema migration applied: `add_episode_progress` (Phase 1.1)

## How to use it

```bash
# Clone jrakt
git clone <repo-url> jrakt && cd jrakt
npm install
# Generate the Prisma client (needed before reading the fixture)
npx prisma generate

# Option A — replace your local dev DB with this fixture
cp data/jrakt-test-fixture.db prisma/prisma/dev.db
npm run db:migrate -- --skip-generate   # confirm migration table is in sync

# Option B — point at the fixture directly
export DATABASE_URL="file:../data/jrakt-test-fixture.db"
npx next build && npx next start -p 3000
```

Then sign in via the dev credentials provider with `jessejia1001@gmail.com`
(no password — dev-only flow) and explore:

- `/up-next` — cross-show "what to watch next"
- `/history` — 429 movie watches, scrollable
- `/stats` — heat map + rating distribution
- `/watchlist` — 22 items
- `/shows/61692/seasons/1` — Fresh Off the Boat S1 (last active show)
- `/movies/120467` — The Grand Budapest Hotel (rated 10/10)

## Privacy

The export was provided voluntarily by the data owner for jrakt
testing. The SQLite file contains only media metadata + watch
timestamps — no comments, social graph, notes, or profile PII
beyond the display name "Xinhua Jia".

## When to refresh

If the schema changes (new migrations), regenerate:

```bash
npm run db:migrate        # creates new dev.db
# Re-import from /tmp/trakt-import (or rerun seed)
npm run db:import-trakt
# Recopy:
cp prisma/prisma/dev.db data/jrakt-test-fixture.db
```

## Files

- `jrakt-test-fixture.db` — SQLite snapshot of `prisma/prisma/dev.db` after import