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

export async function cacheMangaItem(input: {
  anilistId: number;
  mediaType: "manga";
  title: string;
  originalTitle?: string | null;
  overview?: string | null;
  posterPath?: string | null;
  backdropPath?: string | null;
  releaseDate?: string | null;
  year?: number | null;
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

async function ensureMangaMedia(anilistId: number) {
  const existing = await findMediaItem("anilist", String(anilistId));
  if (existing) return existing;
  throw new Error(`AniList manga ${anilistId} not cached yet. Open the detail page first.`);
}

export async function addMangaToWatchlist(input: { anilistId: number }) {
  const userId = await requireUserId();
  const media = await ensureMangaMedia(input.anilistId);
  await prisma.watchlistItem.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id },
    update: {},
  });
  revalidatePath("/manga");
  revalidatePath(`/manga/${input.anilistId}`);
}

export async function removeMangaFromWatchlist(input: { anilistId: number }) {
  const userId = await requireUserId();
  const media = await ensureMangaMedia(input.anilistId);
  await prisma.watchlistItem.deleteMany({ where: { userId, mediaItemId: media.id } });
  revalidatePath("/manga");
  revalidatePath(`/manga/${input.anilistId}`);
}

export async function markMangaChapterRead(input: {
  anilistId: number;
  chapter: number;
  volumes?: number | null;
  readAt?: Date;
}) {
  const userId = await requireUserId();
  const media = await ensureMangaMedia(input.anilistId);
  await prisma.mangaProgress.create({
    data: {
      userId,
      mediaItemId: media.id,
      chapter: input.chapter,
      volumes: input.volumes ?? null,
      readAt: input.readAt ?? new Date(),
      plays: 1,
    },
  });
  revalidatePath(`/manga/${input.anilistId}`);
  revalidatePath("/history");
}

export async function unmarkMangaChapterRead(input: {
  anilistId: number;
  progressId: string;
}) {
  const userId = await requireUserId();
  const media = await ensureMangaMedia(input.anilistId);
  await prisma.mangaProgress.deleteMany({
    where: { id: input.progressId, userId, mediaItemId: media.id },
  });
  revalidatePath(`/manga/${input.anilistId}`);
}

export async function rateManga(input: { anilistId: number; score: number }) {
  if (input.score < 1 || input.score > 10) throw new Error("Score must be 1–10");
  const userId = await requireUserId();
  const media = await ensureMangaMedia(input.anilistId);
  await prisma.rating.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, score: input.score },
    update: { score: input.score, ratedAt: new Date() },
  });
  revalidatePath(`/manga/${input.anilistId}`);
}
