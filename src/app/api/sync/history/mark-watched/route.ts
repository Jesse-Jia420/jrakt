import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import type { MediaSource } from "@/lib/cache/media-item-cache";
import { upsertMediaItem } from "@/lib/media";

const BodySchema = z.object({
  source: z.enum(["tmdb", "anilist", "openlibrary", "igdb", "manual"]),
  sourceId: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
  watchedAt: z.string().datetime().optional(),
});

/**
 * POST /api/sync/history/mark-watched
 *
 * Body: `{ source, sourceId, mediaType, watchedAt? }`.
 *
 * Creates a WatchHistory row (movie/tv) for the authenticated user.
 * If the MediaItem isn't cached locally, a placeholder row is upserted
 * from the (source, sourceId, mediaType) tuple so the watch entry can
 * attach to a real MediaItem. Callers are expected to subsequently open
 * the detail page (which calls cacheMediaItem / upsertMediaItem with full
 * metadata) — until then, the placeholder title is shown.
 *
 * Notes:
 * - This route is intentionally limited to movie/tv. Anime/manga/book/
 *   game progress flows are richer (episode, chapter, currentPage, etc.)
 *   and aren't covered by "mark watched" semantics. We return 400 for
 *   those mediaTypes to nudge callers to the right route (which is a
 *   future extension).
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

  if (body.mediaType !== "movie" && body.mediaType !== "tv") {
    return NextResponse.json(
      {
        error: "unsupported_media_type",
        message: "mark-watched currently only supports movie and tv (anime/manga/book/game have richer progress flows)",
      },
      { status: 400 }
    );
  }
  if (body.source !== "tmdb") {
    return NextResponse.json(
      {
        error: "source_mediaType_mismatch",
        message: `mark-watched for ${body.mediaType} requires source=tmdb`,
      },
      { status: 400 }
    );
  }

  // Resolve the MediaItem via the local-first dispatcher. mark-watched is
  // restricted to source=tmdb + mediaType=movie|tv (validated above). On
  // miss the dispatcher will try to fetch from TMDB; if that fails we
  // fall back to a placeholder row (lazy-upsert) so callers can still
  // record watch state for ids that haven't been indexed upstream yet.
  let media = (
    await getOrFetchMediaItem(
      body.source as MediaSource,
      body.sourceId,
      body.mediaType
    )
  ).item;
  if (!media) {
    media = await upsertMediaItem({
      source: body.source as MediaSource,
      sourceId: body.sourceId,
      mediaType: body.mediaType,
      title: `(${body.source} ${body.sourceId})`,
    });
  }
  if (!media) {
    return NextResponse.json(
      {
        error: "media_not_cached",
        message: `source=${body.source} sourceId=${body.sourceId} could not be resolved.`,
      },
      { status: 404 }
    );
  }

  const watchedAt = body.watchedAt ? new Date(body.watchedAt) : new Date();
  const row = await prisma.watchHistory.create({
    data: {
      userId: ctx.user.id,
      mediaItemId: media.id,
      watchedAt,
      plays: 1,
      status: "completed",
    },
  });

  return NextResponse.json({
    ok: true,
    historyId: row.id,
    mediaItemId: media.id,
    watchedAt: row.watchedAt.toISOString(),
  });
}
