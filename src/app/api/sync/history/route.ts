import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { upsertMediaItem } from "@/lib/media";
import { excludeInProgressStatus } from "@/lib/status";

// v2 media-type enum. `game` is included in the schema for forward
// compatibility, but the REST endpoint currently has no game-history path
// (waiting on the IGDB adapter to land) — passing `game` to GET will
// return an empty list with the same shape.
// TODO(igdb): once `src/lib/sources/igdb.ts` lands, add a game-history
// branch that joins to the appropriate progress table (or the equivalent
// IGDB-backed model).
const MediaTypeEnum = z.enum(["movie", "tv", "anime", "manga", "book", "game"]);

const ItemSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
  watchedAt: z.string().datetime().optional(),
  // NEW: optional episode coordinates. When both present + mediaType="tv",
  // we write to EpisodeProgress instead of WatchHistory.
  seasonNumber: z.number().int().positive().optional(),
  episodeNumber: z.number().int().positive().optional(),
});

const AniListItemSchema = z.object({
  mediaType: z.enum(["anime", "manga"]),
  anilistId: z.number().int().positive(),
  watchedAt: z.string().datetime().optional(),
  // For anime: episode number. For manga: chapter number.
  number: z.number().int().positive().optional(),
});

const BookItemSchema = z.object({
  mediaType: z.literal("book"),
  sourceId: z.string().min(1),
  title: z.string().min(1),
  status: z.enum(["reading", "finished", "dnf", "want"]).default("reading"),
  currentPage: z.number().int().nonnegative().optional(),
  rating: z.number().int().min(1).max(10).optional(),
  // Cover URL (optional) — OpenLibrary cover.
  posterPath: z.string().url().optional(),
  // ISO year string.
  year: z.number().int().optional(),
  authors: z.array(z.string()).optional(),
  pageCount: z.number().int().optional(),
  isbn: z.string().optional(),
  at: z.string().datetime().optional(),
});

const GameItemSchema = z.object({
  mediaType: z.literal("game"),
  mediaItemId: z.string().min(1),
  status: z.enum(["want", "playing", "completed", "backlog", "dropped"]),
  hoursPlayed: z.number().int().nonnegative().optional(),
  rating: z.number().int().min(1).max(10).optional(),
  at: z.string().datetime(),
});

const BodySchema = z.object({
  items: z.array(ItemSchema).min(1).max(500).optional(),
  // v2: anime/manga progress (AniList id based)
  anilist: z.array(AniListItemSchema).min(1).max(500).optional(),
  // v2: book progress (OpenLibrary work key based)
  books: z.array(BookItemSchema).min(1).max(500).optional(),
  games: z.array(GameItemSchema).min(1).max(500).optional(),
}).refine(
  (b) => Boolean(b.items) || Boolean(b.anilist) || Boolean(b.books) || Boolean(b.games),
  { message: "Provide at least one of items, anilist, books, or games" }
);

