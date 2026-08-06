import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { findMediaItem, upsertMediaItem, type MediaSource, type MediaKind } from "@/lib/media";
import { addMediaItemToDefaultList } from "@/lib/default-lists";

const BodySchema = z.object({
  source: z.enum(["tmdb", "anilist", "openlibrary", "igdb", "manual"]),
  sourceId: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
});

/**
 * POST /api/sync/watchlist/add
 *
 * Body: `{ source, sourceId, mediaType }`.
 *
 * Adds the resolved MediaItem to the user's **default list** for
 * `mediaType` (e.g. "Movies: Watchlist" for mediaType=movie). After the
 * watchlist-unification migration, the `WatchlistItem` table no longer
 * exists — the default CustomList (with `isDefault=true`) plays that
 * role and is rendered in the watchlist UI.
 *
 * If the MediaItem isn't cached locally, a placeholder row is upserted
 * from the (source, sourceId, mediaType) tuple so the ListEntry has a
 * valid MediaItem FK.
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

  let media = await findMediaItem(body.source as MediaSource, body.sourceId);
  if (!media) {
    media = await upsertMediaItem({
      source: body.source as MediaSource,
      sourceId: body.sourceId,
      mediaType: body.mediaType as MediaKind,
      title: `(${body.source} ${body.sourceId})`,
    });
  }

  const entry = await addMediaItemToDefaultList({
    userId: ctx.user.id,
    kind: body.mediaType as MediaKind,
    mediaItemId: media.id,
  });

  return NextResponse.json({
    ok: true,
    listEntryId: entry.id,
    mediaItemId: media.id,
  });
}
