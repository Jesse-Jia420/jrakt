import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";

const ItemSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
  rating: z.number().int().min(1).max(10),
});

const BodySchema = z.object({
  items: z.array(ItemSchema).min(1).max(500),
});

const GetQuerySchema = z.object({
  minRating: z.coerce.number().int().min(1).max(10).optional(),
  since: z.string().datetime().optional(),
  // v2: filter by media type. `game` is accepted in the enum for
  // forward-compat, but `rating` rows only attach to MediaItems persisted
  // from movie/tv/anilist/openlibrary today, so a `game` filter returns [].
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

/**
 * GET /api/sync/ratings
 *
 * Query params:
 *   minRating   1..10 (optional) — only return ratings at or above this score
 *   since       ISO datetime (optional) — only ratings made on or after this date
 *   mediaType   'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game' (optional)
 *   limit       1..1000, default 100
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
    minRating: url.searchParams.get("minRating") ?? undefined,
    since: url.searchParams.get("since") ?? undefined,
    mediaType: url.searchParams.get("mediaType") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { minRating, since, mediaType, limit } = parse.data;

  const rows = await prisma.rating.findMany({
    where: {
      userId: ctx.user.id,
      ...(minRating != null ? { score: { gte: minRating } } : {}),
      ...(since ? { ratedAt: { gte: new Date(since) } } : {}),
      ...(mediaType
        ? { mediaItem: { mediaType } }
        : {}),
    },
    orderBy: [{ score: "desc" }, { ratedAt: "desc" }],
    take: limit,
    include: {
      mediaItem: {
        select: {
          tmdbId: true,
          source: true,
          sourceId: true,
          mediaType: true,
          title: true,
        },
      },
    },
  });

  const items = rows.map((r) => {
    const isTmdb = r.mediaItem.source === "tmdb";
    const item: Record<string, unknown> = {
      title: r.mediaItem.title,
      mediaType: r.mediaItem.mediaType,
      source: r.mediaItem.source,
      sourceId: r.mediaItem.sourceId ?? undefined,
      rating: r.score,
      ratedAt: r.ratedAt.toISOString(),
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
  const failed: { tmdbId: number; mediaType: string; error: string }[] = [];
  for (const item of body.items) {
    // Local-first: prefer the cached MediaItem; on miss the dispatcher
    // fetches from TMDB and persists. We log a failure for items the
    // dispatcher can't resolve so callers can retry.
    const { item: media } = await getOrFetchMediaItem(
      "tmdb",
      String(item.tmdbId),
      item.mediaType
    );
    if (!media) {
      failed.push({
        tmdbId: item.tmdbId,
        mediaType: item.mediaType,
        error: "media_not_resolved",
      });
      continue;
    }
    await prisma.rating.upsert({
      where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
      create: { userId: ctx.user.id, mediaItemId: media.id, score: item.rating },
      update: { score: item.rating, ratedAt: new Date() },
    });
    added++;
  }

  return NextResponse.json({ added, failed });
}