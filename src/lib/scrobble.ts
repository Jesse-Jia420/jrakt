import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";

/**
 * When a scrobble stops at >= 80% progress, mark the item watched.
 * Movies → WatchHistory; TV episodes → EpisodeProgress (+ parent WatchHistory).
 */
export async function markScrobbleWatched(opts: {
  userId: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  watchedAt?: Date;
}) {
  const watchedAt = opts.watchedAt ?? new Date();
  const { item: media } = await getOrFetchMediaItem(
    "tmdb",
    String(opts.tmdbId),
    opts.mediaType
  );
  if (!media) throw new Error(`TMDB ${opts.tmdbId} not resolvable`);

  const isEpisode =
    opts.mediaType === "tv" &&
    opts.seasonNumber != null &&
    opts.episodeNumber != null;

  if (isEpisode) {
    await prisma.episodeProgress.upsert({
      where: {
        userId_mediaItemId_seasonNumber_episodeNumber: {
          userId: opts.userId,
          mediaItemId: media.id,
          seasonNumber: opts.seasonNumber!,
          episodeNumber: opts.episodeNumber!,
        },
      },
      create: {
        userId: opts.userId,
        mediaItemId: media.id,
        seasonNumber: opts.seasonNumber!,
        episodeNumber: opts.episodeNumber!,
        watchedAt,
        plays: 1,
      },
      update: {
        watchedAt,
        plays: { increment: 1 },
      },
    });
  }

  await prisma.watchHistory.create({
    data: {
      userId: opts.userId,
      mediaItemId: media.id,
      watchedAt,
    },
  });

  return { mediaItemId: media.id, watchedAt };
}
