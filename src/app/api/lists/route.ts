import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { findMediaItem, findMediaItemByTmdb, type MediaSource } from "@/lib/media";

/**
 * GET /api/lists
 *
 * Returns the current user's custom lists annotated with whether `tmdbId`
 * (query: tmdbId + mediaType) is already in each list — used by the
 * MediaActions "Add to list" popover so we can show a disabled "✓ In list"
 * state and a "+ Add" button otherwise.
 *
 * Also returns a `systemDefault` row when the requested media type has an
 * implicit "default watchlist" (currently `movie` and `tv`). The system
 * default is just the user's `WatchlistItem` rows for that mediaType — but
 * in the popover it surfaces as the first toggleable row, so users can
 * add/remove the current item without having to open `/watchlist`.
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
  const mediaType = (mediaTypeRaw === "tv" || mediaTypeRaw === "anime" || mediaTypeRaw === "manga" || mediaTypeRaw === "book" || mediaTypeRaw === "game" ? mediaTypeRaw : "movie") as "movie" | "tv" | "anime" | "manga" | "book" | "game";

  // Resolve the source-specific id to a local MediaItem.
  let mediaItemId: string | null = null;
  if (tmdbIdRaw) {
    const source: MediaSource = mediaType === "movie" || mediaType === "tv" ? "tmdb" : mediaType === "anime" || mediaType === "manga" ? "anilist" : mediaType === "book" ? "openlibrary" : "igdb";
    const media = source === "tmdb"
      ? await findMediaItemByTmdb(Number(tmdbIdRaw), mediaType)
      : await findMediaItem(source, tmdbIdRaw);
    mediaItemId = media?.id ?? null;
  }

  const [lists, defaultCount, inDefault] = await Promise.all([
    prisma.customList.findMany({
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
    }),
    // Only movie + tv have a system default watchlist today.
    mediaType === "movie" || mediaType === "tv"
      ? prisma.watchlistItem.count({
          where: { userId: session.user.id, mediaItem: { mediaType } },
        })
      : Promise.resolve(null),
    // Is the current item already on the implicit default watchlist?
    mediaItemId && (mediaType === "movie" || mediaType === "tv")
      ? prisma.watchlistItem.findFirst({
          where: { userId: session.user.id, mediaItemId },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);

  type EntryWithId = { id: string };
  type ListRow = {
    id: string;
    name: string;
    description: string | null;
    isPublic: boolean;
    itemCount: number;
    containsCurrent: boolean;
    isSystem?: boolean;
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

  // System default watchlist row (movie / tv only). The popover treats this
  // as a first-class toggleable list — the only difference from a custom
  // list is the visual badge + the dedicated toggle path (addToWatchlist /
  // removeFromWatchlist).
  let systemDefault: ListRow | null = null;
  if (mediaType === "movie" || mediaType === "tv") {
    systemDefault = {
      id: "__default__",
      name: mediaType === "movie" ? "Movies: Watchlist" : "TV: Watchlist",
      description: null,
      isPublic: false,
      itemCount: defaultCount ?? 0,
      containsCurrent: Boolean(inDefault),
      isSystem: true,
    };
  }

  return NextResponse.json({ lists: result, systemDefault });
}
