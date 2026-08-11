import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";

/**
 * When a scrobble stops at >= 90% progress, mark the item watched.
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

/**
 * Mid-watch checkpoint: user stopped between MIN_PROGRESS_TO_RECORD (5%) and
 * MIN_PROGRESS_TO_MARK_WATCHED (90%). We persist a WatchHistory row with
 * `status: "watching"` so the in-progress card on Home reflects reality, but
 * we do NOT mark the item watched.
 *
 * Movies get a single WatchHistory row. Episodes get an EpisodeProgress row
 * with the existing partial plays count so the Up-Next card can resume.
 */
export async function markScrobbleInProgress(opts: {
  userId: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  progress: number;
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
        progress: Math.max(0, Math.min(1, opts.progress)),
      },
      update: {
        watchedAt,
        progress: Math.max(0, Math.min(1, opts.progress)),
      },
    });
    return { mediaItemId: media.id, status: "watching" as const };
  }

  await prisma.watchHistory.create({
    data: {
      userId: opts.userId,
      mediaItemId: media.id,
      watchedAt,
      status: "watching",
    },
  });

  return { mediaItemId: media.id, status: "watching" as const };
}
