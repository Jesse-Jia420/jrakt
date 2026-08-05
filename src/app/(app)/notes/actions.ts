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

export async function upsertMediaNote(input: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  body: string;
}) {
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  const body = input.body.trim().slice(0, 2000);

  if (!body) {
    await prisma.mediaItemNote.deleteMany({
      where: { userId, mediaItemId: media.id },
    });
  } else {
    await prisma.mediaItemNote.upsert({
      where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
      create: { userId, mediaItemId: media.id, body },
      update: { body },
    });
  }

  const path = input.mediaType === "tv" ? `/shows/${input.tmdbId}` : `/movies/${input.tmdbId}`;
  revalidatePath(path);
}

export async function updateWatchlistNote(formData: FormData) {
  const userId = await requireUserId();
  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 2000) || null;
  if (!id) throw new Error("id required");
  await prisma.watchlistItem.updateMany({
    where: { id, userId },
    data: { note },
  });
  revalidatePath("/watchlist");
}

export async function updateListEntryNote(formData: FormData) {
  const userId = await requireUserId();
  const entryId = String(formData.get("entryId") ?? "");
  const listId = String(formData.get("listId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 2000) || null;
  if (!entryId || !listId) throw new Error("entryId + listId required");

  const list = await prisma.customList.findFirst({ where: { id: listId, userId } });
  if (!list) throw new Error("Not authorized");

  await prisma.listEntry.updateMany({
    where: { id: entryId, customListId: listId },
    data: { note },
  });
  revalidatePath(`/lists/${listId}`);
  revalidatePath(`/lists/${listId}/edit`);
}
