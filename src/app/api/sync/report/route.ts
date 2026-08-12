import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { localMonthKey } from "@/lib/utils";

const DAY_MS = 24 * 60 * 60 * 1000;

const QuerySchema = z.object({
  // 'YYYY' (e.g. '2026'), 'YYYY-MM' (e.g. '2026-08'), or a coarse period.
  period: z
    .enum(["last_30_days", "last_year", "all"])
    .or(z.string().regex(/^\d{4}$/))
    .or(z.string().regex(/^\d{4}-\d{2}$/))
    .default("all"),
  mediaType: z.enum(["movie", "tv"]).optional(),
  format: z.enum(["summary", "detailed", "narrative"]).default("summary"),
});

function resolvePeriod(period: string): { start: Date; end: Date; startIso: string; endIso: string } {
  const now = new Date();
  if (period === "last_30_days") {
    const start = new Date(now.getTime() - 30 * DAY_MS);
    return { start, end: now, startIso: start.toISOString(), endIso: now.toISOString() };
  }
  if (period === "last_year") {
    const start = new Date(now.getTime() - 365 * DAY_MS);
    return { start, end: now, startIso: start.toISOString(), endIso: now.toISOString() };
  }
  if (/^\d{4}-\d{2}$/.test(period)) {
    const [yStr, mStr] = period.split("-");
    const y = Number(yStr);
    const m = Number(mStr); // 1-12
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 1); // exclusive
    return { start, end, startIso: start.toISOString(), endIso: end.toISOString() };
  }
  if (/^\d{4}$/.test(period)) {
    const y = Number(period);
    const start = new Date(y, 0, 1);
    const end = new Date(y + 1, 0, 1);
    return { start, end, startIso: start.toISOString(), endIso: end.toISOString() };
  }
  // 'all' — fall back to the earliest history row or 1970, whichever is later
  return { start: new Date(0), end: now, startIso: new Date(0).toISOString(), endIso: now.toISOString() };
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
 * GET /api/sync/report?period=...&mediaType=...&format=...
 *
 * Generates a structured report for the requested period. The MCP client
 * (Claude/etc.) converts the structured output into prose; this endpoint
 * does no LLM work itself.
 *
 * Period accepts:
 *   'YYYY'         calendar year
 *   'YYYY-MM'      calendar month
 *   'last_30_days' trailing 30 days
 *   'last_year'    trailing 365 days
 *   'all'          entire history
 *
 * format is accepted for forward compatibility; all formats currently
 * return the same shape.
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
    format: url.searchParams.get("format") ?? "summary",
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { period, mediaType } = parse.data;
  const range = resolvePeriod(period);
  const spanMs = range.end.getTime() - range.start.getTime();

  const history = await prisma.watchHistory.findMany({
    where: {
      userId: ctx.user.id,
      watchedAt: { gte: range.start, lt: range.end },
      mediaItem: mediaType ? { mediaType } : undefined,
    },
    orderBy: { watchedAt: "asc" },
    select: {
      watchedAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          id: true,
          tmdbId: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });

  const mediaItemIds = Array.from(new Set(history.map((h) => h.mediaItemId)));
  const ratings = mediaItemIds.length
    ? await prisma.rating.findMany({
        where: { userId: ctx.user.id, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, score: true },
      })
    : [];
  const ratingByMediaItem = new Map(ratings.map((r) => [r.mediaItemId, r.score]));

  // Totals + byMonth + topGenres + unrated
  let totalMinutes = 0;
  const monthBuckets = new Map<string, { count: number; minutes: number }>();
  const genreCounts = new Map<string, number>();
  let unrated = 0;
  let ratingSum = 0;
  let ratingCount = 0;
  // Aggregate plays per title (some users rewatch).
  const titlePlays = new Map<string, { count: number; sumScore: number; ratedCount: number; tmdbId: number; title: string }>();
  const allItemIds = new Set(history.map((h) => h.mediaItemId));

  for (const h of history) {
    const minutes = h.mediaItem.runtime ?? 0;
    totalMinutes += minutes;
    const monthKey = h.watchedAt.toISOString().slice(0, 7);
    const b = monthBuckets.get(monthKey) ?? { count: 0, minutes: 0 };
    b.count += 1;
    b.minutes += minutes;
    monthBuckets.set(monthKey, b);
    for (const g of safeGenres(h.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
    const score = ratingByMediaItem.get(h.mediaItemId);
    if (score == null) {
      unrated += 1;
    } else {
      ratingSum += score;
      ratingCount += 1;
    }
    const key = h.mediaItem.id;
    const t = titlePlays.get(key) ?? {
      count: 0,
      sumScore: 0,
      ratedCount: 0,
      tmdbId: h.mediaItem.tmdbId,
      title: h.mediaItem.title,
    };
    t.count += 1;
    if (score != null) {
      t.sumScore += score;
      t.ratedCount += 1;
    }
    titlePlays.set(key, t);
  }

  // Prior period for comparison — same length, immediately before.
  let comparison: { vsPriorPeriod: { countDelta: number; minutesDelta: number } } | undefined;
  if (period !== "all") {
    const priorEnd = range.start;
    const priorStart = new Date(priorEnd.getTime() - spanMs);
    const priorHistory = await prisma.watchHistory.findMany({
      where: {
        userId: ctx.user.id,
        watchedAt: { gte: priorStart, lt: priorEnd },
        mediaItem: mediaType ? { mediaType } : undefined,
      },
      select: {
        mediaItem: { select: { runtime: true } },
      },
    });
    let priorMinutes = 0;
    for (const h of priorHistory) priorMinutes += h.mediaItem.runtime ?? 0;
    comparison = {
      vsPriorPeriod: {
        countDelta: history.length - priorHistory.length,
        minutesDelta: totalMinutes - priorMinutes,
      },
    };
  }

  const byMonth = Array.from(monthBuckets.entries())
    .map(([month, v]) => ({ month, count: v.count, minutes: v.minutes }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const topItems = Array.from(titlePlays.values())
    .map((t) => ({
      title: t.title,
      rating: t.ratedCount > 0 ? t.sumScore / t.ratedCount : 0,
      count: t.count,
      tmdbId: t.tmdbId,
    }))
    .sort((a, b) => b.count - a.count || b.rating - a.rating)
    .slice(0, 10);

  const topGenres = Array.from(genreCounts.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const highlights: string[] = [];
  if (history.length === 0) {
    highlights.push("Nothing logged in this period.");
  } else {
    if (topItems[0]) {
      highlights.push(`Top rewatch: ${topItems[0].title} (${topItems[0].count} plays)`);
    }
    if (topGenres[0]) {
      highlights.push(`Most-watched genre: ${topGenres[0].genre} (${topGenres[0].count} titles)`);
    }
    if (byMonth.length > 0) {
      const busiest = byMonth.reduce((a, b) => (b.count > a.count ? b : a));
      highlights.push(`Busiest month: ${busiest.month} (${busiest.count} watches)`);
    }
    if (ratingCount > 0) {
      highlights.push(`Average rating across rated items: ${(ratingSum / ratingCount).toFixed(2)}/10`);
    }
  }

  // Avoid an unused-variable warning when there are no items (allItemIds is
  // only used for the future 'allItems' expansion; keep it for clarity).
  void allItemIds;

  return NextResponse.json({
    period: { start: range.startIso, end: range.endIso },
    totals: {
      count: history.length,
      totalMinutes,
      averageRating: ratingCount > 0 ? ratingSum / ratingCount : 0,
    },
    highlights,
    byMonth,
    topItems,
    topGenres,
    unrated,
    comparison,
  });
}