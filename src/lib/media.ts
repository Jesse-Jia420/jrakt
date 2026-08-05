import { prisma } from "@/lib/db";
import { normalizeTmdbItem, type TmdbMovie } from "@/lib/tmdb";

/**
 * Upsert a TMDB item into our local cache.
 * Returns the local MediaItem row.
 */
export async function cacheMediaItem(
  item: TmdbMovie,
  mediaType: "movie" | "tv"
) {
  const n = normalizeTmdbItem(item, mediaType);
  return prisma.mediaItem.upsert({
    where: { tmdbId_mediaType: { tmdbId: n.tmdbId, mediaType } },
    create: n,
    update: n,
  });
}