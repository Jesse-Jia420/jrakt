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

export async function addToWatchlist(input: { tmdbId: number; mediaType: "movie" | "tv" }) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.watchlistItem.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id },
    update: {},
  });
  revalidatePath("/watchlist");
  revalidatePath(`/movies/${input.tmdbId}`);
}

export async function removeFromWatchlist(input: { tmdbId: number; mediaType: "movie" | "tv" }) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  await prisma.watchlistItem.deleteMany({ where: { userId, mediaItemId: media.id } });
  revalidatePath("/watchlist");
  revalidatePath(`/movies/${input.tmdbId}`);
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
    },
  });
  revalidatePath("/history");
  revalidatePath("/stats");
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