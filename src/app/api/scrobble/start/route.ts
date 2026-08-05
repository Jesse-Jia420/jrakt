import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

const BodySchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
  seasonNumber: z.number().int().positive().optional(),
  episodeNumber: z.number().int().positive().optional(),
  progress: z.number().int().min(0).max(100).default(0),
});

export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // High-frequency by design — 600 req/hour per user.
  if (!rateLimit(`scrobble:${ctx.user.id}`, 600, 3_600_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  if (
    body.mediaType === "tv" &&
    ((body.seasonNumber == null) !== (body.episodeNumber == null))
  ) {
    return NextResponse.json(
      { error: "invalid_body", details: "seasonNumber and episodeNumber must both be set for TV episodes" },
      { status: 400 }
    );
  }

  const session = await prisma.scrobbleSession.create({
    data: {
      userId: ctx.user.id,
      tmdbId: body.tmdbId,
      mediaType: body.mediaType,
      seasonNumber: body.seasonNumber ?? null,
      episodeNumber: body.episodeNumber ?? null,
      progress: body.progress,
    },
  });

  return NextResponse.json(
    {
      id: session.id,
      tmdbId: session.tmdbId,
      mediaType: session.mediaType,
      seasonNumber: session.seasonNumber,
      episodeNumber: session.episodeNumber,
      progress: session.progress,
      startedAt: session.startedAt.toISOString(),
    },
    { status: 201 }
  );
}
