import { prisma } from "@/lib/db";
import type { MediaKind, MediaSource } from "@/lib/media";
import { computeStats, type Stats } from "@/lib/stats";
import { excludeInProgressStatus } from "@/lib/status";
import { tmdb } from "@/lib/tmdb";
import { localMonthKey } from "@/lib/utils";

// Re-export the v2 type aliases so callers can `import { ... } from "@/lib/feed"`.
export type { MediaKind, MediaSource };

/**
 * Unified cross-type feed for V2 Phase E.
 *
 * Aggregates consumption events across all five progress tables plus
 * `Rating`, joins each to its `MediaItem`, sorts by timestamp desc, and
 * returns a flat timeline for the home widget / `/history` page / `/feed`
 * route.
 *
 * Every item carries the source + sourceId so callers can resolve a
 * detail-page URL without re-querying the database.
 */

export type FeedKind =
  | "movie_watched"
  | "tv_episode"
  | "anime_episode"
  | "manga_chapter"
  | "book_progress"
  | "game_progress"
  | "rating";

export interface FeedItem {
  id: string;
  kind: FeedKind;
  at: Date;
  mediaItemId: string;
  source: MediaSource;
  sourceId: string;
  mediaType: MediaKind;
  title: string;
  posterPath: string | null;
  tmdbId?: number;
  // type-specific extras
  episode?: number;          // tv, anime
  season?: number;           // tv
  chapter?: number;          // manga
  currentPage?: number;      // book
  bookStatus?: string;       // book
  hoursPlayed?: number;      // game
  gameStatus?: string;       // game
  rating?: number;           // rating event
  plays?: number;            // re-watches / re-reads
}

export interface FeedOptions {
  since?: Date;
  until?: Date;
  mediaType?: MediaKind | "all";
  /** When set, restrict to these FeedKind values. */
  kinds?: FeedKind[];
  limit?: number;
}

interface DateRange {
  since?: Date;
  until?: Date;
}

function rangeFilter(range: DateRange) {
  if (!range.since && !range.until) return undefined;
  return {
    ...(range.since ? { gte: range.since } : {}),
    ...(range.until ? { lte: range.until } : {}),
  };
}

