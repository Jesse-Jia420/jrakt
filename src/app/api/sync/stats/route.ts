import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

const QuerySchema = z.object({
  period: z.enum(["last_30_days", "last_quarter", "last_year", "ytd", "all"]).default("all"),
  mediaType: z.enum(["movie", "tv"]).optional(),
});

const DAY_MS = 24 * 60 * 60 * 1000;

function resolvePeriod(period: string): { since?: Date; until?: Date } {
  const now = new Date();
  switch (period) {
    case "last_30_days":
      return { since: new Date(now.getTime() - 30 * DAY_MS), until: now };
    case "last_quarter":
      return { since: new Date(now.getTime() - 90 * DAY_MS), until: now };
    case "last_year":
      return { since: new Date(now.getTime() - 365 * DAY_MS), until: now };
    case "ytd": {
      const start = new Date(now.getFullYear(), 0, 1);
      return { since: start, until: now };
    }
    case "all":
    default:
      return {};
  }
}

function safeGenres(genres: string | null | undefined): string[] {
  if (!genres) return [];
  try {
    const parsed = JSON.parse(genres);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/sync/stats
 *
 * Query params:
 *   period      'last_30_days' | 'last_quarter' | 'last_year' | 'ytd' | 'all' (default 'all')
 *   mediaType   'movie' | 'tv' (optional)
 *
 * Aggregates the user's history within the requested window and returns:
 *   totalItems, totalMinutes, averageRating
 *   byMonth[{ month, count, minutes }]
 *   topGenres[{ genre, count }]
 *   topRated[{ title, rating, tmdbId }]
 *
 * Auth: Bearer SyncToken (see src/lib/sync-auth).
 */
export async function GET(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const url = new URL(req.url);
  const parse = QuerySchema.safeParse({
    period: url.searchParams.get("period") ?? "all",
    mediaType: url.searchParams.get("mediaType") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { period, mediaType } = parse.data;
  const range = resolvePeriod(period);

  const history = await prisma.watchHistory.findMany({
    where: {
      userId: ctx.user.id,
      ...(range.since || range.until
        ? {
            watchedAt: {
              ...(range.since ? { gte: range.since } : {}),
              ...(range.until ? { lte: range.until } : {}),
            },
          }
        : {}),
      mediaItem: mediaType ? { mediaType } : undefined,
    },
    orderBy: { watchedAt: "asc" },
    select: {
      watchedAt: true,
      mediaItem: {
        select: {
          tmdbId: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });

  const ratings = await prisma.rating.findMany({
    where: { userId: ctx.user.id },
    orderBy: { ratedAt: "desc" },
    select: {
      score: true,
      mediaItem: {
        select: {
          tmdbId: true,
          title: true,
          mediaType: true,
        },
      },
    },
  });

  // Totals
  let totalMinutes = 0;
  const monthBuckets = new Map<string, { count: number; minutes: number }>();
  const genreCounts = new Map<string, number>();

  for (const h of history) {
    const minutes = h.mediaItem.runtime ?? 0;
    totalMinutes += minutes;
    const monthKey = h.watchedAt.toISOString().slice(0, 7); // YYYY-MM
    const b = monthBuckets.get(monthKey) ?? { count: 0, minutes: 0 };
    b.count += 1;
    b.minutes += minutes;
    monthBuckets.set(monthKey, b);
    for (const g of safeGenres(h.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  // Average rating (across all the user's ratings — not narrowed to the
  // period window because the score is a property of the rating itself,
  // and the report tool asks for "what I rated" rather than "what I rated
  // in the window".)
  let ratingSum = 0;
  let ratingCount = 0;
  const ratedTop: { title: string; rating: number; tmdbId: number }[] = [];
  for (const r of ratings) {
    if (r.score >= 1 && r.score <= 10) {
      ratingSum += r.score;
      ratingCount += 1;
      ratedTop.push({ title: r.mediaItem.title, rating: r.score, tmdbId: r.mediaItem.tmdbId });
    }
  }

  const byMonth = Array.from(monthBuckets.entries())
    .map(([month, v]) => ({ month, count: v.count, minutes: v.minutes }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const topGenres = Array.from(genreCounts.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const topRated = ratedTop.sort((a, b) => b.rating - a.rating).slice(0, 10);

  return NextResponse.json({
    totalItems: history.length,
    totalMinutes,
    averageRating: ratingCount > 0 ? ratingSum / ratingCount : 0,
    byMonth,
    topGenres,
    topRated,
  });
}