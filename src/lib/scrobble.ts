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
        status: "completed",
        progress: null,
      },
      update: {
        watchedAt,
        plays: { increment: 1 },
        status: "completed",
        progress: null,
      },
    });
  }

  // Movies: replace any in-progress row with a completed watch.
  if (opts.mediaType === "movie") {
    await prisma.watchHistory.deleteMany({
      where: {
        userId: opts.userId,
        mediaItemId: media.id,
        status: { in: ["watching", "paused"] },
      },
    });
  }

  await prisma.watchHistory.create({
    data: {
      userId: opts.userId,
      mediaItemId: media.id,
      watchedAt,
      status: "completed",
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
 * Movies get a single WatchHistory row (upserted). Episodes get an
 * EpisodeProgress row with partial progress so the Up-Next card can resume.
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
        status: "watching",
        progress: Math.max(0, Math.min(1, opts.progress)),
      },
      update: {
        watchedAt,
        status: "watching",
        progress: Math.max(0, Math.min(1, opts.progress)),
      },
    });
    return { mediaItemId: media.id, status: "watching" as const };
  }

  const existing = await prisma.watchHistory.findFirst({
    where: {
      userId: opts.userId,
      mediaItemId: media.id,
      status: { in: ["watching", "paused"] },
    },
    orderBy: { watchedAt: "desc" },
  });
  if (existing) {
    await prisma.watchHistory.update({
      where: { id: existing.id },
      data: { status: "watching", watchedAt },
    });
  } else {
    await prisma.watchHistory.create({
      data: {
        userId: opts.userId,
        mediaItemId: media.id,
        watchedAt,
        status: "watching",
      },
    });
  }

  return { mediaItemId: media.id, status: "watching" as const };
}

/**
 * Progress fell below 5% — remove any in-progress watching/paused rows so
 * Home no longer shows the title under continue watching.
 */
export async function clearScrobbleInProgress(opts: {
  userId: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}) {
  const { item: media } = await getOrFetchMediaItem(
    "tmdb",
    String(opts.tmdbId),
    opts.mediaType
  );
  if (!media) return { cleared: 0 };

  const isEpisode =
    opts.mediaType === "tv" &&
    opts.seasonNumber != null &&
    opts.episodeNumber != null;

  if (isEpisode) {
    const result = await prisma.episodeProgress.deleteMany({
      where: {
        userId: opts.userId,
        mediaItemId: media.id,
        seasonNumber: opts.seasonNumber!,
        episodeNumber: opts.episodeNumber!,
        status: { in: ["watching", "paused"] },
      },
    });
    return { cleared: result.count };
  }

  const result = await prisma.watchHistory.deleteMany({
    where: {
      userId: opts.userId,
      mediaItemId: media.id,
      status: { in: ["watching", "paused"] },
    },
  });
  return { cleared: result.count };
}
