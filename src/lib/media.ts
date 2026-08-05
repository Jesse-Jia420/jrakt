import { prisma } from "@/lib/db";
import { normalizeTmdbItem, type TmdbMovie } from "@/lib/tmdb";
import type { MediaItem as PrismaMediaItem } from "@prisma/client";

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
 */
export async function cacheMediaItem(
  item: TmdbMovie,
  mediaType: "movie" | "tv"
) {
  const n = normalizeTmdbItem(item, mediaType);
  return prisma.mediaItem.upsert({
    where: { source_sourceId: { source: "tmdb", sourceId: String(n.tmdbId) } },
    create: {
      ...n,
      source: "tmdb",
      sourceId: String(n.tmdbId),
    },
    update: n,
  });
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
    rating: input.rating ?? null,
    voteCount: input.voteCount ?? null,
    popularity: input.popularity ?? null,
    genres: input.genres && input.genres.length ? JSON.stringify(input.genres) : null,
    metadata: input.metadata ? JSON.stringify(input.metadata) : null,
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
    update: data,
  });
}
