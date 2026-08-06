import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { findMediaItem, type MediaSource, type MediaKind } from "@/lib/media";
import { removeMediaItemFromDefaultList } from "@/lib/default-lists";

const BodySchema = z.object({
  source: z.enum(["tmdb", "anilist", "openlibrary", "igdb", "manual"]),
  sourceId: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
});

/**
 * POST /api/sync/watchlist/remove
 *
 * Body: `{ source, sourceId, mediaType }`.
 *
 * Removes the resolved MediaItem from the user's default list for
 * `mediaType`. The default list is the CustomList with `isDefault=true`
 * that already contains at least one entry of `mediaType`, or whose
 * `name` matches the default watchlist name for that kind.
 *
 * If the MediaItem isn't cached locally we can't resolve the FK — we
 * return 404 in that case so callers know nothing was removed.
 *
 * Auth: Bearer SyncToken.
 */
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

  const media = await findMediaItem(body.source as MediaSource, body.sourceId);
  if (!media) {
    return NextResponse.json({ error: "not_found", removed: 0 }, { status: 404 });
  }

  const result = await removeMediaItemFromDefaultList({
    userId: ctx.user.id,
    kind: body.mediaType as MediaKind,
    mediaItemId: media.id,
  });

  return NextResponse.json({
    ok: true,
    removed: result.count,
    mediaItemId: media.id,
  });
}
