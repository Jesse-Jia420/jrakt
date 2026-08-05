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
  rating: z.number().int().min(1).max(10),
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

  let added = 0;
  for (const item of body.items) {
    const detail = item.mediaType === "tv" ? await tmdb.tvDetail(item.tmdbId) : await tmdb.movieDetail(item.tmdbId);
    const media = await cacheMediaItem(detail, item.mediaType);
    await prisma.rating.upsert({
      where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
      create: { userId: ctx.user.id, mediaItemId: media.id, score: item.rating },
      update: { score: item.rating, ratedAt: new Date() },
    });
    added++;
  }

  return NextResponse.json({ added });
}