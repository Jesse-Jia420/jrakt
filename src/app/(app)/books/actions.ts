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

export async function cacheBookItem(input: {
  openLibraryKey: string;
  sourceId: string;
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
    source: "openlibrary" as MediaSource,
    sourceId: input.sourceId,
    mediaType: "book" as MediaKind,
    title: input.title,
    originalTitle: input.originalTitle ?? null,
    overview: input.overview ?? null,
    posterPath: input.posterPath ?? null,
    backdropPath: input.backdropPath ?? null,
    releaseDate: input.releaseDate ?? null,
    year: input.year ?? null,
    runtime: null,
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

async function ensureBookMedia(sourceId: string) {
  const existing = await findMediaItem("openlibrary", sourceId);
  if (existing) return existing;
  throw new Error(`Book ${sourceId} not cached yet. Open the detail page first.`);
}

export async function addBookToWatchlist(input: { sourceId: string }) {
  const userId = await requireUserId();
  const media = await ensureBookMedia(input.sourceId);
  await prisma.watchlistItem.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id },
    update: {},
  });
  revalidatePath("/books");
  revalidatePath(`/books/${input.sourceId}`);
}

export async function removeBookFromWatchlist(input: { sourceId: string }) {
  const userId = await requireUserId();
  const media = await ensureBookMedia(input.sourceId);
  await prisma.watchlistItem.deleteMany({ where: { userId, mediaItemId: media.id } });
  revalidatePath("/books");
  revalidatePath(`/books/${input.sourceId}`);
}

export async function setBookStatus(input: {
  sourceId: string;
  status: "reading" | "finished" | "dnf" | "want";
  currentPage?: number | null;
}) {
  const userId = await requireUserId();
  const media = await ensureBookMedia(input.sourceId);
  const now = new Date();
  const existing = await prisma.bookProgress.findUnique({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
  });
  const data = {
    status: input.status,
    currentPage: input.currentPage ?? existing?.currentPage ?? null,
    startedAt:
      input.status === "reading" && !existing?.startedAt
        ? now
        : existing?.startedAt ?? null,
    finishedAt: input.status === "finished" ? now : existing?.finishedAt ?? null,
  };
  await prisma.bookProgress.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, ...data },
    update: data,
  });
  revalidatePath(`/books/${input.sourceId}`);
}

export async function rateBook(input: { sourceId: string; score: number }) {
  if (input.score < 1 || input.score > 10) throw new Error("Score must be 1–10");
  const userId = await requireUserId();
  const media = await ensureBookMedia(input.sourceId);
  // Store on BookProgress directly; no global Rating row for books.
  const existing = await prisma.bookProgress.findUnique({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
  });
  await prisma.bookProgress.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: {
      userId,
      mediaItemId: media.id,
      status: existing?.status ?? "reading",
      rating: input.score,
    },
    update: { rating: input.score },
  });
  revalidatePath(`/books/${input.sourceId}`);
}
