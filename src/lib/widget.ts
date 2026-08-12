import { prisma } from "@/lib/db";
import type { MediaKind, MediaSource } from "@/lib/media";
import { tmdbImage } from "@/lib/utils";
import { excludeInProgressStatus } from "@/lib/status";

/**
 * Widget helpers — back the iOS Scriptable widget that surfaces the user's
 * single most-recently-touched title across all 6 media types.
 *
 * The Scriptable widget is read-only: it calls `GET /api/widget/latest`,
 * parses the JSON, and renders a small poster + title card. Tapping the
 * widget deep-links into jrakt at the matching detail page.
 */

export interface WidgetLatest {
  title: string | null;
  kind: MediaKind | null;
  year: number | null;
  posterUrl: string | null;
  watchedAt: string | null;
  score: number | null;
  mediaItemId: string | null;
  link: string | null;
}

export const EMPTY_WIDGET: WidgetLatest = {
  title: null,
  kind: null,
  year: null,
  posterUrl: null,
  watchedAt: null,
  score: null,
  mediaItemId: null,
  link: null,
};

interface CandidateRow {
  at: Date;
  mediaItemId: string;
  mediaType: MediaKind;
  source: MediaSource;
  sourceId: string | null;
  tmdbId: number;
  title: string;
  posterPath: string | null;
  year: number | null;
  score: number | null;
}

/**
 * Pick the most recent user activity across movie/tv/anime/manga/book/game
 * progress tables. We deliberately issue seven small `findFirst` queries
 * (one per table) rather than UNIONing at the DB level — the per-table
 * indexes on `(userId, watchedAt|readAt|updatedAt)` are already optimal,
 * and `findFirst` is cheap. This keeps the call independent of `getUnifiedFeed`
 * (which doesn't expose a single-row shortcut).
 */
