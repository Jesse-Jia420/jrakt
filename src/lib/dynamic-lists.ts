import { z } from "zod";
import { prisma } from "@/lib/db";

export const DYNAMIC_LIST_LIMIT = 5;

export const DynamicListQuerySchema = z.object({
  mediaType: z.enum(["movie", "tv", "any"]).default("any"),
  includeGenres: z.array(z.string()).max(20).default([]),
  excludeGenres: z.array(z.string()).max(20).default([]),
  yearMin: z.number().int().min(1870).max(2100).optional(),
  yearMax: z.number().int().min(1870).max(2100).optional(),
  runtimeMin: z.number().int().min(0).max(600).optional(),
  runtimeMax: z.number().int().min(0).max(600).optional(),
  minTmdbRating: z.number().min(0).max(10).optional(),
  watched: z.enum(["any", "watched", "unwatched"]).default("any"),
  rated: z.enum(["any", "rated", "unrated"]).default("any"),
  minUserRating: z.number().int().min(1).max(10).optional(),
  inListId: z.string().optional(),
  notInListId: z.string().optional(),
});

export type DynamicListQuery = z.infer<typeof DynamicListQuerySchema>;

function parseGenres(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function serializeQuery(query: DynamicListQuery): string {
  return JSON.stringify(query);
}

export function parseQuery(raw: string): DynamicListQuery {
  return DynamicListQuerySchema.parse(JSON.parse(raw));
}

export interface DynamicListResultItem {
  id: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  year: number | null;
  rating: number | null;
  runtime: number | null;
  genres: string[];
  watched: boolean;
  userScore: number | null;
}

/**
 * Evaluate a saved filter against the local MediaItem cache + the user's
 * history / ratings / custom lists. Caps at 120 matches for UI snappiness.
 */
export async function evaluateDynamicList(
  userId: string,
  queryInput: DynamicListQuery,
  limit = 120
): Promise<DynamicListResultItem[]> {
  const query = DynamicListQuerySchema.parse(queryInput);

  const where: Record<string, unknown> = {};
  if (query.mediaType !== "any") where.mediaType = query.mediaType;
  if (query.yearMin != null || query.yearMax != null) {
    where.year = {
      ...(query.yearMin != null ? { gte: query.yearMin } : {}),
      ...(query.yearMax != null ? { lte: query.yearMax } : {}),
    };
  }
  if (query.runtimeMin != null || query.runtimeMax != null) {
    where.runtime = {
      ...(query.runtimeMin != null ? { gte: query.runtimeMin } : {}),
      ...(query.runtimeMax != null ? { lte: query.runtimeMax } : {}),
    };
  }
  if (query.minTmdbRating != null) {
    where.rating = { gte: query.minTmdbRating };
  }

  const candidates = await prisma.mediaItem.findMany({
    where,
    orderBy: [{ popularity: "desc" }, { rating: "desc" }],
    take: 800,
  });

  const mediaIds = candidates.map((c) => c.id);
  const [history, ratings, inListEntries, notInListEntries] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId, mediaItemId: { in: mediaIds } },
      select: { mediaItemId: true },
      distinct: ["mediaItemId"],
    }),
    prisma.rating.findMany({
      where: { userId, mediaItemId: { in: mediaIds } },
      select: { mediaItemId: true, score: true },
    }),
    query.inListId
      ? prisma.listEntry.findMany({
          where: { customListId: query.inListId, mediaItemId: { in: mediaIds } },
          select: { mediaItemId: true },
        })
      : Promise.resolve([] as { mediaItemId: string }[]),
    query.notInListId
      ? prisma.listEntry.findMany({
          where: { customListId: query.notInListId, mediaItemId: { in: mediaIds } },
          select: { mediaItemId: true },
        })
      : Promise.resolve([] as { mediaItemId: string }[]),
  ]);

  const watchedSet = new Set(history.map((h) => h.mediaItemId));
  const ratingMap = new Map(ratings.map((r) => [r.mediaItemId, r.score]));
  const inListSet = new Set(inListEntries.map((e) => e.mediaItemId));
  const notInListSet = new Set(notInListEntries.map((e) => e.mediaItemId));

  const include = query.includeGenres.map((g) => g.toLowerCase());
  const exclude = query.excludeGenres.map((g) => g.toLowerCase());

  const results: DynamicListResultItem[] = [];
  for (const item of candidates) {
    const genres = parseGenres(item.genres);
    const genresLower = genres.map((g) => g.toLowerCase());

    if (include.length > 0 && !include.some((g) => genresLower.includes(g))) continue;
    if (exclude.length > 0 && exclude.some((g) => genresLower.includes(g))) continue;

    const watched = watchedSet.has(item.id);
    if (query.watched === "watched" && !watched) continue;
    if (query.watched === "unwatched" && watched) continue;

    const userScore = ratingMap.get(item.id) ?? null;
    if (query.rated === "rated" && userScore == null) continue;
    if (query.rated === "unrated" && userScore != null) continue;
    if (query.minUserRating != null && (userScore == null || userScore < query.minUserRating)) {
      continue;
    }

    if (query.inListId && !inListSet.has(item.id)) continue;
    if (query.notInListId && notInListSet.has(item.id)) continue;

    results.push({
      id: item.id,
      tmdbId: item.tmdbId,
      mediaType: item.mediaType as "movie" | "tv",
      title: item.title,
      posterPath: item.posterPath,
      releaseDate: item.releaseDate,
      year: item.year,
      rating: item.rating,
      runtime: item.runtime,
      genres,
      watched,
      userScore,
    });
    if (results.length >= limit) break;
  }

  return results;
}
