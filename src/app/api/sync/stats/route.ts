import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getUnifiedStats } from "@/lib/feed";
import { localMonthKey } from "@/lib/utils";

// v2 media-type enum. `game` is included in the schema; the handler
// aggregates GameProgress for `game`.
const QuerySchema = z.object({
  period: z.enum(["last_30_days", "last_quarter", "last_year", "ytd", "all"]).default("all"),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]).optional(),
  // v2: when `true`, force the legacy per-type movie/tv shape even if
  // mediaType is omitted. Default is false → cross-type aggregation.
  legacy: z.enum(["true", "false"]).optional(),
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
 *   mediaType   'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game' (optional)
 *   legacy      'true' (optional) — return the pre-Phase-E shape
 *               (per-type flat fields) instead of the cross-type shape.
 *
 * Behavior:
 *   - mediaType=… returns the per-type aggregate as before (movie/tv →
 *     WatchHistory, anime → EpisodeProgress (seasonNumber=0), manga →
 *     MangaProgress, book → BookProgress; game → GameProgress).
 *   - mediaType omitted (and legacy != "true") returns a cross-type
 *     aggregate: { totalItems, totalMinutes, averageRating, byMonth,
 *     topGenres, topRated } keyed by mediaType.
 *
 * totalMinutes is null for book (we don't track reading time).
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
    legacy: url.searchParams.get("legacy") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { period, mediaType, legacy } = parse.data;
  const range = resolvePeriod(period);

  // v2 dispatch — anime/manga/book each read from a different source table.
  if (mediaType === "anime") {
    return NextResponse.json(await getAnimeStats(ctx.user.id, range));
  }
  if (mediaType === "manga") {
    return NextResponse.json(await getMangaStats(ctx.user.id, range));
  }
  if (mediaType === "book") {
    return NextResponse.json(await getBookStats(ctx.user.id, range));
  }
  if (mediaType === "game") {
    return NextResponse.json(await getGameStats(ctx.user.id, range));
  }

  // Cross-type aggregation when mediaType is omitted and legacy isn't
  // explicitly requested. This is the new default.
  if (!mediaType && legacy !== "true") {
    const unified = await getUnifiedStats(ctx.user.id, period);
    return NextResponse.json(unified);
  }

  // Legacy path: mediaType explicitly set to movie|tv (or legacy=true)
  // returns the original WatchHistory-only shape for backward compatibility.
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
      mediaItem: { mediaType: { in: ["movie", "tv"] } },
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

// --- v2 stat helpers ----------------------------------------------------
//
// Each returns the unified shape:
//   { totalItems, totalMinutes|null, averageRating, byMonth, topGenres, topRated }

function emptyStats() {
  return {
    totalItems: 0,
    totalMinutes: 0,
    averageRating: 0,
    byMonth: [] as Array<{ month: string; count: number; minutes: number }>,
    topGenres: [] as Array<{ genre: string; count: number }>,
    topRated: [] as Array<{ title: string; rating: number; tmdbId: number }>,
  };
}

async function getAnimeStats(
  userId: string,
  range: { since?: Date; until?: Date }
) {
  const dateFilter =
    range.since || range.until
      ? {
          watchedAt: {
            ...(range.since ? { gte: range.since } : {}),
            ...(range.until ? { lte: range.until } : {}),
          },
        }
      : {};
  const rows = await prisma.episodeProgress.findMany({
    where: { userId, seasonNumber: 0, ...dateFilter },
    select: {
      watchedAt: true,
      mediaItem: {
        select: { title: true, runtime: true, genres: true },
      },
    },
  });
  return aggregateV2Stats(rows, (r) => r.watchedAt);
}

async function getMangaStats(
  userId: string,
  range: { since?: Date; until?: Date }
) {
  const dateFilter =
    range.since || range.until
      ? {
          readAt: {
            ...(range.since ? { gte: range.since } : {}),
            ...(range.until ? { lte: range.until } : {}),
          },
        }
      : {};
  const rows = await prisma.mangaProgress.findMany({
    where: { userId, ...dateFilter },
    select: {
      readAt: true,
      mediaItem: {
        select: { title: true, runtime: true, genres: true },
      },
    },
  });
  return aggregateV2Stats(rows, (r) => r.readAt);
}

async function getBookStats(
  userId: string,
  range: { since?: Date; until?: Date }
) {
  const where: Record<string, unknown> = { userId };
  if (range.since || range.until) {
    where.startedAt = {
      ...(range.since ? { gte: range.since } : {}),
      ...(range.until ? { lte: range.until } : {}),
    };
  }
  const rows = await prisma.bookProgress.findMany({
    where,
    select: {
      startedAt: true,
      updatedAt: true,
      mediaItem: {
        select: { title: true, genres: true },
      },
    },
  });
  // Reshape into the `V2RowLike` shape expected by `aggregateV2Stats`.
  const v2Rows: V2BookRow[] = [];
  for (const r of rows) {
    const when = r.startedAt ?? r.updatedAt;
    if (!when) continue;
    v2Rows.push({
      when,
      mediaItem: { title: r.mediaItem.title, genres: r.mediaItem.genres },
    });
  }
  if (v2Rows.length === 0) return { ...emptyStats(), totalMinutes: null };
  const stats = aggregateV2Stats(v2Rows, (r) => r.when);
  // Books don't track minutes — surface null so the MCP client can render
  // the difference.
  return { ...stats, totalMinutes: null };
}

async function getGameStats(
  userId: string,
  range: { since?: Date; until?: Date }
) {
  // Same shape as getBookStats — GameProgress is one row per (user, game),
  // and we don't track sessions, so totalMinutes is null. Aggregate
  // over the startedAt window (fall back to updatedAt if absent).
  const where: Record<string, unknown> = { userId };
  if (range.since || range.until) {
    where.startedAt = {
      ...(range.since ? { gte: range.since } : {}),
      ...(range.until ? { lte: range.until } : {}),
    };
  }
  const rows = await prisma.gameProgress.findMany({
    where,
    select: {
      startedAt: true,
      updatedAt: true,
      mediaItem: {
        select: { title: true, genres: true },
      },
    },
  });
  const v2Rows: V2BookRow[] = [];
  for (const r of rows) {
    const when = r.startedAt ?? r.updatedAt;
    if (!when) continue;
    v2Rows.push({
      when,
      mediaItem: { title: r.mediaItem.title, genres: r.mediaItem.genres },
    });
  }
  if (v2Rows.length === 0) return { ...emptyStats(), totalMinutes: null };
  const stats = aggregateV2Stats(v2Rows, (r) => r.when);
  return { ...stats, totalMinutes: null };
}

interface V2BookRow {
  when: Date;
  mediaItem: { title: string; genres?: string | null };
}

type V2RowLike = { mediaItem: { title: string; runtime?: number | null; genres?: string | null } };

function aggregateV2Stats<T extends V2RowLike>(
  rows: T[],
  whenOf: (r: T) => Date
) {
  let totalItems = 0;
  let totalMinutes = 0;
  const monthBuckets = new Map<string, { count: number; minutes: number }>();
  const genreCounts = new Map<string, number>();

  for (const r of rows) {
    const minutes = r.mediaItem.runtime ?? 0;
    totalItems += 1;
    totalMinutes += minutes;
    const monthKey = whenOf(r).toISOString().slice(0, 7);
    const b = monthBuckets.get(monthKey) ?? { count: 0, minutes: 0 };
    b.count += 1;
    b.minutes += minutes;
    monthBuckets.set(monthKey, b);
    for (const g of safeGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  const byMonth = Array.from(monthBuckets.entries())
    .map(([month, v]) => ({ month, count: v.count, minutes: v.minutes }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const topGenres = Array.from(genreCounts.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    totalItems,
    totalMinutes,
    averageRating: 0,
    byMonth,
    topGenres,
    topRated: [] as Array<{ title: string; rating: number; tmdbId: number }>,
  };
}