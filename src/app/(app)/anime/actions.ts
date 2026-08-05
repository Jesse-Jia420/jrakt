"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  findMediaItem,
  upsertMediaItem,
  type MediaKind,
  type MediaSource,
} from "@/lib/media";

/**
 * Cache a normalized AniList media object into the local MediaItem table.
 * Returns the local row. Server-action safe — uses Prisma directly.
 */
export async function cacheAniListItem(input: {
  anilistId: number;
  mediaType: "anime" | "manga";
  title: string;
  originalTitle?: string | null;
  overview?: string | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  releaseDate?: string | null;
  year?: number | null;
  runtime?: number | null;
  rating?: number | null;
  popularity?: number | null;
  genres?: string[];
  metadata?: Record<string, unknown>;
}) {
  return upsertMediaItem({
    source: "anilist" as MediaSource,
    sourceId: String(input.anilistId),
    mediaType: input.mediaType as MediaKind,
    title: input.title,
    originalTitle: input.originalTitle ?? null,
    overview: input.overview ?? null,
    posterPath: input.posterPath ?? null,
    backdropPath: input.backdropPath ?? null,
    releaseDate: input.releaseDate ?? null,
    year: input.year ?? null,
    runtime: input.runtime ?? null,
    rating: input.rating ?? null,
    popularity: input.popularity ?? null,
    genres: input.genres,
    metadata: input.metadata,
  });
}

async function requireUserId() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

async function ensureAniListMedia(
  anilistId: number,
  mediaType: "anime" | "manga"
) {
  const existing = await findMediaItem("anilist", String(anilistId));
  if (existing) return existing;
  throw new Error(
    `AniList ${mediaType} ${anilistId} not cached yet. Open the detail page first.`
  );
}

export async function addAnimeToWatchlist(input: { anilistId: number }) {
  const userId = await requireUserId();
  const media = await ensureAniListMedia(input.anilistId, "anime");
  await prisma.watchlistItem.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id },
    update: {},
  });
  revalidatePath("/anime");
  revalidatePath(`/anime/${input.anilistId}`);
}

export async function removeAnimeFromWatchlist(input: { anilistId: number }) {
  const userId = await requireUserId();
  const media = await ensureAniListMedia(input.anilistId, "anime");
  await prisma.watchlistItem.deleteMany({ where: { userId, mediaItemId: media.id } });
  revalidatePath("/anime");
  revalidatePath(`/anime/${input.anilistId}`);
}

export async function setAnimeStatus(input: {
  anilistId: number;
  status: "planning" | "watching" | "completed" | "paused" | "dropped" | "rewatching";
}) {
  const userId = await requireUserId();
  const media = await ensureAniListMedia(input.anilistId, "anime");
  await prisma.showStatus.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, status: input.status },
    update: { status: input.status },
  });
  revalidatePath(`/anime/${input.anilistId}`);
}

export async function markAnimeWatched(input: {
  anilistId: number;
  episodeNumber: number;
  watchedAt?: Date;
}) {
  const userId = await requireUserId();
  const media = await ensureAniListMedia(input.anilistId, "anime");
  const watchedAt = input.watchedAt ?? new Date();
  // We reuse EpisodeProgress with seasonNumber=0, episodeNumber=input.episodeNumber.
  // The unique key is (userId, mediaItemId, seasonNumber, episodeNumber) — 0 is fine
  // because no real anime season is 0 (AniList uses positive season numbers).
  await prisma.episodeProgress.upsert({
    where: {
      userId_mediaItemId_seasonNumber_episodeNumber: {
        userId,
        mediaItemId: media.id,
        seasonNumber: 0,
        episodeNumber: input.episodeNumber,
      },
    },
    create: {
      userId,
      mediaItemId: media.id,
      seasonNumber: 0,
      episodeNumber: input.episodeNumber,
      watchedAt,
      plays: 1,
    },
    update: { watchedAt, plays: { increment: 1 } },
  });
  // Also drop a parent WatchHistory row so the show appears on /history.
  try {
    await prisma.watchHistory.create({
      data: { userId, mediaItemId: media.id, watchedAt },
    });
  } catch {
    /* no unique constraint */
  }
  revalidatePath(`/anime/${input.anilistId}`);
  revalidatePath("/history");
}

export async function unmarkAnimeWatched(input: {
  anilistId: number;
  episodeNumber: number;
}) {
  const userId = await requireUserId();
  const media = await ensureAniListMedia(input.anilistId, "anime");
  await prisma.episodeProgress.deleteMany({
    where: {
      userId,
      mediaItemId: media.id,
      seasonNumber: 0,
      episodeNumber: input.episodeNumber,
    },
  });
  revalidatePath(`/anime/${input.anilistId}`);
}

export async function rateAnime(input: { anilistId: number; score: number }) {
  if (input.score < 1 || input.score > 10) throw new Error("Score must be 1–10");
  const userId = await requireUserId();
  const media = await ensureAniListMedia(input.anilistId, "anime");
  await prisma.rating.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, score: input.score },
    update: { score: input.score, ratedAt: new Date() },
  });
  revalidatePath(`/anime/${input.anilistId}`);
}
