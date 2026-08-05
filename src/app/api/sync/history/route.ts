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
  // NEW: optional episode coordinates. When both present + mediaType="tv",
  // we write to EpisodeProgress instead of WatchHistory.
  seasonNumber: z.number().int().positive().optional(),
  episodeNumber: z.number().int().positive().optional(),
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

  const results: {
    tmdbId: number;
    mediaType: string;
    kind: "movie" | "episode";
    ok: boolean;
    error?: string;
  }[] = [];

  for (const item of body.items) {
    try {
      const detail = item.mediaType === "tv" ? await tmdb.tvDetail(item.tmdbId) : await tmdb.movieDetail(item.tmdbId);
      const media = await cacheMediaItem(detail, item.mediaType);
      const watchedAt = item.watchedAt ? new Date(item.watchedAt) : new Date();

      const isEpisode =
        item.mediaType === "tv" &&
        item.seasonNumber != null &&
        item.episodeNumber != null;

      if (isEpisode) {
        // Upsert episode progress (increment plays on re-watch).
        await prisma.episodeProgress.upsert({
          where: {
            userId_mediaItemId_seasonNumber_episodeNumber: {
              userId: ctx.user.id,
              mediaItemId: media.id,
              seasonNumber: item.seasonNumber!,
              episodeNumber: item.episodeNumber!,
            },
          },
          create: {
            userId: ctx.user.id,
            mediaItemId: media.id,
            seasonNumber: item.seasonNumber!,
            episodeNumber: item.episodeNumber!,
            watchedAt,
            plays: 1,
          },
          update: {
            watchedAt,
            plays: { increment: 1 },
          },
        });
        // Also ensure parent show appears in WatchHistory (best-effort).
        try {
          await prisma.watchHistory.create({
            data: {
              userId: ctx.user.id,
              mediaItemId: media.id,
              watchedAt,
            },
          });
        } catch {
          /* no unique constraint */
        }
        results.push({ tmdbId: item.tmdbId, mediaType: item.mediaType, kind: "episode", ok: true });
      } else {
        await prisma.watchHistory.create({
          data: {
            userId: ctx.user.id,
            mediaItemId: media.id,
            watchedAt,
          },
        });
        results.push({ tmdbId: item.tmdbId, mediaType: item.mediaType, kind: "movie", ok: true });
      }
    } catch (e) {
      results.push({
        tmdbId: item.tmdbId,
        mediaType: item.mediaType,
        kind: item.mediaType === "tv" ? "episode" : "movie",
        ok: false,
        error: String(e),
      });
    }
  }

  return NextResponse.json({
    added: {
      movies: results.filter((r) => r.ok && r.kind === "movie").length,
      episodes: results.filter((r) => r.ok && r.kind === "episode").length,
    },
    not_found: results.filter((r) => !r.ok).map((r) => ({ tmdbId: r.tmdbId, mediaType: r.mediaType })),
  });
}
