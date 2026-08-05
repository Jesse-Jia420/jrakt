"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem, findMediaItem, findMediaItemByTmdb, type MediaSource } from "@/lib/media";

/** Get the current user, else throw. */
async function requireUser() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user;
}

/** Ensure a list belongs to the current user, else throw. */
async function requireOwnedList(listId: string) {
  const user = await requireUser();
  const list = await prisma.customList.findUnique({ where: { id: listId } });
  if (!list) throw new Error("List not found");
  if (list.userId !== user.id) throw new Error("Not authorized");
  return { user, list };
}

/** Ensure a MediaItem exists locally; create from TMDB detail if needed. */
async function ensureMedia(input: {
  tmdbId: number;
  mediaType: "movie" | "tv" | "anime" | "manga" | "book" | "game";
  sourceId?: string;
}) {
  if (input.mediaType === "movie" || input.mediaType === "tv") {
    const local = await findMediaItemByTmdb(input.tmdbId, input.mediaType);
    if (local) return local;
    const detail = input.mediaType === "tv" ? await tmdb.tvDetail(input.tmdbId) : await tmdb.movieDetail(input.tmdbId);
    return cacheMediaItem(detail, input.mediaType);
  }
  const source: MediaSource = input.mediaType === "anime" || input.mediaType === "manga" ? "anilist" : input.mediaType === "book" ? "openlibrary" : "igdb";
  const sourceId = input.sourceId ?? String(input.tmdbId);
  const local = await findMediaItem(source, sourceId);
  if (!local) throw new Error(`${input.mediaType} ${sourceId} not cached yet. Open the detail page first.`);
  return local;
}

// --- List CRUD ---------------------------------------------------------------

export async function createList(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  const isPublic = formData.get("isPublic") === "on" || formData.get("isPublic") === "true";

  if (!name) throw new Error("Name is required");
  if (name.length > 80) throw new Error("Name is too long (max 80 chars)");

  const list = await prisma.customList.create({
    data: { userId: user.id, name, description, isPublic },
  });
  revalidatePath("/lists");
  redirect(`/lists/${list.id}`);
}

export async function updateList(formData: FormData) {
  const listId = String(formData.get("listId") ?? "");
  if (!listId) throw new Error("listId is required");
  const { list } = await requireOwnedList(listId);

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  const isPublic = formData.get("isPublic") === "on" || formData.get("isPublic") === "true";

  if (!name) throw new Error("Name is required");

  await prisma.customList.update({
    where: { id: list.id },
    data: { name, description, isPublic },
  });

  revalidatePath(`/lists/${listId}`);
  revalidatePath(`/lists/${listId}/edit`);
  revalidatePath(`/lists`);
  revalidatePath(`/lists/public/${listId}`);
}

export async function deleteList(formData: FormData) {
  const listId = String(formData.get("listId") ?? "");
  if (!listId) throw new Error("listId is required");
  const { list } = await requireOwnedList(listId);
  await prisma.customList.delete({ where: { id: list.id } });
  revalidatePath("/lists");
  redirect("/lists");
}

// --- List entries ------------------------------------------------------------

export async function addListEntry(formData: FormData) {
  const listId = String(formData.get("listId") ?? "");
  const rawTmdbId = String(formData.get("tmdbId") ?? "").trim();
  const mediaTypeRaw = String(formData.get("mediaType") ?? "movie");
  const mediaType = mediaTypeRaw === "tv" ? "tv" : "movie";

  if (!listId) throw new Error("listId is required");
  if (!rawTmdbId) throw new Error("tmdbId is required");
  const tmdbId = Number(rawTmdbId);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) throw new Error("Invalid tmdbId");

  const { list } = await requireOwnedList(listId);
    const media = await ensureMedia({ tmdbId, mediaType });

  // Compute next position (max + 1, or 0 if empty).
  const agg = await prisma.listEntry.aggregate({
    where: { customListId: list.id },
    _max: { position: true },
  });
  const position = (agg._max.position ?? -1) + 1;

  await prisma.listEntry.upsert({
    where: {
      customListId_mediaItemId: { customListId: list.id, mediaItemId: media.id },
    },
    create: { customListId: list.id, mediaItemId: media.id, position },
    update: {}, // already on the list — no-op
  });

  revalidatePath(`/lists/${listId}`);
  revalidatePath(`/lists/${listId}/edit`);
}

/**
 * Add a media item to one of the current user's custom lists.
 * Designed for typed input (no FormData) — used by the MediaActions popover.
 * Verifies list ownership via requireOwnedList, ensures the local MediaItem
 * exists (caches from TMDB if missing), and upserts the ListEntry.
 */
