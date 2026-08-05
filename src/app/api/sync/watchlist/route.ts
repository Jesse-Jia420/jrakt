import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem, findMediaItemByTmdb } from "@/lib/media";

const ItemSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
});

const BodySchema = z.object({
  items: z.array(ItemSchema).min(1).max(500),
});

// v2 media-type enum. `game` is included for forward compatibility (watchlists
// for games will be supported once the IGDB-backed path lands).
// TODO(igdb): add a `game` branch for POST/DELETE once the IGDB adapter ships.
const GetQuerySchema = z.object({
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

/**
 * GET /api/sync/watchlist
 *
 * Query params:
 *   mediaType   'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game' (optional)
 *   limit       1..1000, default 100
 *
 * Returns the current user's watchlist. For TV items the response includes
 * the user's per-show status (ShowStatus) when one exists, so the MCP
 * client can answer "what's on my watchlist that I've started watching?".
 * For v2 media types the response replaces `tmdbId` with `source` +
 * `sourceId` so MCP clients can hand the same identifier back to
 * `jrakt_search` or `jrakt_get_detail` without a TMDB lookup.
 *
 * Auth: Bearer SyncToken (see src/lib/sync-auth).
 */
export async function GET(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const url = new URL(req.url);
  const parse = GetQuerySchema.safeParse({
    mediaType: url.searchParams.get("mediaType") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { mediaType, limit } = parse.data;

  // `game` is accepted in the enum but the backend doesn't yet persist
  // game rows in WatchlistItem — return an empty list for it.
  if (mediaType === "game") {
    // TODO(igdb): join to the IGDB-backed watchlist table once it exists.
    return NextResponse.json({ items: [], count: 0 });
  }

  const rows = await prisma.watchlistItem.findMany({
    where: {
      userId: ctx.user.id,
      mediaItem: mediaType ? { mediaType } : undefined,
    },
    orderBy: { addedAt: "desc" },
    take: limit,
    include: {
      mediaItem: {
        select: {
          id: true,
          tmdbId: true,
          source: true,
          sourceId: true,
          mediaType: true,
          title: true,
        },
      },
    },
  });

  const mediaItemIds = rows.map((r) => r.mediaItemId);
  const showStatuses = mediaItemIds.length
    ? await prisma.showStatus.findMany({
        where: { userId: ctx.user.id, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, status: true },
      })
    : [];
  const statusByMediaItem = new Map(showStatuses.map((s) => [s.mediaItemId, s.status]));

  const items = rows.map((r) => {
    const isTmdb = r.mediaItem.source === "tmdb";
    const item: Record<string, unknown> = {
      title: r.mediaItem.title,
      mediaType: r.mediaItem.mediaType,
      source: r.mediaItem.source,
      sourceId: r.mediaItem.sourceId ?? undefined,
      addedAt: r.addedAt.toISOString(),
      status: statusByMediaItem.get(r.mediaItemId) ?? "queued",
    };
    if (isTmdb) {
      item.tmdbId = r.mediaItem.tmdbId;
    }
    return item;
  });

  return NextResponse.json({ items, count: items.length });
}

export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  let added = 0;
  for (const item of body.items) {
    const detail = item.mediaType === "tv" ? await tmdb.tvDetail(item.tmdbId) : await tmdb.movieDetail(item.tmdbId);
    const media = await cacheMediaItem(detail, item.mediaType);
    await prisma.watchlistItem.upsert({
      where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
      create: { userId: ctx.user.id, mediaItemId: media.id },
      update: {},
    });
    added++;
  }
  return NextResponse.json({ added });
}

export async function DELETE(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  let removed = 0;
  for (const item of body.items) {
    const media = await findMediaItemByTmdb(item.tmdbId, item.mediaType);
    if (!media) continue;
    const r = await prisma.watchlistItem.deleteMany({
      where: { userId: ctx.user.id, mediaItemId: media.id },
    });
    removed += r.count;
  }
  return NextResponse.json({ removed });
}