async function pickLatest(userId: string): Promise<CandidateRow | null> {
  // Movie watch history — sorted by watchedAt desc.
  const m = await prisma.watchHistory.findFirst({
    where: {
      userId,
      status: excludeInProgressStatus(),
      mediaItem: { mediaType: "movie" },
    },
    orderBy: { watchedAt: "desc" },
    select: {
      watchedAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          mediaType: true,
          source: true,
          sourceId: true,
          tmdbId: true,
          title: true,
          posterPath: true,
          year: true,
        },
      },
    },
  });
  // TV episode progress.
  const t = await prisma.episodeProgress.findFirst({
    where: {
      userId,
      status: excludeInProgressStatus(),
      mediaItem: { mediaType: "tv" },
      seasonNumber: { gt: 0 },
    },
    orderBy: { watchedAt: "desc" },
    select: {
      watchedAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          mediaType: true,
          source: true,
          sourceId: true,
          tmdbId: true,
          title: true,
          posterPath: true,
          year: true,
        },
      },
    },
  });
  // Anime episode progress.
  const a = await prisma.episodeProgress.findFirst({
    where: {
      userId,
      status: excludeInProgressStatus(),
      mediaItem: { mediaType: "anime" },
      seasonNumber: 0,
    },
    orderBy: { watchedAt: "desc" },
    select: {
      watchedAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          mediaType: true,
          source: true,
          sourceId: true,
          tmdbId: true,
          title: true,
          posterPath: true,
          year: true,
        },
      },
    },
  });
  // Manga.
  const mg = await prisma.mangaProgress.findFirst({
    where: { userId },
    orderBy: { readAt: "desc" },
    select: {
      readAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          mediaType: true,
          source: true,
          sourceId: true,
          tmdbId: true,
          title: true,
          posterPath: true,
          year: true,
        },
      },
    },
  });
  // Books — pick the row with the latest finishedAt (or startedAt, or updatedAt).
  const b = await prisma.bookProgress.findFirst({
    where: { userId },
    orderBy: [
      { finishedAt: "desc" },
      { startedAt: "desc" },
      { updatedAt: "desc" },
    ],
    select: {
      rating: true,
      startedAt: true,
      finishedAt: true,
      updatedAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          mediaType: true,
          source: true,
          sourceId: true,
          tmdbId: true,
          title: true,
          posterPath: true,
          year: true,
        },
      },
    },
  });
  // Games — same ordering rule.
  const g = await prisma.gameProgress.findFirst({
    where: { userId },
    orderBy: [
      { finishedAt: "desc" },
      { startedAt: "desc" },
      { updatedAt: "desc" },
    ],
    select: {
      rating: true,
      startedAt: true,
      finishedAt: true,
      updatedAt: true,
      mediaItemId: true,
      mediaItem: {
        select: {
          mediaType: true,
          source: true,
          sourceId: true,
          tmdbId: true,
          title: true,
          posterPath: true,
          year: true,
        },
      },
    },
  });

  // Normalize the six candidates into CandidateRow shape.
  const candidates: (CandidateRow | null)[] = [
    m
      ? {
          at: m.watchedAt,
          mediaItemId: m.mediaItemId,
          mediaType: "movie",
          source: (m.mediaItem.source as MediaSource) ?? "tmdb",
          sourceId: m.mediaItem.sourceId,
          tmdbId: m.mediaItem.tmdbId,
          title: m.mediaItem.title,
          posterPath: m.mediaItem.posterPath,
          year: m.mediaItem.year ?? null,
          score: null,
        }
      : null,
    t
      ? {
          at: t.watchedAt,
          mediaItemId: t.mediaItemId,
          mediaType: "tv",
          source: (t.mediaItem.source as MediaSource) ?? "tmdb",
          sourceId: t.mediaItem.sourceId,
          tmdbId: t.mediaItem.tmdbId,
          title: t.mediaItem.title,
          posterPath: t.mediaItem.posterPath,
          year: t.mediaItem.year ?? null,
          score: null,
        }
      : null,
    a
      ? {
          at: a.watchedAt,
          mediaItemId: a.mediaItemId,
          mediaType: "anime",
          source: (a.mediaItem.source as MediaSource) ?? "tmdb",
          sourceId: a.mediaItem.sourceId,
          tmdbId: a.mediaItem.tmdbId,
          title: a.mediaItem.title,
          posterPath: a.mediaItem.posterPath,
          year: a.mediaItem.year ?? null,
          score: null,
        }
      : null,
    mg
      ? {
          at: mg.readAt,
          mediaItemId: mg.mediaItemId,
          mediaType: "manga",
          source: (mg.mediaItem.source as MediaSource) ?? "tmdb",
          sourceId: mg.mediaItem.sourceId,
          tmdbId: mg.mediaItem.tmdbId,
          title: mg.mediaItem.title,
          posterPath: mg.mediaItem.posterPath,
          year: mg.mediaItem.year ?? null,
          score: null,
        }
      : null,
    b
      ? {
          at: b.finishedAt ?? b.startedAt ?? b.updatedAt,
          mediaItemId: b.mediaItemId,
          mediaType: "book",
          source: (b.mediaItem.source as MediaSource) ?? "tmdb",
          sourceId: b.mediaItem.sourceId,
          tmdbId: b.mediaItem.tmdbId,
          title: b.mediaItem.title,
          posterPath: b.mediaItem.posterPath,
          year: b.mediaItem.year ?? null,
          score: b.rating ?? null,
        }
      : null,
    g
      ? {
          at: g.finishedAt ?? g.startedAt ?? g.updatedAt,
          mediaItemId: g.mediaItemId,
          mediaType: "game",
          source: (g.mediaItem.source as MediaSource) ?? "tmdb",
          sourceId: g.mediaItem.sourceId,
          tmdbId: g.mediaItem.tmdbId,
          title: g.mediaItem.title,
          posterPath: g.mediaItem.posterPath,
          year: g.mediaItem.year ?? null,
          score: g.rating ?? null,
        }
      : null,
  ].filter((c): c is CandidateRow => c !== null);

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const aTime = a?.at?.getTime?.() ?? 0;
    const bTime = b?.at?.getTime?.() ?? 0;
    return bTime - aTime;
  });
  return candidates[0] ?? null;
}

function detailLink(row: CandidateRow): string {
  const idForKind = (fallback: string | number) => {
    if (row.sourceId) return row.sourceId;
    if (row.tmdbId) return String(row.tmdbId);
    return String(fallback);
  };
  switch (row.mediaType) {
    case "movie":
      return `/movies/${row.tmdbId}`;
    case "tv":
      return `/shows/${row.tmdbId}`;
    case "anime":
      return `/anime/${idForKind(row.mediaItemId)}`;
    case "manga":
      return `/manga/${idForKind(row.mediaItemId)}`;
    case "book":
      return `/books/${encodeURIComponent(idForKind(row.mediaItemId))}`;
    case "game":
      return `/games/${idForKind(row.mediaItemId)}`;
  }
}

function absolutePosterUrl(row: CandidateRow): string | null {
  // TMDB stores relative paths ("/abc.jpg"); everything else (AniList,
  // OpenLibrary, IGDB) stores an absolute URL already.
  if (!row.posterPath) return null;
  if (row.source === "tmdb") {
    return tmdbImage(row.posterPath, "w185") ?? null;
  }
  return row.posterPath;
}

/**
 * Resolve the user's single most-recent activity into the widget payload.
 * Returns `EMPTY_WIDGET` when no history exists.
 */
export async function getWidgetLatest(userId: string): Promise<WidgetLatest> {
  const row = await pickLatest(userId);
  if (!row) return EMPTY_WIDGET;

  return {
    title: row.title,
    kind: row.mediaType,
    year: row.year ?? null,
    posterUrl: absolutePosterUrl(row),
    watchedAt: row.at.toISOString(),
    score: row.score ?? null,
    mediaItemId: row.mediaItemId,
    link: detailLink(row),
  };
}