export async function addMediaToList(input: {
  listId: string;
  tmdbId: number;
  mediaType: "movie" | "tv" | "anime" | "manga" | "book" | "game";
  sourceId?: string;
}): Promise<{ added: true } | { error: string }> {
  if (!input.listId) return { error: "listId is required" };
  if ((!Number.isFinite(input.tmdbId) || input.tmdbId <= 0) && !input.sourceId)
    return { error: "Invalid media identifier" };

  try {
    const { list } = await requireOwnedList(input.listId);
    const media = await ensureMedia(input);

    // Compute next position (max + 1, or 0 if empty).
    const agg = await prisma.listEntry.aggregate({
      where: { customListId: list.id },
      _max: { position: true },
    });
    const position = (agg._max.position ?? -1) + 1;

    await prisma.listEntry.upsert({
      where: {
        customListId_mediaItemId: { customListId: list.id, mediaItemId: media.id },
      },
      create: { customListId: list.id, mediaItemId: media.id, position },
      update: {}, // already on the list — no-op
    });

    revalidatePath(`/lists/${list.id}`);
    revalidatePath(`/lists/${list.id}/edit`);
    return { added: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Create a new list and immediately add the given media item to it.
 * Used by the inline "+ Create new list" option in the MediaActions popover.
 */
export async function createListWithMedia(input: {
  name: string;
  description?: string | null;
  tmdbId: number;
  mediaType: "movie" | "tv" | "anime" | "manga" | "book" | "game";
  sourceId?: string;
}): Promise<
  | { listId: string; added: true }
  | { error: string }
> {
  const name = (input.name ?? "").trim();
  if (!name) return { error: "Name is required" };
  if (name.length > 80) return { error: "Name is too long (max 80 chars)" };
  if ((!Number.isFinite(input.tmdbId) || input.tmdbId <= 0) && !input.sourceId)
    return { error: "Invalid media identifier" };

  try {
    const user = await requireUser();
    const description = (input.description ?? "").trim() || null;

    // Create the list first; surfaces duplicate-name conflicts (unique on userId+name).
    const list = await prisma.customList.create({
      data: { userId: user.id, name, description, isPublic: false },
    });

    const media = await ensureMedia(input);
    await prisma.listEntry.create({
      data: { customListId: list.id, mediaItemId: media.id, position: 0 },
    });

    revalidatePath("/lists");
    revalidatePath(`/lists/${list.id}`);
    return { listId: list.id, added: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function removeListEntry(formData: FormData) {
  const listId = String(formData.get("listId") ?? "");
  const entryId = String(formData.get("entryId") ?? "");
  if (!listId || !entryId) throw new Error("listId + entryId required");
  const { list } = await requireOwnedList(listId);

  // Verify the entry actually belongs to the list.
  const entry = await prisma.listEntry.findUnique({ where: { id: entryId } });
  if (!entry || entry.customListId !== list.id) throw new Error("Entry not found in list");

  await prisma.listEntry.delete({ where: { id: entryId } });

  // Tighten positions so they stay contiguous.
  await prisma.$executeRawUnsafe(
    `UPDATE "ListEntry" SET position = position - 1 WHERE "customListId" = ? AND position > ?`,
    list.id,
    entry.position
  );

  revalidatePath(`/lists/${listId}`);
  revalidatePath(`/lists/${listId}/edit`);
}

export type MoveListEntryInput = {
  entryId: string;
  targetPosition: number;
};

export async function moveListEntry({
  entryId,
  targetPosition,
}: MoveListEntryInput) {
  if (!entryId) throw new Error("entryId required");
  if (!Number.isInteger(targetPosition) || targetPosition < 0) {
    throw new Error("targetPosition must be a non-negative integer");
  }

  // Load the entry first to discover its owning list, then verify ownership.
  const entry = await prisma.listEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new Error("Entry not found");

  // requireOwnedList re-checks ownership; we use the list id from the entry.
  await requireOwnedList(entry.customListId);
  const listId = entry.customListId;

  // Re-read all entries for the list ordered by their current position.
  // We don't trust positions to be contiguous — recompute them after the move.
  await prisma.$transaction(async (tx) => {
    const entries = await tx.listEntry.findMany({
      where: { customListId: listId },
      orderBy: { position: "asc" },
      select: { id: true },
    });

    const ids = entries.map((e) => e.id);
    const fromIndex = ids.indexOf(entryId);
    if (fromIndex === -1) throw new Error("Entry not in list");

    const clamped = Math.max(0, Math.min(targetPosition, ids.length - 1));
    if (clamped === fromIndex) return; // no-op

    // Splice: remove dragged entry, insert at target index.
    const reordered = [...ids];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(clamped, 0, moved);

    // Write back positions 0..n-1 sequentially.
    await Promise.all(
      reordered.map((id, idx) =>
        tx.listEntry.update({
          where: { id },
          data: { position: idx },
        })
      )
    );
  });

  revalidatePath(`/lists/${listId}`);
  revalidatePath(`/lists/${listId}/edit`);
  revalidatePath(`/lists/public/${listId}`);
}
