import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem, findMediaItem, findMediaItemByTmdb, upsertMediaItem } from "@/lib/media";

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

const BodySchema = z.object({
  items: z.array(ItemSchema).min(1).max(500).optional(),
  // v2: anime/manga progress (AniList id based)
  anilist: z.array(AniListItemSchema).min(1).max(500).optional(),
  // v2: book progress (OpenLibrary work key based)
  books: z.array(BookItemSchema).min(1).max(500).optional(),
}).refine(
  (b) => Boolean(b.items) || Boolean(b.anilist) || Boolean(b.books),
  { message: "Provide at least one of items, anilist, or books" }
);

const GetQuerySchema = z.object({
  since: z.string().datetime().optional(),
  until: z.string().datetime().optional(),
  mediaType: z.enum(["movie", "tv"]).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

/**
 * GET /api/sync/history
 *
 * Query params:
 *   since       ISO datetime (optional)
 *   until       ISO datetime (optional)
 *   mediaType   'movie' | 'tv' (optional)
 *   limit       1..1000, default 100
 *
 * Returns the current user's watch history rows enriched with the cached
 * TMDB metadata (title, runtime, genres) and the user's rating for each
 * item. Designed for MCP clients that need to answer natural-language
 * questions like "what did I watch last month?" in one round-trip.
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

  const rows = await prisma.watchHistory.findMany({
    where: {
      userId: ctx.user.id,
      ...(since || until
        ? {
            watchedAt: {
              ...(since ? { gte: new Date(since) } : {}),
              ...(until ? { lte: new Date(until) } : {}),
            },
          }
        : {}),
      mediaItem: mediaType ? { mediaType } : undefined,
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
    kind: "movie" | "episode" | "anilist" | "book";
    ok: boolean;
    error?: string;
  }[] = [];

  for (const item of body.items ?? []) {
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

  // v2: AniList (anime/manga) progress
  for (const item of body.anilist ?? []) {
    try {
      const sourceId = String(item.anilistId);
      const media = await upsertMediaItem({
        source: "anilist",
        sourceId,
        mediaType: item.mediaType,
        title: `(AniList ${item.anilistId})`,
      });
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

  return NextResponse.json({
    added: {
      movies: results.filter((r) => r.ok && r.kind === "movie").length,
      episodes: results.filter((r) => r.ok && r.kind === "episode").length,
      anilist: results.filter((r) => r.ok && r.kind === "anilist").length,
      books: results.filter((r) => r.ok && r.kind === "book").length,
    },
    not_found: results.filter((r) => !r.ok).map((r) => ({ tmdbId: r.tmdbId, mediaType: r.mediaType })),
  });
}
