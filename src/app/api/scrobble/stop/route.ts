import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { markScrobbleWatched } from "@/lib/scrobble";

const BodySchema = z.object({
  id: z.string().min(1),
  progress: z.number().int().min(0).max(100),
});

const WATCHED_THRESHOLD = 80;

export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(`scrobble:${ctx.user.id}`, 600, 3_600_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  const existing = await prisma.scrobbleSession.findFirst({
    where: { id: body.id, userId: ctx.user.id, endedAt: null },
  });
  if (!existing) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const now = new Date();
  const shouldMark = body.progress >= WATCHED_THRESHOLD;
  let watchedAt: Date | null = null;

  if (shouldMark) {
    const result = await markScrobbleWatched({
      userId: ctx.user.id,
      tmdbId: existing.tmdbId,
      mediaType: existing.mediaType as "movie" | "tv",
      seasonNumber: existing.seasonNumber,
      episodeNumber: existing.episodeNumber,
      watchedAt: now,
    });
    watchedAt = result.watchedAt;
  }

  const session = await prisma.scrobbleSession.update({
    where: { id: existing.id },
    data: {
      progress: body.progress,
      endedAt: now,
      markedWatched: shouldMark,
    },
  });

  return NextResponse.json({
    id: session.id,
    progress: session.progress,
    markedWatched: session.markedWatched,
    watchedAt: watchedAt?.toISOString() ?? null,
  });
}
