import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { upsertMediaItem } from "@/lib/media";
import type { MediaSource } from "@/lib/cache/media-item-cache";

const BodySchema = z.object({
  source: z.enum(["tmdb", "anilist", "openlibrary", "igdb", "manual"]),
  sourceId: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
  score: z.number().int().min(1).max(10),
  // Optional — accepted for forward-compat with callers that want to align
  // the rating's ratedAt with a specific watchedAt (e.g. "just watched it
  // last night"). When omitted, `ratedAt` is set to now.
  watchedAt: z.string().datetime().optional(),
});

/**
 * POST /api/sync/ratings/upsert
 *
 * Body: `{ source, sourceId, mediaType, score, watchedAt? }`.
 *
 * Upserts a rating on (userId, mediaItemId). When the media item isn't
 * cached locally, it's upserted from a placeholder (TMDB-backed items
 * use cacheMediaItem upstream — here we just record the source tuple
 * so the rating is attached to a real MediaItem row).
 *
 * Source → mediaType mapping is enforced: e.g. source=anilist implies
 * mediaType ∈ {anime, manga}, source=openlibrary implies mediaType=book,
 * source=tmdb implies mediaType ∈ {movie, tv}, source=igdb implies
 * mediaType=game. Mismatches return 400.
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

  // Cross-check source vs mediaType so a `tmdb` rating can't sneak onto a
  // book, etc.
  if (!isSourceCompatible(body.source, body.mediaType)) {
    return NextResponse.json(
      {
        error: "source_mediaType_mismatch",
        message: `source=${body.source} is not compatible with mediaType=${body.mediaType}`,
      },
      { status: 400 }
    );
  }

  // Resolve the MediaItem via the local-first dispatcher. Sync callers
  // traditionally expected "lazy upsert" semantics — when the row isn't
  // cached and the upstream can't (or won't) resolve the id, we still
  // persist a placeholder row so callers can attach ratings/watch state
  // for entries the user curates themselves (manual ids, brand-new TMDB
  // ids the upstream hasn't indexed yet, etc.).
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

  const data = {
    score: body.score,
    ratedAt: body.watchedAt ? new Date(body.watchedAt) : new Date(),
  };

  const rating = await prisma.rating.upsert({
    where: {
      userId_mediaItemId: {
        userId: ctx.user.id,
        mediaItemId: media.id,
      },
    },
    create: {
      userId: ctx.user.id,
      mediaItemId: media.id,
      ...data,
    },
    update: data,
  });

  return NextResponse.json({
    ok: true,
    ratingId: rating.id,
    mediaItemId: media.id,
    score: rating.score,
    ratedAt: rating.ratedAt.toISOString(),
  });
}

function isSourceCompatible(source: string, mediaType: string): boolean {
  if (source === "tmdb") return mediaType === "movie" || mediaType === "tv";
  if (source === "anilist") return mediaType === "anime" || mediaType === "manga";
  if (source === "openlibrary") return mediaType === "book";
  if (source === "igdb") return mediaType === "game";
  if (source === "manual") return true;
  return false;
}
