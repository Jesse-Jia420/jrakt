"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem } from "@/lib/media";
import { DEFAULT_STATUS, isStatus, type Status } from "@/lib/status";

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

/**
 * Set the user's status for a given media item.
 *
 * `scope: "show"` writes a per-show override (ShowStatus) so the status is
 * independent of per-episode progress. `scope: "movie"` writes the status
 * onto the latest WatchHistory row for the movie.
 */
export async function setStatus(input: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  status: Status;
  scope?: "show" | "movie";
}) {
  if (!isStatus(input.status)) throw new Error("Invalid status");
  const userId = await requireUserId();
  const media = await ensureMedia(input.tmdbId, input.mediaType);
  const scope = input.scope ?? (input.mediaType === "tv" ? "show" : "movie");

  if (scope === "show" || input.mediaType === "tv") {
    await prisma.showStatus.upsert({
      where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
      create: { userId, mediaItemId: media.id, status: input.status },
      update: { status: input.status },
    });
  } else {
    // Movies: stamp the status onto the most recent WatchHistory row for this
    // media item, or create a placeholder row if none exists.
    const existing = await prisma.watchHistory.findFirst({
      where: { userId, mediaItemId: media.id },
      orderBy: { watchedAt: "desc" },
    });
    if (existing) {
      await prisma.watchHistory.update({
        where: { id: existing.id },
        data: { status: input.status },
      });
    } else {
      await prisma.watchHistory.create({
        data: {
          userId,
          mediaItemId: media.id,
          watchedAt: new Date(),
          status: input.status,
          plays: 1,
        },
      });
    }
  }

  revalidatePath("/watchlist");
  revalidatePath("/history");
  revalidatePath(`/movies/${input.tmdbId}`);
  revalidatePath(`/shows/${input.tmdbId}`);
}

/**
 * Resolve the user's current status for an item:
 *  1. ShowStatus override (always wins)
 *  2. Latest WatchHistory.status (for movies)
 *  3. DEFAULT_STATUS
 */
export async function getStatusForUser(
  userId: string,
  mediaItemId: string,
  mediaType: "movie" | "tv"
): Promise<Status> {
  const override = await prisma.showStatus.findUnique({
    where: { userId_mediaItemId: { userId, mediaItemId } },
  });
  if (override) return isStatus(override.status) ? override.status : DEFAULT_STATUS;

  const recent = await prisma.watchHistory.findFirst({
    where: { userId, mediaItemId },
    orderBy: { watchedAt: "desc" },
    select: { status: true },
  });
  if (recent && isStatus(recent.status)) return recent.status;
  return DEFAULT_STATUS;
}