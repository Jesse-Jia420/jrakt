import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

/**
 * GET /api/lists
 *
 * Returns the current user's custom lists annotated with whether `tmdbId`
 * (query: tmdbId + mediaType) is already in each list — used by the
 * MediaActions "Add to list" popover so we can show a disabled "✓ In list"
 * state and a "+ Add" button otherwise.
 *
 * Auth: session-based via auth().
 * 401 if unauthenticated.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const tmdbIdRaw = url.searchParams.get("tmdbId");
  const mediaTypeRaw = url.searchParams.get("mediaType") ?? "movie";
  const mediaType = mediaTypeRaw === "tv" ? "tv" : "movie";

  // Resolve tmdbId → local MediaItem id, if provided. We always return the
  // full list set — `containsCurrent` is just false when the lookup fails.
  let mediaItemId: string | null = null;
  if (tmdbIdRaw) {
    const tmdbId = Number(tmdbIdRaw);
    if (Number.isFinite(tmdbId) && tmdbId > 0) {
      const media = await prisma.mediaItem.findUnique({
        where: { tmdbId_mediaType: { tmdbId, mediaType } },
        select: { id: true },
      });
      mediaItemId = media?.id ?? null;
    }
  }

  const lists = await prisma.customList.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { entries: true } },
      ...(mediaItemId
        ? {
            entries: {
              where: { mediaItemId },
              select: { id: true },
              take: 1,
            },
          }
        : {}),
    },
  });

  type EntryWithId = { id: string };
  type ListRow = {
    id: string;
    name: string;
    description: string | null;
    isPublic: boolean;
    itemCount: number;
    containsCurrent: boolean;
  };

  const result: ListRow[] = lists.map((l) => {
    const containsCurrent =
      mediaItemId !== null && Array.isArray((l as { entries?: EntryWithId[] }).entries)
        ? (l as { entries: EntryWithId[] }).entries.length > 0
        : false;
    return {
      id: l.id,
      name: l.name,
      description: l.description,
      isPublic: l.isPublic,
      itemCount: l._count.entries,
      containsCurrent,
    };
  });

  return NextResponse.json({ lists: result });
}