function safeParseGenres(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function posterForSource(source: MediaSource, path: string | null | undefined): string | null {
  if (!path) return null;
  // TMDB posters come through `tmdbImage(...)` at the call site; AniList /
  // OpenLibrary / IGDB already serve absolute URLs. We hand back whatever
  // is in the column and let the rendering layer decide.
  if (source === "tmdb") return path;
  return path;
}

/**
 * Pull a unified feed for `userId`. Joins across all 5 progress tables and
 * `Rating`, sorts by timestamp desc, applies an optional `limit`.
 *
 * Note: we deliberately do not merge identical rows from `WatchHistory`
 * (movies) with `EpisodeProgress` for tv — the feed exposes them under
 * distinct kinds so the UI can show "Watched Movie X" vs. "Watched S2E5
 * of Y".
 */
export async function getUnifiedFeed(
  userId: string,
  opts: FeedOptions = {}
): Promise<FeedItem[]> {
  const { since, until, mediaType = "all", kinds, limit = 200 } = opts;
  const range: DateRange = { since, until };
  const include = (k: FeedKind) => !kinds || kinds.includes(k);
  const typeAllowed = (t: MediaKind) => mediaType === "all" || mediaType === t;

  const wantMovies = typeAllowed("movie") && include("movie_watched");
  const wantTv = typeAllowed("tv") && include("tv_episode");
  const wantAnime = typeAllowed("anime") && include("anime_episode");
  const wantManga = typeAllowed("manga") && include("manga_chapter");
  const wantBook = typeAllowed("book") && include("book_progress");
  const wantGame = typeAllowed("game") && include("game_progress");
  const wantRating = include("rating");

  const [
    movieRows,
    tvRows,
    animeRows,
    mangaRows,
    bookRows,
    gameRows,
    ratingRows,
  ] = await Promise.all([
    wantMovies
      ? prisma.watchHistory.findMany({
          where: {
            userId,
            status: excludeInProgressStatus(),
            ...(rangeFilter(range) ? { watchedAt: rangeFilter(range) } : {}),
            mediaItem: { mediaType: "movie" },
          },
          orderBy: { watchedAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    wantTv
      ? prisma.episodeProgress.findMany({
          where: {
            userId,
            seasonNumber: { gt: 0 },
            status: excludeInProgressStatus(),
            ...(rangeFilter(range) ? { watchedAt: rangeFilter(range) } : {}),
            mediaItem: { mediaType: "tv" },
          },
          orderBy: { watchedAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    wantAnime
      ? prisma.episodeProgress.findMany({
          where: {
            userId,
            seasonNumber: 0,
            status: excludeInProgressStatus(),
            ...(rangeFilter(range) ? { watchedAt: rangeFilter(range) } : {}),
            mediaItem: { mediaType: "anime" },
          },
          orderBy: { watchedAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    wantManga
      ? prisma.mangaProgress.findMany({
          where: {
            userId,
            ...(rangeFilter(range) ? { readAt: rangeFilter(range) } : {}),
          },
          orderBy: { readAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    wantBook
      ? prisma.bookProgress.findMany({
          where: {
            userId,
            // `wantBook` is only true when typeAllowed("book"); the
            // inner mediaType filter is redundant but defensive.
            mediaItem: { mediaType: "book" },
            ...(range.since || range.until
              ? {
                  OR: [
                    range.since
                      ? {
                          startedAt: {
                            gte: range.since,
                            ...(range.until ? { lte: range.until } : {}),
                          },
                        }
                      : {},
                    range.until
                      ? {
                          finishedAt: {
                            lte: range.until,
                            ...(range.since ? { gte: range.since } : {}),
                          },
                        }
                      : {},
                    range.since ? { createdAt: { gte: range.since } } : {},
                  ],
                }
              : {}),
          },
          orderBy: { updatedAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    wantGame
      ? prisma.gameProgress.findMany({
          where: {
            userId,
            mediaItem: { mediaType: "game" },
            ...(range.since || range.until
              ? {
                  OR: [
                    range.since
                      ? {
                          startedAt: {
                            gte: range.since,
                            ...(range.until ? { lte: range.until } : {}),
                          },
                        }
                      : {},
                    range.until
                      ? {
                          finishedAt: {
                            lte: range.until,
                            ...(range.since ? { gte: range.since } : {}),
                          },
                        }
                      : {},
                    range.since ? { createdAt: { gte: range.since } } : {},
                  ],
                }
              : {}),
          },
          orderBy: { updatedAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    wantRating
      ? prisma.rating.findMany({
          where: {
            userId,
            ...(rangeFilter(range) ? { ratedAt: rangeFilter(range) } : {}),
            ...(mediaType !== "all"
              ? { mediaItem: { mediaType } }
              : {}),
          },
          orderBy: { ratedAt: "desc" },
          take: limit,
          include: {
            mediaItem: {
              select: {
                id: true,
                source: true,
                sourceId: true,
                tmdbId: true,
                mediaType: true,
                title: true,
                posterPath: true,
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  const items: FeedItem[] = [];

  for (const r of movieRows) {
    items.push({
      id: `movie-${r.id}`,
      kind: "movie_watched",
      at: r.watchedAt,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: "movie",
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      plays: r.plays,
    });
  }

  for (const r of tvRows) {
    items.push({
      id: `tv-${r.id}`,
      kind: "tv_episode",
      at: r.watchedAt,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: "tv",
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      season: r.seasonNumber,
      episode: r.episodeNumber,
      plays: r.plays,
    });
  }

  for (const r of animeRows) {
    items.push({
      id: `anime-${r.id}`,
      kind: "anime_episode",
      at: r.watchedAt,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: "anime",
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      episode: r.episodeNumber,
      plays: r.plays,
    });
  }

  for (const r of mangaRows) {
    items.push({
      id: `manga-${r.id}`,
      kind: "manga_chapter",
      at: r.readAt,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: "manga",
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      chapter: r.chapter,
      plays: r.plays,
    });
  }

  for (const r of bookRows) {
    const at = r.finishedAt ?? r.startedAt ?? r.updatedAt;
    items.push({
      id: `book-${r.id}`,
      kind: "book_progress",
      at,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: "book",
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      bookStatus: r.status,
      currentPage: r.currentPage ?? undefined,
      rating: r.rating ?? undefined,
    });
  }

  for (const r of gameRows) {
    const at = r.finishedAt ?? r.startedAt ?? r.updatedAt;
    items.push({
      id: `game-${r.id}`,
      kind: "game_progress",
      at,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: "game",
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      gameStatus: r.status,
      hoursPlayed: r.hoursPlayed ?? undefined,
      rating: r.rating ?? undefined,
    });
  }

  for (const r of ratingRows) {
    items.push({
      id: `rating-${r.id}`,
      kind: "rating",
      at: r.ratedAt,
      mediaItemId: r.mediaItem.id,
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      mediaType: r.mediaItem.mediaType as MediaKind,
      title: r.mediaItem.title,
      posterPath: posterForSource(
        (r.mediaItem.source as MediaSource) ?? "tmdb",
        r.mediaItem.posterPath
      ),
      tmdbId: r.mediaItem.tmdbId,
      rating: r.score,
    });
  }

  items.sort((a, b) => b.at.getTime() - a.at.getTime());
  return items.slice(0, limit);
}

// --- Unified stats ---------------------------------------------------------

export type CrossTypeByTypeMap<T> = Record<MediaKind, T>;
export type CrossTypePeriod = "all" | "last_30_days" | "last_quarter" | "last_year" | "ytd";

const DAY_MS = 24 * 60 * 60 * 1000;

export function resolveFeedPeriod(period: CrossTypePeriod): DateRange {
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

export interface UnifiedStats {
  totalItems: CrossTypeByTypeMap<number>;
  totalMinutes: CrossTypeByTypeMap<number | null>;
  averageRating: { overall: number; byType: CrossTypeByTypeMap<number> };
  byMonth: Array<{
    month: string;
    byType: CrossTypeByTypeMap<number>;
  }>;
  topGenres: Array<{ genre: string; count: number }>;
  topRated: Array<{ title: string; rating: number; mediaType: MediaKind; source?: MediaSource; sourceId?: string; tmdbId?: number }>;
}

function emptyByType<T>(initial: T): CrossTypeByTypeMap<T> {
  return {
    movie: initial,
    tv: initial,
    anime: initial,
    manga: initial,
    book: initial,
    game: initial,
  };
}

function asNumberMap(initial = 0): CrossTypeByTypeMap<number> {
  return emptyByType(initial);
}

/**
 * Aggregate the user's stats across all six media types for the given
 * period. Backward-compatible with the per-type `computeStats` shape for
 * movie/tv (which is still used by the existing /stats page).
 */
export async function getUnifiedStats(
  userId: string,
  period: CrossTypePeriod = "all"
): Promise<UnifiedStats> {
  const range = resolveFeedPeriod(period);
  const monthBuckets = new Map<string, CrossTypeByTypeMap<number>>();
  const totalItems = asNumberMap();
  const totalMinutes = emptyByType<number | null>(null);
  totalMinutes.movie = 0;
  totalMinutes.tv = 0;
  totalMinutes.anime = 0;
  totalMinutes.game = 0;

  const genreCounts = new Map<string, number>();

  const touchMonth = (key: string, type: MediaKind, delta: number) => {
    const existing = monthBuckets.get(key) ?? asNumberMap();
    existing[type] += delta;
    monthBuckets.set(key, existing);
  };

  // movie/tv — skip in-progress (watching/paused) rows; those live under
  // continue watching, not history/stats.
  const movieTvRows = await prisma.watchHistory.findMany({
    where: {
      userId,
      status: excludeInProgressStatus(),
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
    select: {
      watchedAt: true,
      mediaItem: { select: { mediaType: true, runtime: true, genres: true } },
    },
  });
  for (const r of movieTvRows) {
    const t = r.mediaItem.mediaType === "tv" ? "tv" : "movie";
    totalItems[t] += 1;
    const minutes = r.mediaItem.runtime ?? 0;
    totalMinutes[t] = (totalMinutes[t] ?? 0) + minutes;
    const monthKey = r.watchedAt.toISOString().slice(0, 7);
    touchMonth(monthKey, t, 1);
    for (const g of safeParseGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  // anime (EpisodeProgress with seasonNumber=0)
  const animeRows = await prisma.episodeProgress.findMany({
    where: {
      userId,
      seasonNumber: 0,
      status: excludeInProgressStatus(),
      ...(range.since || range.until
        ? {
            watchedAt: {
              ...(range.since ? { gte: range.since } : {}),
              ...(range.until ? { lte: range.until } : {}),
            },
          }
        : {}),
    },
    select: {
      watchedAt: true,
      mediaItem: { select: { runtime: true, genres: true } },
    },
  });
  for (const r of animeRows) {
    totalItems.anime += 1;
    const minutes = r.mediaItem.runtime ?? 0;
    totalMinutes.anime = (totalMinutes.anime ?? 0) + minutes;
    const monthKey = r.watchedAt.toISOString().slice(0, 7);
    touchMonth(monthKey, "anime", 1);
    for (const g of safeParseGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  // manga (MangaProgress) — no minutes, no per-episode genre aggregate.
  const mangaRows = await prisma.mangaProgress.findMany({
    where: {
      userId,
      ...(range.since || range.until
        ? {
            readAt: {
              ...(range.since ? { gte: range.since } : {}),
              ...(range.until ? { lte: range.until } : {}),
            },
          }
        : {}),
    },
    select: {
      readAt: true,
      mediaItem: { select: { genres: true } },
    },
  });
  for (const r of mangaRows) {
    totalItems.manga += 1;
    const monthKey = r.readAt.toISOString().slice(0, 7);
    touchMonth(monthKey, "manga", 1);
    for (const g of safeParseGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  // books — no minutes
  const bookRows = await prisma.bookProgress.findMany({
    where: {
      userId,
      ...(range.since || range.until
        ? {
            OR: [
              range.since
                ? {
                    startedAt: {
                      gte: range.since,
                      ...(range.until ? { lte: range.until } : {}),
                    },
                  }
                : {},
              range.until
                ? {
                    finishedAt: {
                      lte: range.until,
                      ...(range.since ? { gte: range.since } : {}),
                    },
                  }
                : {},
              range.since ? { createdAt: { gte: range.since } } : {},
            ],
          }
        : {}),
    },
    select: {
      startedAt: true,
      updatedAt: true,
      mediaItem: { select: { genres: true } },
    },
  });
  for (const r of bookRows) {
    totalItems.book += 1;
    const at = r.startedAt ?? r.updatedAt;
    if (!at) continue;
    const monthKey = at.toISOString().slice(0, 7);
    touchMonth(monthKey, "book", 1);
    for (const g of safeParseGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  // games — no minutes; aggregate by startedAt/updatedAt.
  const gameRows = await prisma.gameProgress.findMany({
    where: {
      userId,
      ...(range.since || range.until
        ? {
            OR: [
              range.since
                ? {
                    startedAt: {
                      gte: range.since,
                      ...(range.until ? { lte: range.until } : {}),
                    },
                  }
                : {},
              range.until
                ? {
                    finishedAt: {
                      lte: range.until,
                      ...(range.since ? { gte: range.since } : {}),
                    },
                  }
                : {},
              range.since ? { createdAt: { gte: range.since } } : {},
            ],
          }
        : {}),
    },
    select: {
      startedAt: true,
      updatedAt: true,
      mediaItem: { select: { genres: true } },
    },
  });
  for (const r of gameRows) {
    totalItems.game += 1;
    const at = r.startedAt ?? r.updatedAt;
    if (!at) continue;
    const monthKey = at.toISOString().slice(0, 7);
    touchMonth(monthKey, "game", 1);
    for (const g of safeParseGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }

  // Ratings — overall + by type.
  const ratings = await prisma.rating.findMany({
    where: { userId },
    select: {
      score: true,
      ratedAt: true,
      mediaItem: {
        select: {
          mediaType: true,
          title: true,
          source: true,
          sourceId: true,
          tmdbId: true,
        },
      },
    },
    orderBy: { score: "desc" },
  });
  const byTypeRatingSum = asNumberMap();
  const byTypeRatingCount = asNumberMap();
  let overallSum = 0;
  let overallCount = 0;
  for (const r of ratings) {
    if (r.score < 1 || r.score > 10) continue;
    const t = (["movie", "tv", "anime", "manga", "book", "game"] as MediaKind[]).includes(
      r.mediaItem.mediaType as MediaKind
    )
      ? (r.mediaItem.mediaType as MediaKind)
      : "movie";
    byTypeRatingSum[t] += r.score;
    byTypeRatingCount[t] += 1;
    overallSum += r.score;
    overallCount += 1;
  }
  const averageRating = {
    overall: overallCount > 0 ? overallSum / overallCount : 0,
    byType: {
      movie: byTypeRatingCount.movie > 0 ? byTypeRatingSum.movie / byTypeRatingCount.movie : 0,
      tv: byTypeRatingCount.tv > 0 ? byTypeRatingSum.tv / byTypeRatingCount.tv : 0,
      anime: byTypeRatingCount.anime > 0 ? byTypeRatingSum.anime / byTypeRatingCount.anime : 0,
      manga: byTypeRatingCount.manga > 0 ? byTypeRatingSum.manga / byTypeRatingCount.manga : 0,
      book: byTypeRatingCount.book > 0 ? byTypeRatingSum.book / byTypeRatingCount.book : 0,
      game: byTypeRatingCount.game > 0 ? byTypeRatingSum.game / byTypeRatingCount.game : 0,
    },
  };

  const topRated = ratings.slice(0, 10).map((r) => ({
    title: r.mediaItem.title,
    rating: r.score,
    mediaType: (r.mediaItem.mediaType as MediaKind) ?? "movie",
    source: (r.mediaItem.source as MediaSource) ?? "tmdb",
    sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
    tmdbId: r.mediaItem.source === "tmdb" ? r.mediaItem.tmdbId : undefined,
  }));

  const byMonth = Array.from(monthBuckets.entries())
    .map(([month, byType]) => ({ month, byType }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const topGenres = Array.from(genreCounts.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  return {
    totalItems,
    totalMinutes,
    averageRating,
    byMonth,
    topGenres,
    topRated,
  };
}

/**
 * Re-export the per-type `computeStats` so callers that only need
 * movie/tv stats can keep using the existing helper without an extra
 * import.
 */
export type { Stats };
export { computeStats };

// --- Up next across types ---------------------------------------------------

export interface UpNextEntry {
  mediaItemId: string;
  mediaType: MediaKind;
  source: MediaSource;
  sourceId: string;
  tmdbId?: number;
  title: string;
  posterPath: string | null;
  /** Where the user left off, expressed per-type. */
  where: string;
  /** Last activity timestamp (watchedAt / readAt / updatedAt). */
  lastAt: Date;
}

/**
 * Returns a unified "up next" / continue-watching list across types:
 *   - Movies with WatchHistory status watching|paused (Jellyfin mid-watch)
 *   - TV shows that still have a next unwatched episode (or mid-watch ep)
 *   - Anime (EpisodeProgress seasonNumber=0), unless show status is completed
 *   - Books currently `status = "reading"`
 *   - Games currently `status = "playing"`
 */
export async function getUnifiedUpNext(userId: string, limit = 30): Promise<UpNextEntry[]> {
  const [movieRows, tvProgress, animeProgress, bookRows, gameRows] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId, status: { in: ["watching", "paused"] } },
      orderBy: { watchedAt: "desc" },
      include: {
        mediaItem: {
          select: {
            id: true,
            source: true,
            sourceId: true,
            tmdbId: true,
            mediaType: true,
            title: true,
            posterPath: true,
          },
        },
      },
    }),
    prisma.episodeProgress.findMany({
      where: { userId, seasonNumber: { gt: 0 } },
      orderBy: { watchedAt: "desc" },
      include: {
        mediaItem: {
          select: {
            id: true,
            source: true,
            sourceId: true,
            tmdbId: true,
            mediaType: true,
            title: true,
            posterPath: true,
          },
        },
      },
    }),
    prisma.episodeProgress.findMany({
      where: { userId, seasonNumber: 0 },
      orderBy: { watchedAt: "desc" },
      include: {
        mediaItem: {
          select: {
            id: true,
            source: true,
            sourceId: true,
            tmdbId: true,
            mediaType: true,
            title: true,
            posterPath: true,
          },
        },
      },
    }),
    prisma.bookProgress.findMany({
      where: { userId, status: "reading" },
      include: {
        mediaItem: {
          select: {
            id: true,
            source: true,
            sourceId: true,
            tmdbId: true,
            mediaType: true,
            title: true,
            posterPath: true,
          },
        },
      },
    }),
    prisma.gameProgress.findMany({
      where: { userId, status: "playing" },
      include: {
        mediaItem: {
          select: {
            id: true,
            source: true,
            sourceId: true,
            tmdbId: true,
            mediaType: true,
            title: true,
            posterPath: true,
          },
        },
      },
    }),
  ]);

  const entries: UpNextEntry[] = [];

  // Movies mid-watch: one card per mediaItem (latest watching/paused row).
  const seenMovies = new Set<string>();
  for (const r of movieRows) {
    if (r.mediaItem.mediaType !== "movie") continue;
    if (seenMovies.has(r.mediaItemId)) continue;
    seenMovies.add(r.mediaItemId);
    entries.push({
      mediaItemId: r.mediaItem.id,
      mediaType: "movie",
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      tmdbId: r.mediaItem.tmdbId,
      title: r.mediaItem.title,
      posterPath: r.mediaItem.posterPath,
      where: "Continue",
      lastAt: r.watchedAt,
    });
  }

  // Group TV by show. EpisodeProgress rows mean "touched"; Continue should
  // only keep shows that still have a next unwatched episode (or a mid-watch
  // episode). Fully caught-up shows like Pluribus S1 (all 9 completed) drop out.
  const tvByShow = new Map<
    string,
    {
      mediaItem: (typeof tvProgress)[number]["mediaItem"];
      watched: Set<string>;
      inProgress: { seasonNumber: number; episodeNumber: number } | null;
      latest: Date;
    }
  >();
  for (const r of tvProgress) {
    let entry = tvByShow.get(r.mediaItemId);
    if (!entry) {
      entry = {
        mediaItem: r.mediaItem,
        watched: new Set(),
        inProgress: null,
        latest: r.watchedAt,
      };
      tvByShow.set(r.mediaItemId, entry);
    }
    entry.watched.add(`${r.seasonNumber}:${r.episodeNumber}`);
    if (r.status === "watching" || r.status === "paused") {
      entry.inProgress = {
        seasonNumber: r.seasonNumber,
        episodeNumber: r.episodeNumber,
      };
    }
    if (r.watchedAt > entry.latest) entry.latest = r.watchedAt;
  }

  const tvIds = [...tvByShow.keys()];
  const animeIds = [
    ...new Set(animeProgress.map((r) => r.mediaItemId)),
  ];
  const showStatusRows =
    tvIds.length + animeIds.length > 0
      ? await prisma.showStatus.findMany({
          where: {
            userId,
            mediaItemId: { in: [...new Set([...tvIds, ...animeIds])] },
          },
          select: { mediaItemId: true, status: true },
        })
      : [];
  const showStatusById = new Map(
    showStatusRows.map((r) => [r.mediaItemId, r.status])
  );

  type TvSeasonMeta = { season_number: number; episode_count: number };
  const tvMetaByTmdb = new Map<number, TvSeasonMeta[]>();
  const tmdbIdsNeedingMeta = [
    ...new Set(
      [...tvByShow.values()]
        .filter((g) => {
          const st = showStatusById.get(g.mediaItem.id);
          if (st === "completed" || st === "dropped") return false;
          if (g.inProgress) return false;
          return typeof g.mediaItem.tmdbId === "number";
        })
        .map((g) => g.mediaItem.tmdbId as number)
    ),
  ];
  await Promise.all(
    tmdbIdsNeedingMeta.map(async (tmdbId) => {
      try {
        const detail = await tmdb.tvDetail(tmdbId);
        const seasons =
          (
            detail as unknown as {
              seasons?: TvSeasonMeta[];
            }
          ).seasons ?? [];
        tvMetaByTmdb.set(
          tmdbId,
          seasons.filter((s) => s.season_number > 0 && s.episode_count > 0)
        );
      } catch {
        /* upstream miss — leave show out of Continue rather than guess */
      }
    })
  );

  for (const [mediaItemId, group] of tvByShow) {
    const st = showStatusById.get(mediaItemId);
    if (st === "completed" || st === "dropped") continue;

    let next: { seasonNumber: number; episodeNumber: number } | null =
      group.inProgress;

    if (!next) {
      const seasons = group.mediaItem.tmdbId
        ? tvMetaByTmdb.get(group.mediaItem.tmdbId)
        : undefined;
      if (!seasons || seasons.length === 0) continue;
      // Same rule as /shows/[id]: first season with any progress that still
      // has an unwatched episode, else first overall unwatched episode only
      // when the user has already started the show.
      let started = false;
      for (const s of seasons) {
        let seasonWatched = 0;
        let nextEp: number | null = null;
        for (let n = 1; n <= s.episode_count; n++) {
          if (group.watched.has(`${s.season_number}:${n}`)) {
            seasonWatched++;
            started = true;
          } else if (nextEp == null) {
            nextEp = n;
          }
        }
        if (seasonWatched > 0 && nextEp != null) {
          next = { seasonNumber: s.season_number, episodeNumber: nextEp };
          break;
        }
      }
      if (!next || !started) continue;
    }

    entries.push({
      mediaItemId: group.mediaItem.id,
      mediaType: "tv",
      source: (group.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: group.mediaItem.sourceId ?? String(group.mediaItem.tmdbId),
      tmdbId: group.mediaItem.tmdbId,
      title: group.mediaItem.title,
      posterPath: group.mediaItem.posterPath,
      where: `S${next.seasonNumber}E${next.episodeNumber}`,
      lastAt: group.latest,
    });
  }

  // Group anime by show.
  const animeByShow = new Map<
    string,
    {
      mediaItem: (typeof animeProgress)[number]["mediaItem"];
      latest: number;
      lastAt: Date;
      inProgress: boolean;
    }
  >();
  for (const r of animeProgress) {
    let entry = animeByShow.get(r.mediaItemId);
    if (!entry) {
      entry = {
        mediaItem: r.mediaItem,
        latest: r.episodeNumber,
        lastAt: r.watchedAt,
        inProgress: r.status === "watching" || r.status === "paused",
      };
      animeByShow.set(r.mediaItemId, entry);
    }
    if (r.episodeNumber > entry.latest) entry.latest = r.episodeNumber;
    if (r.watchedAt > entry.lastAt) entry.lastAt = r.watchedAt;
    if (r.status === "watching" || r.status === "paused") entry.inProgress = true;
  }
  for (const [mediaItemId, group] of animeByShow) {
    const st = showStatusById.get(mediaItemId);
    if (st === "completed" || st === "dropped") continue;
    entries.push({
      mediaItemId: group.mediaItem.id,
      mediaType: "anime",
      source: (group.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: group.mediaItem.sourceId ?? String(group.mediaItem.tmdbId),
      tmdbId: group.mediaItem.tmdbId,
      title: group.mediaItem.title,
      posterPath: group.mediaItem.posterPath,
      where: `Episode ${group.latest + (group.inProgress ? 0 : 1)}`,
      lastAt: group.lastAt,
    });
  }

  // Books in progress.
  for (const r of bookRows) {
    const page = r.currentPage ?? 0;
    entries.push({
      mediaItemId: r.mediaItem.id,
      mediaType: "book",
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      tmdbId: r.mediaItem.tmdbId,
      title: r.mediaItem.title,
      posterPath: r.mediaItem.posterPath,
      where: page > 0 ? `Page ${page}` : "Reading",
      lastAt: r.startedAt ?? r.updatedAt,
    });
  }

  // Games playing.
  for (const r of gameRows) {
    const hours = r.hoursPlayed ?? 0;
    entries.push({
      mediaItemId: r.mediaItem.id,
      mediaType: "game",
      source: (r.mediaItem.source as MediaSource) ?? "tmdb",
      sourceId: r.mediaItem.sourceId ?? String(r.mediaItem.tmdbId),
      tmdbId: r.mediaItem.tmdbId,
      title: r.mediaItem.title,
      posterPath: r.mediaItem.posterPath,
      where: `${hours}h played`,
      lastAt: r.startedAt ?? r.updatedAt,
    });
  }

  entries.sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
  return entries.slice(0, limit);
}

// --- Unified anticipated / want list --------------------------------------

export interface AnticipatedEntry {
  mediaItemId: string;
  mediaType: MediaKind;
  source: MediaSource;
  sourceId: string;
  tmdbId?: number;
  title: string;
  posterPath: string | null;
  /** When the item was added to the want shelf. */
  addedAt: Date;
  releaseDate: string | null;
  year: number | null;
  /** "movie" / "tv" — populated when this row is from TMDB so we can
   * fetch watchProviders for the availability pills. Empty for
   * manga / book / game / anime-from-anilist. */
  chain: "tmdb" | "other";
  /** Free-form subtitle for the card (e.g. "S2 arrives 2026-08-15",
   * "Released 2024", "TBD"). Useful when releaseDate is sparse. */
  subtitle: string | null;
}

const ANTICIPATED_MEDIA_SELECT = {
  id: true,
  source: true,
  sourceId: true,
  tmdbId: true,
  mediaType: true,
  title: true,
  posterPath: true,
  releaseDate: true,
  year: true,
} as const;

const ANTICIPATED_KINDS = new Set<string>([
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
]);

/**
 * Returns a unified "期待" / anticipated shelf across types:
 *   - Default-list (watchlist) entries for all six media kinds
 *   - BookProgress / GameProgress rows with `status = "want"`
 *
 * Excludes items that have moved on (completed/playing games,
 * finished/reading books, movies already watched or in progress).
 * Sorted by most recently added.
 */
export async function getUnifiedAnticipated(
  userId: string,
  limit = 30
): Promise<AnticipatedEntry[]> {
  const [
    listEntries,
    bookWants,
    gameWants,
    blockedGames,
    blockedBooks,
    engagedMovies,
    inProgressShows,
  ] = await Promise.all([
    prisma.listEntry.findMany({
      where: { customList: { userId, isDefault: true } },
      orderBy: { addedAt: "desc" },
      take: Math.max(limit * 4, 60),
      include: { mediaItem: { select: ANTICIPATED_MEDIA_SELECT } },
    }),
    prisma.bookProgress.findMany({
      where: { userId, status: "want" },
      orderBy: { updatedAt: "desc" },
      include: { mediaItem: { select: ANTICIPATED_MEDIA_SELECT } },
    }),
    prisma.gameProgress.findMany({
      where: { userId, status: "want" },
      orderBy: { updatedAt: "desc" },
      include: { mediaItem: { select: ANTICIPATED_MEDIA_SELECT } },
    }),
    prisma.gameProgress.findMany({
      where: {
        userId,
        status: { in: ["completed", "playing", "dropped"] },
      },
      select: { mediaItemId: true },
    }),
    prisma.bookProgress.findMany({
      where: {
        userId,
        status: { in: ["finished", "reading", "dnf"] },
      },
      select: { mediaItemId: true },
    }),
    prisma.watchHistory.findMany({
      where: {
        userId,
        status: { in: ["completed", "watching", "paused"] },
        mediaItem: { mediaType: "movie" },
      },
      select: { mediaItemId: true },
    }),
    // Shows already in Continue (any watched episode) shouldn't also sit in 期待.
    prisma.episodeProgress.findMany({
      where: { userId },
      distinct: ["mediaItemId"],
      select: { mediaItemId: true },
    }),
  ]);

  const blocked = new Set<string>([
    ...blockedGames.map((r) => r.mediaItemId),
    ...blockedBooks.map((r) => r.mediaItemId),
    ...engagedMovies.map((r) => r.mediaItemId),
    ...inProgressShows.map((r) => r.mediaItemId),
  ]);

  const byId = new Map<string, AnticipatedEntry>();

  const push = (
    media: {
      id: string;
      source: string | null;
      sourceId: string | null;
      tmdbId: number;
      mediaType: string;
      title: string;
      posterPath: string | null;
      releaseDate: string | null;
      year: number | null;
    },
    addedAt: Date
  ) => {
    if (!ANTICIPATED_KINDS.has(media.mediaType)) return;
    if (blocked.has(media.id)) return;
    const existing = byId.get(media.id);
    if (existing && existing.addedAt.getTime() >= addedAt.getTime()) return;
    const chain: "tmdb" | "other" =
      media.source === "tmdb" && (media.mediaType === "movie" || media.mediaType === "tv")
        ? "tmdb"
        : "other";
    const subtitle = subtitleFor(media.releaseDate, media.year, media.mediaType);
    byId.set(media.id, {
      mediaItemId: media.id,
      mediaType: media.mediaType as MediaKind,
      source: (media.source as MediaSource) ?? "tmdb",
      sourceId: media.sourceId ?? String(media.tmdbId),
      tmdbId: media.tmdbId,
      title: media.title,
      posterPath: media.posterPath,
      addedAt,
      releaseDate: media.releaseDate,
      year: media.year,
      chain,
      subtitle,
    });
  };

  for (const r of listEntries) {
    push(r.mediaItem, r.addedAt);
  }
  for (const r of bookWants) {
    push(r.mediaItem, r.updatedAt);
  }
  for (const r of gameWants) {
    push(r.mediaItem, r.updatedAt);
  }

  return Array.from(byId.values())
    .sort((a, b) => b.addedAt.getTime() - a.addedAt.getTime())
    .slice(0, limit);
}

/**
 * Build a one-line subtitle for an anticipated card. The "Anticipated"
 * page surfaces this so the user can scan past release dates without
 * opening the detail page.
 *
 * Heuristic:
 *   - Movie/TV (TMDB): "Released YYYY-MM-DD" if the date is in the
 *     past, "Out YYYY-MM-DD" if in the future, "Out YYYY" if only
 *     year is known, and "TBD" if nothing.
 *   - Game (IGDB): same shape — firstReleaseDate is the canonical
 *     Game releaseDate on MediaItem.
 *   - Book/Manga/Anime: just "YYYY" or "TBD".
 */
function subtitleFor(
  releaseDate: string | null,
  year: number | null,
  mediaType: string
): string | null {
  const past = mediaType === "movie" || mediaType === "tv" || mediaType === "game";
  if (releaseDate && releaseDate.length >= 4) {
    const d = new Date(releaseDate);
    if (!Number.isNaN(d.getTime())) {
      const now = new Date();
      const sameYear = d.getFullYear() === now.getFullYear();
      const prefix = past && d.getTime() < now.getTime() ? "Released" : "Out";
      // Carry the year even when the date is in the past — a "Released"
      // pill tells the user it shipped, a year tells them when.
      if (releaseDate.length >= 7) {
        return `${prefix} ${releaseDate}`;
      }
      return `${prefix} ${year ?? d.getFullYear()}`;
    }
  }
  if (year) {
    const now = new Date();
    return `${year} · ${year > now.getFullYear() ? "upcoming" : "released"}`;
  }
  return null;
}
