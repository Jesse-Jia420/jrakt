import { prisma } from "@/lib/db";
import { normalizeTmdbItem, type TmdbMovieDetail } from "@/lib/tmdb";
import type { MediaItem as PrismaMediaItem } from "@prisma/client";
import { computeFreshness, DEFAULT_FRESHNESS_DAYS } from "@/lib/cache/freshness";
import {
  mergeImdbIdIntoMetadata,
  normalizeImdbId,
  parseImdbIdFromMetadata,
  scheduleEnsureImdbId,
} from "@/lib/imdb-metadata";

/**
 * Source-agnostic media types.
 *
 * - `source`  — which external service this item came from
 * - `mediaType` — what kind of media ("movie", "tv", "anime", "manga", "book", ...)
 */
export type MediaSource = "tmdb" | "anilist" | "openlibrary" | "igdb" | "manual";
export type MediaKind = "movie" | "tv" | "anime" | "manga" | "book" | "game";

export type { PrismaMediaItem as MediaItem };

/**
 * Upsert a TMDB item into our local cache. Returns the local MediaItem row.
 * Backward compatible — still works with the legacy `(tmdbId, mediaType)` path
 * by also writing `source = "tmdb"` and `sourceId = String(tmdbId)`.
 *
 * Also writes `freshnessUntil` so the dispatcher knows the row is hot; for
 * movies we additionally stash the upstream `imdb_id` into `metadata` so
 * downstream consumers (Radarr export, future cross-refs) don't have to
 * re-hit TMDB to discover it.
 *
 * Metadata is merge-safe on update: we never wipe an existing blob to
 * `null` just because this detail payload lacks `imdb_id` (TV detail never
 * has it; movie detail occasionally omits it). Missing ids are healed by
 * `scheduleEnsureImdbId` via `external_ids`.
 */
export async function cacheMediaItem(
  item: TmdbMovieDetail,
  mediaType: "movie" | "tv"
) {
  const n = normalizeTmdbItem(item, mediaType);
  const freshnessUntil = computeFreshness(DEFAULT_FRESHNESS_DAYS);
  const imdbId = normalizeImdbId(item.imdb_id);

  const existing = await prisma.mediaItem.findUnique({
    where: { source_sourceId: { source: "tmdb", sourceId: String(n.tmdbId) } },
    select: { metadata: true },
  });

  const createMetadata = imdbId
    ? mergeImdbIdIntoMetadata(null, imdbId)
    : null;
  // On update: merge imdb_id when we have one; otherwise leave metadata alone.
  const updateMetadata = imdbId
    ? mergeImdbIdIntoMetadata(existing?.metadata, imdbId)
    : undefined;

  const row = await prisma.mediaItem.upsert({
    where: { source_sourceId: { source: "tmdb", sourceId: String(n.tmdbId) } },
    create: {
      ...n,
      source: "tmdb",
      sourceId: String(n.tmdbId),
      metadata: createMetadata,
      freshnessUntil,
    },
    update: {
      ...n,
      ...(updateMetadata !== undefined ? { metadata: updateMetadata } : {}),
      freshnessUntil,
    },
  });

  // TV (and movies whose detail omitted imdb_id) — heal via external_ids
  // in the background so browse/cache paths still populate metadata.
  if (!parseImdbIdFromMetadata(row.metadata)) {
    scheduleEnsureImdbId({
      id: row.id,
      tmdbId: n.tmdbId,
      mediaType,
      metadata: row.metadata,
    });
  }

  return row;
}

// --- New (v2) helpers --------------------------------------------------------

/**
 * Resolve any cached media item by its (source, sourceId) tuple.
 */
export async function findMediaItem(
  source: MediaSource,
  sourceId: string
): Promise<PrismaMediaItem | null> {
  return prisma.mediaItem.findUnique({
    where: { source_sourceId: { source, sourceId } },
  });
}

/**
 * Backward-compatible lookup of TMDB items. Equivalent to the old
 * `prisma.mediaItem.findUnique({ where: { tmdbId_mediaType: ... } })`.
 */
export async function findMediaItemByTmdb(
  tmdbId: number,
  mediaType: MediaKind
): Promise<PrismaMediaItem | null> {
  return prisma.mediaItem.findUnique({
    where: { source_sourceId: { source: "tmdb", sourceId: String(tmdbId) } },
  });
}

/**
 * Source-agnostic upsert. Used by AniList/OpenLibrary/manual flows.
 * Always writes `source` + `sourceId`; populates `tmdbId` only when source is "tmdb".
 */
export async function upsertMediaItem(input: {
  source: MediaSource;
  sourceId: string;
  mediaType: MediaKind;
  title: string;
  originalTitle?: string | null;
  overview?: string | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  releaseDate?: string | null;
  year?: number | null;
  runtime?: number | null;
  rating?: number | null;
  voteCount?: number | null;
  popularity?: number | null;
  genres?: string[];
  metadata?: Record<string, unknown>;
}): Promise<PrismaMediaItem> {
  const data = {
    tmdbId: 0, // legacy column is NOT NULL; non-tmdb items use 0 as a marker
    source: input.source,
    sourceId: input.sourceId,
    mediaType: input.mediaType,
    title: input.title,
    originalTitle: input.originalTitle ?? null,
    overview: input.overview ?? null,
    posterPath: input.posterPath ?? null,
    backdropPath: input.backdropPath ?? null,
    releaseDate: input.releaseDate ?? null,
    year: input.year ?? null,
    runtime: input.runtime ?? null,
    rating: input.rating != null && input.rating > 0 ? input.rating : null,
    voteCount: input.voteCount != null && input.voteCount > 0 ? input.voteCount : null,
    popularity:
      input.popularity != null && input.popularity > 0 ? input.popularity : null,
    genres: input.genres && input.genres.length ? JSON.stringify(input.genres) : null,
    metadata: input.metadata ? JSON.stringify(input.metadata) : null,
    freshnessUntil: computeFreshness(DEFAULT_FRESHNESS_DAYS),
  };
  if (input.source === "tmdb") {
    const parsed = Number(input.sourceId);
    if (Number.isFinite(parsed)) {
      (data as { tmdbId: number }).tmdbId = parsed;
    }
  }
  return prisma.mediaItem.upsert({
    where: { source_sourceId: { source: input.source, sourceId: input.sourceId } },
    create: data,
    // Filmography / shallow upserts often pass rating: 0 as a placeholder.
    // Never clobber a real community score (or leave a 0 that later renders
    // as "0.0" on history/anticipated rows).
    update: {
      ...data,
      rating:
        input.rating != null && input.rating > 0 ? input.rating : undefined,
      voteCount:
        input.voteCount != null && input.voteCount > 0
          ? input.voteCount
          : undefined,
      popularity:
        input.popularity != null && input.popularity > 0
          ? input.popularity
          : undefined,
    },
  });
}
