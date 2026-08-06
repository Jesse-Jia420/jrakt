import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { findMediaItem, findMediaItemByTmdb, type MediaSource } from "@/lib/media";
import { defaultListName, findDefaultList } from "@/lib/default-lists";

/**
 * GET /api/lists
 *
 * Returns the current user's custom lists annotated with whether `tmdbId`
 * (query: tmdbId + mediaType) is already in each list — used by the
 * MediaActions "Add to list" popover so we can show a disabled "✓ In list"
 * state and a "+ Add" button otherwise.
 *
 * Also returns a `defaultList` row when the user has a default list for the
 * requested media kind. The default list surfaces in the popover as the
 * first toggleable row so users can add/remove the current item to/from
 * their default list without opening `/lists`.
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
  const mediaType = (
    ["movie", "tv", "anime", "manga", "book", "game"].includes(mediaTypeRaw) ? mediaTypeRaw : "movie"
  ) as "movie" | "tv" | "anime" | "manga" | "book" | "game";

  // Resolve the source-specific id to a local MediaItem.
  let mediaItemId: string | null = null;
  if (tmdbIdRaw) {
    const source: MediaSource =
      mediaType === "movie" || mediaType === "tv"
        ? "tmdb"
        : mediaType === "anime" || mediaType === "manga"
        ? "anilist"
        : mediaType === "book"
        ? "openlibrary"
        : "igdb";
    const media =
      source === "tmdb"
        ? await findMediaItemByTmdb(Number(tmdbIdRaw), mediaType)
        : await findMediaItem(source, tmdbIdRaw);
    mediaItemId = media?.id ?? null;
  }

  const [lists, defaultListRow] = await Promise.all([
    prisma.customList.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { entries: true } },
        ...(mediaItemId ? { entries: { where: { mediaItemId }, select: { id: true }, take: 1 } } : {}),
      },
    }),
    findDefaultList(session.user.id, mediaType).then((l) =>
      l
        ? prisma.customList.findUnique({
            where: { id: l.id },
            include: {
              _count: { select: { entries: true } },
              ...(mediaItemId
                ? { entries: { where: { mediaItemId }, select: { id: true }, take: 1 } }
                : {}),
            },
          })
        : null
    ),
  ]);

  type EntryWithId = { id: string };
  type ListRow = {
    id: string;
    name: string;
    description: string | null;
    isPublic: boolean;
    itemCount: number;
    isDefault: boolean;
    containsCurrent: boolean;
  };

  const toRow = (
    l: {
      id: string;
      name: string;
      description: string | null;
      isPublic: boolean;
      isDefault: boolean;
      _count: { entries: number };
      entries?: EntryWithId[];
    }
  ): ListRow => ({
    id: l.id,
    name: l.name,
    description: l.description,
    isPublic: l.isPublic,
    itemCount: l._count.entries,
    isDefault: l.isDefault,
    containsCurrent: mediaItemId !== null && Array.isArray(l.entries) && l.entries.length > 0,
  });

  const defaultListId = defaultListRow?.id ?? null;
  const result: ListRow[] = lists
    .filter((l) => l.id !== defaultListId)
    .map(toRow);

  const defaultRow: ListRow | null = defaultListRow ? toRow(defaultListRow) : null;

  return NextResponse.json({
    lists: result,
    defaultList: defaultRow,
    // Friendly default-list name (e.g. "Movies: Watchlist") for the popover
    // header when the user hasn't customized a default yet.
    defaultListLabel: defaultListName(mediaType),
  });
}