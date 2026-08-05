import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem } from "@/lib/media";

const ItemSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
  watchedAt: z.string().datetime().optional(),
});

const BodySchema = z.object({
  items: z.array(ItemSchema).min(1).max(500),
});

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

  const results: { tmdbId: number; mediaType: string; ok: boolean; error?: string }[] = [];

  for (const item of body.items) {
    try {
      const detail = item.mediaType === "tv" ? await tmdb.tvDetail(item.tmdbId) : await tmdb.movieDetail(item.tmdbId);
      const media = await cacheMediaItem(detail, item.mediaType);
      await prisma.watchHistory.create({
        data: {
          userId: ctx.user.id,
          mediaItemId: media.id,
          watchedAt: item.watchedAt ? new Date(item.watchedAt) : new Date(),
        },
      });
      results.push({ tmdbId: item.tmdbId, mediaType: item.mediaType, ok: true });
    } catch (e) {
      results.push({ tmdbId: item.tmdbId, mediaType: item.mediaType, ok: false, error: String(e) });
    }
  }

  return NextResponse.json({
    added: { movies: results.filter((r) => r.ok && r.mediaType === "movie").length, episodes: 0 },
    not_found: results.filter((r) => !r.ok).map((r) => ({ tmdbId: r.tmdbId, mediaType: r.mediaType })),
  });
}