import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { getOmdbRatingsByImdbId, omdbConfigured } from "@/lib/omdb";
import { persistImdbIdToMediaItem } from "@/lib/imdb-metadata";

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

const OMDB_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type OmdbMetadata = {
  imdb_id?: string;
  imdbRating?: string | null;
  rottenTomatoes?: string | null;
  omdbCachedAt?: string;
};

function parseMetadata(raw: string | null | undefined): OmdbMetadata {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as OmdbMetadata) : {};
  } catch {
    return {};
  }
}

function cachedOmdbFresh(meta: OmdbMetadata): boolean {
  if (!meta.omdbCachedAt) return false;
  const at = Date.parse(meta.omdbCachedAt);
  if (!Number.isFinite(at)) return false;
  return Date.now() - at < OMDB_CACHE_TTL_MS;
}

/**
 * Persist OMDb fields onto MediaItem.metadata (merge). Fail silently —
 * enrichment must never break the page.
 */
async function persistOmdbToMediaItem(
  mediaItemId: string,
  existingRaw: string | null | undefined,
  patch: {
    imdb_id?: string | null;
    imdbRating?: string | null;
    rottenTomatoes?: string | null;
  }
): Promise<void> {
  try {
    const existing = parseMetadata(existingRaw);
    const next = {
      ...existing,
      ...(patch.imdb_id ? { imdb_id: patch.imdb_id } : {}),
      imdbRating: patch.imdbRating ?? existing.imdbRating ?? null,
      rottenTomatoes: patch.rottenTomatoes ?? existing.rottenTomatoes ?? null,
      omdbCachedAt: new Date().toISOString(),
    };
    await prisma.mediaItem.update({
      where: { id: mediaItemId },
      data: { metadata: JSON.stringify(next) },
    });
  } catch {
    /* best-effort write-back */
  }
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
 * Before hitting TMDB/OMDb, we try MediaItem.metadata for a fresh
 * (`omdbCachedAt` within 7 days) imdbRating/rottenTomatoes pair. On a
 * successful OMDb fetch we write those fields back (merge) so the next
 * call is a local hit.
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
    // --- Local MediaItem.metadata short-circuit (7-day TTL) --------------
    const local = await prisma.mediaItem.findFirst({
      where: { tmdbId: item.tmdbId, mediaType: item.mediaType },
      select: { id: true, metadata: true },
    });
    if (local) {
      const meta = parseMetadata(local.metadata);
      if (
        cachedOmdbFresh(meta) &&
        (meta.imdbRating != null || meta.rottenTomatoes != null)
      ) {
        return {
          ...item,
          imdbRating: meta.imdbRating ?? item.imdbRating ?? null,
          rottenTomatoes: meta.rottenTomatoes ?? item.rottenTomatoes ?? null,
        };
      }
    }

    const ids = await tmdb.externalIds(item.mediaType, item.tmdbId);
    if (!ids.imdb_id) return item;
    const ratings = await getOmdbRatingsByImdbId(ids.imdb_id);
    const imdbRating = ratings?.imdbRating ?? item.imdbRating ?? null;
    const rottenTomatoes = ratings?.rottenTomatoes ?? item.rottenTomatoes ?? null;

    if (local) {
      if (ratings) {
        void persistOmdbToMediaItem(local.id, local.metadata, {
          imdb_id: ids.imdb_id,
          imdbRating,
          rottenTomatoes,
        });
      } else if (ids.imdb_id) {
        // OMDb miss / quota — still stash the IMDb id for detail pages.
        void persistImdbIdToMediaItem(local.id, local.metadata, ids.imdb_id);
      }
    }

    return {
      ...item,
      // Preserve any existing TMDB rating — we only add the OMDB-derived
      // fields. `rating` is left alone so personal-rating rows on the
      // Home Top 100 stay personal (don't accidentally overwrite the
      // user's 0–10 score with TMDB's 0–10 community score).
      imdbRating,
      rottenTomatoes,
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

/**
 * Fill missing / placeholder (0) MediaItem.rating values from TMDB
 * vote_average for a small batch of movie/tv rows. Used by history /
 * anticipated so stale filmography stubs don't render as "0.0".
 *
 * Returns a map of mediaItemId → community score. Persists successful
 * lookups back onto MediaItem.rating (best-effort).
 */
export async function backfillTmdbCommunityRatings(
  items: Array<{
    mediaItemId: string;
    tmdbId: number;
    mediaType: "movie" | "tv";
    rating: number | null | undefined;
  }>,
  limit = 20
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const need = items
    .filter(
      (it) =>
        it.tmdbId > 0 &&
        (it.mediaType === "movie" || it.mediaType === "tv") &&
        (it.rating == null || it.rating <= 0)
    )
    .slice(0, limit);

  await Promise.all(
    need.map(async (it) => {
      try {
        const detail =
          it.mediaType === "movie"
            ? await tmdb.movieDetail(it.tmdbId)
            : await tmdb.tvDetail(it.tmdbId);
        const score = detail?.vote_average;
        if (typeof score !== "number" || !(score > 0)) return;
        out.set(it.mediaItemId, score);
        await prisma.mediaItem
          .update({
            where: { id: it.mediaItemId },
            data: {
              rating: score,
              voteCount:
                typeof detail.vote_count === "number" && detail.vote_count > 0
                  ? detail.vote_count
                  : undefined,
            },
          })
          .catch(() => {
            /* best-effort */
          });
      } catch {
        /* ignore per-item failures */
      }
    })
  );

  return out;
}
