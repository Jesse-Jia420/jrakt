# data/

Local runtime artifacts only — nothing here is required to build or run jrakt.

| Path | Purpose |
| --- | --- |
| `images/` | On-disk TMDB poster/backdrop cache (gitignored) |

To populate a local database for development:

```bash
npm run db:seed            # small TMDB classics set
npm run db:import-trakt    # optional Trakt export import
```
