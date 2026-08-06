import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { findMediaItem, upsertMediaItem, type MediaSource, type MediaKind } from "@/lib/media";

const BodySchema = z.object({
  source: z.enum(["tmdb", "anilist", "openlibrary", "igdb", "manual"]),
  sourceId: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
});

/**
 * POST /api/sync/lists/{listId}/add
 *
 * Body: `{ source, sourceId, mediaType }`.
 *
 * Adds the resolved MediaItem to the given custom list. Verifies the
 * list belongs to the authenticated user. If the MediaItem isn't cached
 * locally, a placeholder row is upserted from the source tuple.
 *
 * Auth: Bearer SyncToken.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const resolved = await Promise.resolve(params);
  const listId = resolved.id;

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  const list = await prisma.customList.findUnique({
    where: { id: listId },
    select: { id: true, userId: true },
  });
  if (!list || list.userId !== ctx.user.id) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  let media = await findMediaItem(body.source as MediaSource, body.sourceId);
  if (!media) {
    media = await upsertMediaItem({
      source: body.source as MediaSource,
      sourceId: body.sourceId,
      mediaType: body.mediaType as MediaKind,
      title: `(${body.source} ${body.sourceId})`,
    });
  }

  const agg = await prisma.listEntry.aggregate({
    where: { customListId: list.id },
    _max: { position: true },
  });
  const position = (agg._max.position ?? -1) + 1;

  const entry = await prisma.listEntry.upsert({
    where: {
      customListId_mediaItemId: {
        customListId: list.id,
        mediaItemId: media.id,
      },
    },
    create: {
      customListId: list.id,
      mediaItemId: media.id,
      position,
    },
    update: {},
  });

  return NextResponse.json({
    ok: true,
    listId: list.id,
    listEntryId: entry.id,
    mediaItemId: media.id,
  });
}
