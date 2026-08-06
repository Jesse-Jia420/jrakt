import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { findMediaItem, type MediaSource } from "@/lib/media";

const BodySchema = z.object({
  source: z.enum(["tmdb", "anilist", "openlibrary", "igdb", "manual"]),
  sourceId: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
});

/**
 * POST /api/sync/lists/{listId}/remove
 *
 * Body: `{ source, sourceId, mediaType }`.
 *
 * Removes the resolved MediaItem from the given custom list. Verifies
 * the list belongs to the authenticated user. If the MediaItem isn't
 * cached locally, returns 404.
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

  const media = await findMediaItem(body.source as MediaSource, body.sourceId);
  if (!media) {
    return NextResponse.json({ error: "not_found", removed: 0 }, { status: 404 });
  }

  const result = await prisma.listEntry.deleteMany({
    where: { customListId: list.id, mediaItemId: media.id },
  });

  return NextResponse.json({
    ok: true,
    listId: list.id,
    removed: result.count,
    mediaItemId: media.id,
  });
}