const GetQuerySchema = z.object({
  since: z.string().datetime().optional(),
  until: z.string().datetime().optional(),
  mediaType: MediaTypeEnum.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

/**
 * GET /api/sync/history
 *
 * Query params:
 *   since       ISO datetime (optional)
 *   until       ISO datetime (optional)
 *   mediaType   'movie' | 'tv' | 'anime' | 'manga' | 'book' | 'game' (optional)
 *   limit       1..1000, default 100
 *
 * Returns the current user's history rows enriched with the cached
 * metadata (title, runtime, genres) and the user's rating for each
 * item. For v2 media types the source table changes:
 *   - 'anime' reads from EpisodeProgress where seasonNumber=0
 *   - 'manga' reads from MangaProgress
 *   - 'book'  reads from BookProgress (currentPage counts as progress)
 *   - 'game'  currently returns an empty list (awaiting IGDB adapter)
 *
 * Output shape:
 *   { title, mediaType, watchedAt, rating?, runtime?, genres?,
 *     tmdbId? } for movie/tv, plus source+sourceId for non-TMDB items.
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
  const parse = GetQuerySchema.safeParse({
    since: url.searchParams.get("since") ?? undefined,
    until: url.searchParams.get("until") ?? undefined,
    mediaType: url.searchParams.get("mediaType") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { since, until, mediaType, limit } = parse.data;

  // v2 media types have distinct source tables — dispatch before querying.
  if (mediaType === "anime") {
    const items = await getAnimeHistory(ctx.user.id, since, until, limit);
    return NextResponse.json({ items, count: items.length });
  }
  if (mediaType === "manga") {
    const items = await getMangaHistory(ctx.user.id, since, until, limit);
    return NextResponse.json({ items, count: items.length });
  }
  if (mediaType === "book") {
    const items = await getBookHistory(ctx.user.id, since, until, limit);
    return NextResponse.json({ items, count: items.length });
  }
  if (mediaType === "game") {
    const items = await getGameHistory(ctx.user.id, since, until, limit);
    return NextResponse.json({ items, count: items.length });
  }

  // movie / tv (or no mediaType) — finished watches only (exclude watching/paused).
  const rows = await prisma.watchHistory.findMany({
    where: {
      userId: ctx.user.id,
      status: excludeInProgressStatus(),
      ...(since || until
        ? {
            watchedAt: {
              ...(since ? { gte: new Date(since) } : {}),
              ...(until ? { lte: new Date(until) } : {}),
            },
          }
        : {}),
      // When mediaType is explicitly set we narrow to movie|tv. When unset
      // we leave the filter open (legacy callers that pass no mediaType
      // should see everything they used to).
      mediaItem: mediaType
        ? { mediaType: { in: ["movie", "tv"] } }
        : { mediaType: { in: ["movie", "tv"] } },
    },
    orderBy: { watchedAt: "desc" },
    take: limit,
    include: {
      mediaItem: {
        select: {
          tmdbId: true,
          mediaType: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });

  const mediaItemIds = Array.from(new Set(rows.map((r) => r.mediaItemId)));
  const ratings = mediaItemIds.length
    ? await prisma.rating.findMany({
        where: { userId: ctx.user.id, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, score: true },
      })
    : [];
  const ratingByMediaItem = new Map(ratings.map((r) => [r.mediaItemId, r.score]));

  const items = rows.map((r) => {
    let genres: string[] | undefined;
    if (r.mediaItem.genres) {
      try {
        const parsed = JSON.parse(r.mediaItem.genres);
        if (Array.isArray(parsed)) genres = parsed.map(String);
      } catch {
        /* ignore */
      }
    }
    return {
      title: r.mediaItem.title,
      mediaType: r.mediaItem.mediaType,
      tmdbId: r.mediaItem.tmdbId,
      watchedAt: r.watchedAt.toISOString(),
      rating: ratingByMediaItem.get(r.mediaItemId) ?? undefined,
      runtime: r.mediaItem.runtime ?? undefined,
      genres,
    };
  });

  return NextResponse.json({ items, count: items.length });
}

// --- v2 history source tables --------------------------------------------
//
// Each returns items in the unified shape:
//   { title, mediaType, source?, sourceId?, tmdbId?, watchedAt,
//     rating?, runtime?, genres? }
//
// `runtime` is null for books (we don't track reading time) and for
// manga (chapter count is not time-like). For anime, runtime is the
// episode duration from the cached MediaItem.

function parseGenres(raw: string | null | undefined): string[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : undefined;
  } catch {
    return undefined;
  }
}

function dateRange(since: string | undefined, until: string | undefined) {
  if (!since && !until) return undefined;
  return {
    ...(since ? { gte: new Date(since) } : {}),
    ...(until ? { lte: new Date(until) } : {}),
  };
}

