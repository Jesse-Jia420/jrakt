import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { findDefaultList, defaultListName } from "@/lib/default-lists";
import type { MediaKind, MediaSource } from "@/lib/cache/media-item-cache";

const ItemSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
});

const BodySchema = z.object({
  items: z.array(ItemSchema).min(1).max(500),
});

// v2 media-type enum. Anime/manga/books/games all use the same route; the
// underlying store is a per-kind CustomList (one default list per user per
// kind). Source-specific ids (anilistId, openLibrary work key, igdb id) can
// be passed via `sourceId` on POST/DELETE for non-tmdb items.
const GetQuerySchema = z.object({
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

const MutableItemSchema = z.object({
  tmdbId: z.number().int().positive().optional(),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
  sourceId: z.string().min(1).optional(),
});

const MutableBodySchema = z.object({
  items: z.array(MutableItemSchema).min(1).max(500),
});

/**
 * GET /api/sync/watchlist
 *
 * Returns the current user's watchlist — items in their per-kind default
 * CustomList. Response shape mirrors the v1 contract so MCP clients keep
 * working:
 *   - For tmdb-backed kinds (movie/tv): includes `tmdbId`
 *   - For v2 kinds (anime/manga/book/game): includes `source` + `sourceId`
 *   - Always includes `mediaType`, `addedAt`, and `title`
 *   - `status` falls back to the user's `ShowStatus` when present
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

  // Find the default list(s) for this user. If mediaType is provided we
  // scope to a single list; otherwise we union across all six.
  let listIds: string[] = [];
  if (mediaType) {
    const list = await findDefaultList(ctx.user.id, mediaType as MediaKind);
    if (list) listIds = [list.id];
  } else {
    const lists = await prisma.customList.findMany({
      where: { userId: ctx.user.id, isDefault: true },
      select: { id: true },
    });
    listIds = lists.map((l) => l.id);
  }
  if (listIds.length === 0) {
    return NextResponse.json({ items: [], count: 0 });
  }

  const rows = await prisma.listEntry.findMany({
    where: {
      customListId: { in: listIds },
      ...(mediaType ? { mediaItem: { mediaType } } : {}),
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

async function resolveMediaItem(input: {
  tmdbId?: number;
  mediaType: MediaKind;
  sourceId?: string;
}) {
  // Route (source, sourceId, kind) into the local-first dispatcher.
  // For TMDB-backed kinds we always have a tmdbId. For AniList / OpenLibrary
  // / IGDB the dispatcher expects a sourceId; when the caller doesn't
  // supply one (and we have no tmdbId to fall back to) we can't resolve.
  let source: MediaSource;
  switch (input.mediaType) {
    case "movie":
    case "tv":
      if (!input.tmdbId) return null;
      source = "tmdb";
      break;
    case "anime":
    case "manga":
      source = "anilist";
      break;
    case "book":
      source = "openlibrary";
      break;
    case "game":
      source = "igdb";
      break;
    default:
      return null;
  }
  const sourceId =
    input.sourceId ?? (input.tmdbId != null ? String(input.tmdbId) : null);
  if (!sourceId) return null;
  const { item } = await getOrFetchMediaItem(source, sourceId, input.mediaType);
  return item;
}

export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = MutableBodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  let added = 0;
  // Group by mediaKind so we resolve the default-list lookup once per kind.
  const byKind = new Map<MediaKind, typeof body.items>();
  for (const item of body.items) {
    let arr = byKind.get(item.mediaType);
    if (!arr) {
      arr = [];
      byKind.set(item.mediaType, arr);
    }
    arr.push(item);
  }

  for (const [kind, items] of byKind) {
    const list = await findDefaultList(ctx.user.id, kind);
    if (!list) {
      // No default list yet — create one on the fly. (Migration creates the
      // system default for every existing user; this branch is only hit on
      // new accounts / races.)
      await prisma.customList.create({
        data: {
          userId: ctx.user.id,
          name: defaultListName(kind),
          isDefault: true,
          isPublic: false,
        },
      });
    }
    const finalList = await findDefaultList(ctx.user.id, kind);
    if (!finalList) continue;

    // Compute starting position = max(current) + 1 to avoid clobbering order.
    const agg = await prisma.listEntry.aggregate({
      where: { customListId: finalList.id },
      _max: { position: true },
    });
    let nextPos = (agg._max.position ?? -1) + 1;

    for (const item of items) {
      try {
        const media = await resolveMediaItem(item);
        if (!media) continue;
        await prisma.listEntry.upsert({
          where: {
            customListId_mediaItemId: {
              customListId: finalList.id,
              mediaItemId: media.id,
            },
          },
          create: {
            customListId: finalList.id,
            mediaItemId: media.id,
            position: nextPos++,
          },
          update: {},
        });
        added++;
      } catch {
        /* skip this item */
      }
    }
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
    body = MutableBodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  let removed = 0;
  for (const item of body.items) {
    const media = await resolveMediaItem(item);
    if (!media) continue;
    const list = await findDefaultList(ctx.user.id, item.mediaType);
    if (!list) continue;
    const r = await prisma.listEntry.deleteMany({
      where: { customListId: list.id, mediaItemId: media.id },
    });
    removed += r.count;
  }
  return NextResponse.json({ removed });
}