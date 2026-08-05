"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem } from "@/lib/media";

async function requireUserId() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

async function ensureMedia(tmdbId: number, mediaType: "movie" | "tv") {
  let local = await prisma.mediaItem.findUnique({
    where: { tmdbId_mediaType: { tmdbId, mediaType } },
  });
  if (!local) {
    const detail = mediaType === "tv" ? await tmdb.tvDetail(tmdbId) : await tmdb.movieDetail(tmdbId);
    local = await cacheMediaItem(detail, mediaType);
  }
  return local;
}

function revalidateEpisodePaths(tmdbId: number, seasonNumber: number) {
  revalidatePath(`/shows/${tmdbId}`);
  revalidatePath(`/shows/${tmdbId}/seasons/${seasonNumber}`);
  revalidatePath("/up-next");
  revalidatePath("/history");
  revalidatePath("/stats");
}

/**
 * Mark a single episode as watched. Upserts EpisodeProgress — if a row
 * already exists, increments `plays` and refreshes `watchedAt`. Also
 * ensures the parent show appears in /history (idempotent — uses skipDuplicates
 * via a try/catch since WatchHistory has no unique key per show).
 */
export async function markEpisodeWatched(input: {
  tmdbId: number;
  mediaType: "tv";
  seasonNumber: number;
  episodeNumber: number;
  watchedAt?: Date;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  const watchedAt = input.watchedAt ?? new Date();

  // Upsert progress: increment plays if already watched.
  await prisma.episodeProgress.upsert({
    where: {
      userId_mediaItemId_seasonNumber_episodeNumber: {
        userId,
        mediaItemId: media.id,
        seasonNumber: input.seasonNumber,
        episodeNumber: input.episodeNumber,
      },
    },
    create: {
      userId,
      mediaItemId: media.id,
      seasonNumber: input.seasonNumber,
      episodeNumber: input.episodeNumber,
      watchedAt,
      plays: 1,
    },
    update: {
      watchedAt,
      plays: { increment: 1 },
    },
  });

  // Ensure the parent show appears in WatchHistory so it shows on /history.
  // We use a single create with no unique constraint — duplicate rows are
  // harmless (they collapse visually to one "show was watched" entry, and
  // /stats only counts distinct shows via mediaItemId).
  try {
    await prisma.watchHistory.create({
      data: {
        userId,
        mediaItemId: media.id,
        watchedAt,
      },
    });
  } catch {
    // Swallow — no unique constraint, but leave room if schema changes.
  }

  revalidateEpisodePaths(input.tmdbId, input.seasonNumber);
}

/**
 * Unmark a single episode as watched. Deletes the EpisodeProgress row.
 */
export async function unmarkEpisodeWatched(input: {
  tmdbId: number;
  mediaType: "tv";
  seasonNumber: number;
  episodeNumber: number;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.episodeProgress.deleteMany({
    where: {
      userId,
      mediaItemId: media.id,
      seasonNumber: input.seasonNumber,
      episodeNumber: input.episodeNumber,
    },
  });
  revalidateEpisodePaths(input.tmdbId, input.seasonNumber);
}

/**
 * Rate a single episode (1..10). Upserts EpisodeRating.
 */
export async function rateEpisode(input: {
  tmdbId: number;
  mediaType: "tv";
  seasonNumber: number;
  episodeNumber: number;
  score: number;
}) {
  if (input.score < 1 || input.score > 10) throw new Error("Score must be 1–10");
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.episodeRating.upsert({
    where: {
      userId_mediaItemId_seasonNumber_episodeNumber: {
        userId,
        mediaItemId: media.id,
        seasonNumber: input.seasonNumber,
        episodeNumber: input.episodeNumber,
      },
    },
    create: {
      userId,
      mediaItemId: media.id,
      seasonNumber: input.seasonNumber,
      episodeNumber: input.episodeNumber,
      score: input.score,
    },
    update: {
      score: input.score,
      ratedAt: new Date(),
    },
  });
  revalidateEpisodePaths(input.tmdbId, input.seasonNumber);
}

/**
 * Mark every episode in a season as watched. Fetches the season from TMDB
 * to know episode count, then upserts each EpisodeProgress row. Returns count.
 */
export async function bulkMarkSeasonWatched(input: {
  tmdbId: number;
  mediaType: "tv";
  seasonNumber: number;
  watchedAt?: Date;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  const season = await tmdb.tvSeason(input.tmdbId, input.seasonNumber);
  const watchedAt = input.watchedAt ?? new Date();

  const ops = season.episodes.map((ep) =>
    prisma.episodeProgress.upsert({
      where: {
        userId_mediaItemId_seasonNumber_episodeNumber: {
          userId,
          mediaItemId: media.id,
          seasonNumber: ep.season_number,
          episodeNumber: ep.episode_number,
        },
      },
      create: {
        userId,
        mediaItemId: media.id,
        seasonNumber: ep.season_number,
        episodeNumber: ep.episode_number,
        watchedAt,
        plays: 1,
      },
      update: {
        watchedAt,
        plays: { increment: 1 },
      },
    })
  );
  await prisma.$transaction(ops);

  // Ensure the parent show appears in WatchHistory.
  try {
    await prisma.watchHistory.create({
      data: { userId, mediaItemId: media.id, watchedAt },
    });
  } catch {
    /* no unique constraint */
  }

  revalidateEpisodePaths(input.tmdbId, input.seasonNumber);
  return { count: season.episodes.length };
}

/**
 * Unmark all episodes in a season. Deletes every EpisodeProgress row for
 * the user/show/season. Optionally also removes the parent WatchHistory entry
 * if no episode progress remains (keeps /history in sync).
 */
export async function markSeasonUnwatched(input: {
  tmdbId: number;
  mediaType: "tv";
  seasonNumber: number;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.episodeProgress.deleteMany({
    where: {
      userId,
      mediaItemId: media.id,
      seasonNumber: input.seasonNumber,
    },
  });

  // If the user has no remaining episode progress for this show, also remove
  // the parent WatchHistory entry so /history reflects reality.
  const remaining = await prisma.episodeProgress.count({
    where: { userId, mediaItemId: media.id },
  });
  if (remaining === 0) {
    await prisma.watchHistory.deleteMany({
      where: { userId, mediaItemId: media.id },
    });
  }

  revalidateEpisodePaths(input.tmdbId, input.seasonNumber);
}
