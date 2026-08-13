"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import type { MediaKind, MediaSource } from "@/lib/cache/media-item-cache";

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

/**
 * Resolve the MediaItem for any kind via the local-first dispatcher.
 *
 * The dispatcher prefers the cached row; on miss it fetches the row from
 * the upstream API (TMDB / AniList / OpenLibrary / IGDB) and persists it.
 * We propagate the failure so callers can decide whether to surface a
 * user-facing error or fall back to a placeholder.
 */
async function ensureMedia(input: {
  tmdbId: number;
  mediaType: MediaKind;
  sourceId?: string;
}) {
  let source: MediaSource;
  let kindForDispatch: MediaKind;
  let sourceId: string;
  switch (input.mediaType) {
    case "movie":
    case "tv":
      source = "tmdb";
      kindForDispatch = input.mediaType;
      sourceId = String(input.tmdbId);
      break;
    case "anime":
    case "manga":
      source = "anilist";
      kindForDispatch = input.mediaType;
      sourceId = input.sourceId ?? String(input.tmdbId);
      break;
    case "book":
      source = "openlibrary";
      kindForDispatch = "book";
      sourceId = input.sourceId ?? String(input.tmdbId);
      break;
    case "game":
      source = "igdb";
      kindForDispatch = "game";
      sourceId = input.sourceId ?? String(input.tmdbId);
      break;
    default:
      throw new Error(`Unsupported mediaType: ${input.mediaType}`);
  }
  const { item } = await getOrFetchMediaItem(source, sourceId, kindForDispatch);
  if (!item?.id) {
    throw new Error(
      `${input.mediaType} ${sourceId} not cached yet. Open the detail page first.`
    );
  }
  return item;
}

// --- List CRUD ---------------------------------------------------------------

export async function createList(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  const isPublic = formData.get("isPublic") === "on" || formData.get("isPublic") === "true";
  // Optional mediaType — null means "any kind / mixed". When set, the
  // list will be filtered to that media type on the index page so users
  // can keep their "movie lists" and "game lists" separate.
  const mediaTypeRaw = String(formData.get("mediaType") ?? "").trim();
  const mediaType = mediaTypeRaw === "" ? null : mediaTypeRaw;

  if (!name) throw new Error("Name is required");
  if (name.length > 80) throw new Error("Name is too long (max 80 chars)");
  if (
    mediaType !== null &&
    !["movie", "tv", "anime", "manga", "book", "game", "music"].includes(mediaType)
  ) {
    throw new Error("Invalid mediaType");
  }

  const list = await prisma.customList.create({
    data: { userId: user.id, name, description, isPublic, mediaType },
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
  const mediaTypeRaw = String(formData.get("mediaType") ?? "").trim();
  const mediaType = mediaTypeRaw === "" ? null : mediaTypeRaw;
  if (
    mediaType !== null &&
    !["movie", "tv", "anime", "manga", "book", "game", "music"].includes(mediaType)
  ) {
    throw new Error("Invalid mediaType");
  }

  if (!name) throw new Error("Name is required");

  await prisma.customList.update({
    where: { id: list.id },
    data: { name, description, isPublic, mediaType },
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
  mediaType: MediaKind;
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
    if (list.isDefault) revalidatePath("/anticipated");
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
  mediaType: MediaKind;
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

export async function removeMediaFromList(input: {
  listId: string;
  tmdbId: number;
  mediaType: MediaKind;
  sourceId?: string;
}): Promise<{ removed: true } | { error: string }> {
  try {
    const { list } = await requireOwnedList(input.listId);
    const media = await ensureMedia(input);
    await prisma.listEntry.deleteMany({ where: { customListId: list.id, mediaItemId: media.id } });
    revalidatePath(`/lists/${list.id}`);
    revalidatePath(`/lists/${list.id}/edit`);
    if (list.isDefault) revalidatePath("/anticipated");
    return { removed: true };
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

// --- Default-list-per-kind settings --------------------------------------

export type SetDefaultListForKindResult =
  | { ok: true; listId: string | null }
  | { error: string };

/**
 * Set the user's default CustomList for a media kind (movie/tv/anime/manga/
 * book/game). The default is what "+ List" on a detail page writes to by
 * default, and what the per-kind card on `/lists` shows.
 *
 * Pass `listId` to mark that list as the default (replacing any prior default
 * for the same kind). Pass `null` or empty to un-mark all defaults for the
 * kind (the user keeps their lists but no longer has a "+ List" target).
 *
 * The chosen list must belong to the current user. We do NOT auto-create
 * the per-kind system default — if the user wants the original "Movies:
 * Watchlist" row back, they can re-create it manually.
 */
export async function setDefaultListForKind(input: {
  kind: MediaKind;
  listId: string | null;
}): Promise<SetDefaultListForKindResult> {
  try {
    const user = await requireUser();
    const { kind, listId } = input;

    if (!["movie", "tv", "anime", "manga", "book", "game"].includes(kind)) {
      return { error: `Invalid kind: ${kind}` };
    }

    // 1. Clear existing default flag for this (user, kind). The system default
    //    rows share the same shape, so this also clears any pre-existing
    //    default for the kind the user might have set previously.
    await prisma.customList.updateMany({
      where: { userId: user.id, isDefault: true },
      data: { isDefault: false },
    });

    if (listId) {
      // 2a. Validate ownership.
      const list = await prisma.customList.findUnique({ where: { id: listId } });
      if (!list || list.userId !== user.id) {
        return { error: "List not found" };
      }
      // 2b. Mark the new default.
      await prisma.customList.update({
        where: { id: listId },
        data: { isDefault: true },
      });
    }

    revalidatePath("/settings");
    revalidatePath("/lists");
    return { ok: true, listId: listId ?? null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
