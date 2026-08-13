"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { addMediaItemToDefaultList, removeMediaItemFromDefaultList } from "@/lib/default-lists";

async function requireUserId() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

async function ensureMedia(tmdbId: number, mediaType: "movie" | "tv") {
  // Local-first: prefer the cached MediaItem, fetch from TMDB on miss.
  // The dispatcher handles single-flight + background-refresh; we only
  // need to surface the failure to the user.
  const { item } = await getOrFetchMediaItem("tmdb", String(tmdbId), mediaType);
  if (!item?.id) throw new Error(`Failed to resolve ${mediaType} ${tmdbId}`);
  return item;
}

export async function addMediaToDefaultList(input: { tmdbId: number; mediaType: "movie" | "tv" }) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await addMediaItemToDefaultList({ userId, kind: input.mediaType, mediaItemId: media.id });
  revalidatePath("/lists");
  revalidatePath("/anticipated");
  revalidatePath(`/movies/${input.tmdbId}`);
  if (input.mediaType === "tv") revalidatePath(`/shows/${input.tmdbId}`);
}

export async function removeMediaFromDefaultList(input: { tmdbId: number; mediaType: "movie" | "tv" }) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await removeMediaItemFromDefaultList({ userId, kind: input.mediaType, mediaItemId: media.id });
  revalidatePath("/lists");
  revalidatePath("/anticipated");
  revalidatePath(`/movies/${input.tmdbId}`);
  if (input.mediaType === "tv") revalidatePath(`/shows/${input.tmdbId}`);
}

export async function markWatched(input: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  watchedAt?: Date;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.watchHistory.create({
    data: {
      userId,
      mediaItemId: media.id,
      watchedAt: input.watchedAt ?? new Date(),
      status: "completed",
    },
  });
  // Finished titles leave 想看 / the default list.
  await removeMediaItemFromDefaultList({
    userId,
    kind: input.mediaType,
    mediaItemId: media.id,
  });
  revalidatePath("/history");
  revalidatePath("/stats");
  revalidatePath("/anticipated");
  revalidatePath("/lists");
  if (input.mediaType === "movie") revalidatePath(`/movies/${input.tmdbId}`);
  else revalidatePath(`/shows/${input.tmdbId}`);
}

/**
 * Toggle a title back to unwatched. Removes watch history (movies) or
 * episode progress + show status (TV), deletes the user's rating, and
 * restores the title to 想看 (default list) — watching → watched →
 * unwatched should land back on the Anticipated shelf.
 */
export async function markUnwatched(input: {
  tmdbId: number;
  mediaType: "movie" | "tv";
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);

  if (input.mediaType === "movie") {
    await prisma.watchHistory.deleteMany({
      where: { userId, mediaItemId: media.id },
    });
  } else {
    await prisma.episodeProgress.deleteMany({
      where: { userId, mediaItemId: media.id },
    });
    await prisma.showStatus.deleteMany({
      where: { userId, mediaItemId: media.id },
    });
    await prisma.watchHistory.deleteMany({
      where: { userId, mediaItemId: media.id },
    });
  }

  await prisma.rating.deleteMany({
    where: { userId, mediaItemId: media.id },
  });

  await addMediaItemToDefaultList({
    userId,
    kind: input.mediaType,
    mediaItemId: media.id,
  });

  revalidatePath("/history");
  revalidatePath("/stats");
  revalidatePath("/anticipated");
  revalidatePath("/lists");
  if (input.mediaType === "movie") revalidatePath(`/movies/${input.tmdbId}`);
  else revalidatePath(`/shows/${input.tmdbId}`);
}

export async function rateMedia(input: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  score: number;
}) {
  if (input.score < 1 || input.score > 10) throw new Error("Score must be 1–10");
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.rating.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, score: input.score },
    update: { score: input.score, ratedAt: new Date() },
  });
  revalidatePath("/history");
  revalidatePath("/stats");
  if (input.mediaType === "movie") revalidatePath(`/movies/${input.tmdbId}`);
  else revalidatePath(`/shows/${input.tmdbId}`);
}

export async function upsertReview(input: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  body: string;
  spoiler?: boolean;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  const existing = await prisma.review.findFirst({
    where: { userId, mediaItemId: media.id },
  });
  if (existing) {
    await prisma.review.update({
      where: { id: existing.id },
      data: { body: input.body, spoiler: input.spoiler ?? false },
    });
  } else {
    await prisma.review.create({
      data: {
        userId,
        mediaItemId: media.id,
        body: input.body,
        spoiler: input.spoiler ?? false,
      },
    });
  }
  revalidatePath("/history");
  revalidatePath(`/movies/${input.tmdbId}`);
}

export async function deleteReview(input: { reviewId: string }) {
  const userId = await requireUserId();
  await prisma.review.deleteMany({ where: { id: input.reviewId, userId } });
  revalidatePath("/history");
}

export async function deleteHistoryEntry(input: { id: string }) {
  const userId = await requireUserId();
  const existing = await prisma.watchHistory.findUnique({
    where: { id: input.id },
    select: { userId: true },
  });
  if (!existing || existing.userId !== userId) {
    throw new Error("not_found");
  }
  await prisma.watchHistory.delete({ where: { id: input.id } });
  revalidatePath("/history");
}

/**
 * Delete a single EpisodeProgress row (TV or anime feed item).
 *
 * The feed prefixes the underlying progress id with "tv-" or "anime-" so
 * we strip that before resolving the row.
 *
 * Trade-off: if the user removes the last remaining EpisodeProgress row
 * for the show, we also remove the parent WatchHistory row(s) so /history
 * stays in sync. This mirrors the behavior of `markSeasonUnwatched` in
 * `src/app/(app)/shows/actions.ts`. The user can always re-mark an
 * episode watched from the show detail page.
 */
export async function deleteEpisodeProgress(input: { id: string }) {
  const userId = await requireUserId();
  const existing = await prisma.episodeProgress.findUnique({
    where: { id: input.id },
    select: { userId: true, mediaItemId: true },
  });
  if (!existing || existing.userId !== userId) {
    throw new Error("not_found");
  }
  await prisma.episodeProgress.delete({ where: { id: input.id } });

  const remaining = await prisma.episodeProgress.count({
    where: { userId, mediaItemId: existing.mediaItemId },
  });
  if (remaining === 0) {
    await prisma.watchHistory.deleteMany({
      where: { userId, mediaItemId: existing.mediaItemId },
    });
  }
  revalidatePath("/history");
}

export async function deleteMangaProgress(input: { id: string }) {
  const userId = await requireUserId();
  const existing = await prisma.mangaProgress.findUnique({
    where: { id: input.id },
    select: { userId: true },
  });
  if (!existing || existing.userId !== userId) {
    throw new Error("not_found");
  }
  await prisma.mangaProgress.delete({ where: { id: input.id } });
  revalidatePath("/history");
}

export async function deleteBookProgress(input: { id: string }) {
  const userId = await requireUserId();
  const existing = await prisma.bookProgress.findUnique({
    where: { id: input.id },
    select: { userId: true },
  });
  if (!existing || existing.userId !== userId) {
    throw new Error("not_found");
  }
  await prisma.bookProgress.delete({ where: { id: input.id } });
  revalidatePath("/history");
}

export async function deleteGameProgress(input: { id: string }) {
  const userId = await requireUserId();
  const existing = await prisma.gameProgress.findUnique({
    where: { id: input.id },
    select: { userId: true },
  });
  if (!existing || existing.userId !== userId) {
    throw new Error("not_found");
  }
  await prisma.gameProgress.delete({ where: { id: input.id } });
  revalidatePath("/history");
}