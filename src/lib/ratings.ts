import { tmdb } from "@/lib/tmdb";
import { getOmdbRatingsByImdbId, omdbConfigured } from "@/lib/omdb";

/**
 * Minimal shape consumed by the rating-enrichment helpers below. Lets
 * us reuse the same code for `PosterCardData`, `TrendingCardData`, and
 * the search-result `ItemBase` (which already carry `tmdbId`/`id`).
 */
export interface RatingEnrichable {
  /** TMDB id for movies & TV. 0 / undefined / null disables enrichment. */
  tmdbId: number;
  mediaType: "movie" | "tv";
  /** Optional existing TMDB score. When present, the TMDB pill is rendered
   * without an extra round-trip — we only fetch external_ids + OMDb. */
  rating?: number | null;
  /** Optional IMDb rating (set by the enricher itself on the first call;
   * preserved on subsequent calls when OMDB doesn't return a value). */
  imdbRating?: string | null;
  /** Optional Rotten Tomatoes (set / preserved by the enricher). */
  rottenTomatoes?: string | null;
}

/**
 * Enrich an arbitrary rating-shaped item with IMDb + Rotten Tomatoes.
 *
 * No-op when:
 *   - OMDB is not configured
 *   - the kind isn't movie / TV (anime / book / game have no OMDB)
 *   - the item has no TMDB id
 *   - any of the upstream calls throw (best-effort, never page-breaks)
 *
 * The TMDB `external_ids` lookup is cached (7 days) by Next.js fetch, so
 * the per-item cost after the first hit is effectively the OMDb call
 * alone (which is cached too, 7 days, by `getOmdbRatingsByImdbId`).
 *
 * �️ Quota note: OMDB's free tier is 1000 calls/day per IP. Enriching a
 * 30-item movie row uses ~30 OMDb calls + 30 TMDB external_ids calls
 * (the second is cached, so really just 30 OMDb calls on a warm cache).
 * Callers should cap the input (see `enrichManyWithRatings`).
 */
export async function enrichWithRatings<
  T extends RatingEnrichable
>(item: T): Promise<T> {
  if (!omdbConfigured()) return item;
  if (item.mediaType !== "movie" && item.mediaType !== "tv") return item;
  if (!item.tmdbId || item.tmdbId <= 0) return item;
  try {
    const ids = await tmdb.externalIds(item.mediaType, item.tmdbId);
    if (!ids.imdb_id) return item;
    const ratings = await getOmdbRatingsByImdbId(ids.imdb_id);
    return {
      ...item,
      // Preserve any existing TMDB rating — we only add the OMDB-derived
      // fields. `rating` is left alone so personal-rating rows on the
      // Home Top 100 stay personal (don't accidentally overwrite the
      // user's 0–10 score with TMDB's 0–10 community score).
      imdbRating: ratings?.imdbRating ?? item.imdbRating ?? null,
      rottenTomatoes: ratings?.rottenTomatoes ?? item.rottenTomatoes ?? null,
    };
  } catch {
    return item;
  }
}

/**
 * Bulk-enrich helper. Caps the input to `limit` items, drops items that
 * aren't eligible (kind !== movie/tv), and runs the enrichments in
 * parallel via `Promise.all`. Failure of any single item is silently
 * swallowed inside `enrichWithRatings` — the input row is returned
 * unchanged.
 *
 * Order is preserved (Promise.all awaits in submission order). Items
 * beyond `limit` are returned with whatever OMDB fields they already
 * had — typically `null`.
 */
export async function enrichManyWithRatings<
  T extends RatingEnrichable
>(items: T[], limit?: number): Promise<T[]> {
  const slice = typeof limit === "number" ? items.slice(0, limit) : items;
  if (slice.length === 0) return items;
  if (!omdbConfigured()) return items;
  const enriched = await Promise.all(slice.map(enrichWithRatings));
  // Reassemble: first `min(limit, items.length)` items get the enriched
  // versions; the rest pass through untouched.
  if (typeof limit === "number" && items.length > slice.length) {
    return [...enriched, ...items.slice(slice.length)];
  }
  return enriched;
}