async function getAnimeHistory(
  userId: string,
  since: string | undefined,
  until: string | undefined,
  limit: number
) {
  const range = dateRange(since, until);
  const rows = await prisma.episodeProgress.findMany({
    where: {
      userId,
      seasonNumber: 0,
      ...(range ? { watchedAt: range } : {}),
    },
    orderBy: { watchedAt: "desc" },
    take: limit,
    include: {
      mediaItem: {
        select: {
          source: true,
          sourceId: true,
          tmdbId: true,
          mediaType: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });
  const mediaItemIds = Array.from(new Set(rows.map((r) => r.mediaItemId)));
  const ratings = mediaItemIds.length
    ? await prisma.rating.findMany({
        where: { userId, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, score: true },
      })
    : [];
  const ratingByMediaItem = new Map(ratings.map((r) => [r.mediaItemId, r.score]));
  return rows.map((r) => {
    const item: Record<string, unknown> = {
      title: r.mediaItem.title,
      mediaType: "anime",
      source: r.mediaItem.source,
      sourceId: r.mediaItem.sourceId ?? undefined,
      watchedAt: r.watchedAt.toISOString(),
      rating: ratingByMediaItem.get(r.mediaItemId) ?? undefined,
      runtime: r.mediaItem.runtime ?? undefined,
      genres: parseGenres(r.mediaItem.genres),
    };
    if (r.mediaItem.source === "tmdb") {
      item.tmdbId = r.mediaItem.tmdbId;
    }
    return item;
  });
}

async function getMangaHistory(
  userId: string,
  since: string | undefined,
  until: string | undefined,
  limit: number
) {
  const range = dateRange(since, until);
  const rows = await prisma.mangaProgress.findMany({
    where: {
      userId,
      ...(range ? { readAt: range } : {}),
    },
    orderBy: { readAt: "desc" },
    take: limit,
    include: {
      mediaItem: {
        select: {
          source: true,
          sourceId: true,
          tmdbId: true,
          mediaType: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });
  const mediaItemIds = Array.from(new Set(rows.map((r) => r.mediaItemId)));
  const ratings = mediaItemIds.length
    ? await prisma.rating.findMany({
        where: { userId, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, score: true },
      })
    : [];
  const ratingByMediaItem = new Map(ratings.map((r) => [r.mediaItemId, r.score]));
  return rows.map((r) => {
    const item: Record<string, unknown> = {
      title: r.mediaItem.title,
      mediaType: "manga",
      source: r.mediaItem.source,
      sourceId: r.mediaItem.sourceId ?? undefined,
      watchedAt: r.readAt.toISOString(),
      rating: ratingByMediaItem.get(r.mediaItemId) ?? undefined,
      // Manga doesn't have a runtime in minutes; chapter count is in
      // MediaItem.runtime via the normalized column? No — runtime is
      // actually the AniList episode duration for anime, so for manga
      // we leave it null and rely on title.chapter in the row.
      runtime: undefined,
      genres: parseGenres(r.mediaItem.genres),
      chapter: r.chapter,
    };
    if (r.mediaItem.source === "tmdb") {
      item.tmdbId = r.mediaItem.tmdbId;
    }
    return item;
  });
}

async function getBookHistory(
  userId: string,
  since: string | undefined,
  until: string | undefined,
  limit: number
) {
  // BookProgress has at most one row per (user, book). We surface any row
  // that was created/updated in the window; for finer history we'd need a
  // separate log table, which we don't have yet — accept that limitation.
  const rangeSince = since ? new Date(since) : undefined;
  const rangeUntil = until ? new Date(until) : undefined;
  const rows = await prisma.bookProgress.findMany({
    where: {
      userId,
      ...(rangeSince || rangeUntil
        ? {
            OR: [
              rangeSince ? { startedAt: { gte: rangeSince, ...(rangeUntil ? { lte: rangeUntil } : {}) } } : {},
              rangeUntil ? { finishedAt: { lte: rangeUntil, ...(rangeSince ? { gte: rangeSince } : {}) } } : {},
              rangeSince ? { createdAt: { gte: rangeSince } } : {},
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
    include: {
      mediaItem: {
        select: {
          source: true,
          sourceId: true,
          tmdbId: true,
          mediaType: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });
  const mediaItemIds = Array.from(new Set(rows.map((r) => r.mediaItemId)));
  const ratings = mediaItemIds.length
    ? await prisma.rating.findMany({
        where: { userId, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, score: true },
      })
    : [];
  const ratingByMediaItem = new Map(ratings.map((r) => [r.mediaItemId, r.score]));
  return rows.map((r) => {
    const at = r.finishedAt ?? r.startedAt ?? r.updatedAt;
    const item: Record<string, unknown> = {
      title: r.mediaItem.title,
      mediaType: "book",
      source: r.mediaItem.source,
      sourceId: r.mediaItem.sourceId ?? undefined,
      watchedAt: at.toISOString(),
      rating: r.rating ?? ratingByMediaItem.get(r.mediaItemId) ?? undefined,
      // Books don't carry a minutes figure — page count lives in
      // MediaItem.runtime for legacy reasons (see schema comments).
      runtime: undefined,
      genres: parseGenres(r.mediaItem.genres),
      bookStatus: r.status,
      currentPage: r.currentPage ?? undefined,
    };
    if (r.mediaItem.source === "tmdb") {
      item.tmdbId = r.mediaItem.tmdbId;
    }
    return item;
  });
}

async function getGameHistory(
  userId: string,
  since: string | undefined,
  until: string | undefined,
  limit: number
) {
  // Mirror of getBookHistory — GameProgress is one row per (user, game);
  // surface any row that was started/finished/updated in the window.
  const rangeSince = since ? new Date(since) : undefined;
  const rangeUntil = until ? new Date(until) : undefined;
  const rows = await prisma.gameProgress.findMany({
    where: {
      userId,
      ...(rangeSince || rangeUntil
        ? {
            OR: [
              rangeSince ? { startedAt: { gte: rangeSince, ...(rangeUntil ? { lte: rangeUntil } : {}) } } : {},
              rangeUntil ? { finishedAt: { lte: rangeUntil, ...(rangeSince ? { gte: rangeSince } : {}) } } : {},
              rangeSince ? { createdAt: { gte: rangeSince } } : {},
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
    include: {
      mediaItem: {
        select: {
          source: true,
          sourceId: true,
          tmdbId: true,
          mediaType: true,
          title: true,
          runtime: true,
          genres: true,
        },
      },
    },
  });
  const mediaItemIds = Array.from(new Set(rows.map((r) => r.mediaItemId)));
  const ratings = mediaItemIds.length
    ? await prisma.rating.findMany({
        where: { userId, mediaItemId: { in: mediaItemIds } },
        select: { mediaItemId: true, score: true },
      })
    : [];
  const ratingByMediaItem = new Map(ratings.map((r) => [r.mediaItemId, r.score]));
  return rows.map((r) => {
    const at = r.finishedAt ?? r.startedAt ?? r.updatedAt;
    const item: Record<string, unknown> = {
      title: r.mediaItem.title,
      mediaType: "game",
      source: r.mediaItem.source,
      sourceId: r.mediaItem.sourceId ?? undefined,
      watchedAt: at.toISOString(),
      rating: r.rating ?? ratingByMediaItem.get(r.mediaItemId) ?? undefined,
      runtime: undefined,
      genres: parseGenres(r.mediaItem.genres),
      gameStatus: r.status,
      hoursPlayed: r.hoursPlayed ?? undefined,
    };
    if (r.mediaItem.source === "tmdb") {
      item.tmdbId = r.mediaItem.tmdbId;
    }
    return item;
  });
}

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
    kind: "movie" | "episode" | "anilist" | "book" | "game";
    ok: boolean;
    error?: string;
  }[] = [];

  for (const item of body.items ?? []) {
    try {
      // Local-first read: prefer the cached MediaItem, hit TMDB on miss.
      const { item: media } = await getOrFetchMediaItem(
        "tmdb",
        String(item.tmdbId),
        item.mediaType
      );
      if (!media) throw new Error(`TMDB ${item.mediaType} ${item.tmdbId} not resolvable`);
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

  // v2: AniList (anime/manga) progress
  for (const item of body.anilist ?? []) {
    try {
      const sourceId = String(item.anilistId);
      // Local-first: prefer cached MediaItem, hit AniList on miss. Falls
      // back to a placeholder row when the upstream is unavailable so the
      // caller can still record progress (a future visit refreshes metadata).
      let media = (await getOrFetchMediaItem("anilist", sourceId, item.mediaType)).item;
      if (!media) {
        media = await upsertMediaItem({
          source: "anilist",
          sourceId,
          mediaType: item.mediaType,
          title: `(AniList ${item.anilistId})`,
        });
      }
      const watchedAt = item.watchedAt ? new Date(item.watchedAt) : new Date();

      if (item.mediaType === "anime") {
        const ep = item.number ?? 1;
        await prisma.episodeProgress.upsert({
          where: {
            userId_mediaItemId_seasonNumber_episodeNumber: {
              userId: ctx.user.id,
              mediaItemId: media.id,
              seasonNumber: 0,
              episodeNumber: ep,
            },
          },
          create: {
            userId: ctx.user.id,
            mediaItemId: media.id,
            seasonNumber: 0,
            episodeNumber: ep,
            watchedAt,
            plays: 1,
          },
          update: { watchedAt, plays: { increment: 1 } },
        });
        try {
          await prisma.watchHistory.create({
            data: { userId: ctx.user.id, mediaItemId: media.id, watchedAt },
          });
        } catch {
          /* ok */
        }
      } else {
        // manga
        await prisma.mangaProgress.create({
          data: {
            userId: ctx.user.id,
            mediaItemId: media.id,
            chapter: item.number ?? 1,
            readAt: watchedAt,
          },
        });
      }
      results.push({
        tmdbId: 0,
        mediaType: item.mediaType,
        kind: "anilist",
        ok: true,
      });
    } catch (e) {
      results.push({
        tmdbId: 0,
        mediaType: item.mediaType,
        kind: "anilist",
        ok: false,
        error: String(e),
      });
    }
  }

  // v2: OpenLibrary (books) progress
  for (const item of body.books ?? []) {
    try {
      const media = await upsertMediaItem({
        source: "openlibrary",
        sourceId: item.sourceId,
        mediaType: "book",
        title: item.title,
        posterPath: item.posterPath ?? null,
        year: item.year ?? null,
        runtime: item.pageCount ?? null,
        metadata: {
          authors: item.authors ?? [],
          isbn: item.isbn ?? null,
          pageCount: item.pageCount ?? null,
        },
      });
      const at = item.at ? new Date(item.at) : new Date();
      const existing = await prisma.bookProgress.findUnique({
        where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
      });
      const data = {
        status: item.status,
        currentPage: item.currentPage ?? existing?.currentPage ?? null,
        rating: item.rating ?? existing?.rating ?? null,
        startedAt:
          item.status === "reading" && !existing?.startedAt
            ? at
            : existing?.startedAt ?? null,
        finishedAt: item.status === "finished" ? at : existing?.finishedAt ?? null,
      };
      await prisma.bookProgress.upsert({
        where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
        create: { userId: ctx.user.id, mediaItemId: media.id, ...data },
        update: data,
      });
      results.push({
        tmdbId: 0,
        mediaType: "book",
        kind: "book",
        ok: true,
      });
    } catch (e) {
      results.push({
        tmdbId: 0,
        mediaType: "book",
        kind: "book",
        ok: false,
        error: String(e),
      });
    }
  }

  // v2: IGDB game progress. mediaItemId is the IGDB source id.
  for (const item of body.games ?? []) {
    try {
      // Local-first: prefer cached MediaItem; on miss fetch from IGDB.
      const { item: media } = await getOrFetchMediaItem("igdb", item.mediaItemId, "game");
      if (!media || media.mediaType !== "game")
        throw new Error(`IGDB game ${item.mediaItemId} is not cached`);
      const at = new Date(item.at);
      const existing = await prisma.gameProgress.findUnique({
        where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
      });
      const data = {
        status: item.status,
        hoursPlayed: item.hoursPlayed ?? existing?.hoursPlayed ?? null,
        rating: item.rating ?? existing?.rating ?? null,
        startedAt: item.status === "playing" && !existing?.startedAt ? at : existing?.startedAt ?? null,
        finishedAt: item.status === "completed" ? at : existing?.finishedAt ?? null,
      };
      await prisma.gameProgress.upsert({
        where: { userId_mediaItemId: { userId: ctx.user.id, mediaItemId: media.id } },
        create: { userId: ctx.user.id, mediaItemId: media.id, ...data },
        update: data,
      });
      results.push({ tmdbId: 0, mediaType: "game", kind: "game", ok: true });
    } catch (e) {
      results.push({ tmdbId: 0, mediaType: "game", kind: "game", ok: false, error: String(e) });
    }
  }

  return NextResponse.json({
    added: {
      movies: results.filter((r) => r.ok && r.kind === "movie").length,
      episodes: results.filter((r) => r.ok && r.kind === "episode").length,
      anilist: results.filter((r) => r.ok && r.kind === "anilist").length,
      books: results.filter((r) => r.ok && r.kind === "book").length,
      games: results.filter((r) => r.ok && r.kind === "game").length,
    },
    not_found: results.filter((r) => !r.ok).map((r) => ({ tmdbId: r.tmdbId, mediaType: r.mediaType })),
  });
}
