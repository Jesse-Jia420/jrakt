/**
 * Trakt periodic sync adapter.
 *
 * Fetches deltas from the user's Trakt account since lastSyncedAt and writes
 * to jrakt's existing WatchHistory / EpisodeProgress / ListEntry (default
 * CustomList) / Rating tables. Idempotent: rows are upserted on (userId,
 * mediaItemId[, …]).
 *
 * Rate limit: Trakt allows ~1 req/sec sustained. We use the global
 * rate limiter in src/lib/sync.ts (60 req / 60s).
 *
 * Endpoints used (see https://trakt.docs.apiary.io/):
 *   GET /sync/watchlist/movies  → array of { movie: { ids: { tmdb } }, listed_at }
 *   GET /sync/watchlist/shows   → same for shows
 *   GET /sync/history/movies?start_at=<iso>  → { id, watched_at, movie: { ids: { tmdb } } }
 *   GET /sync/history/shows?start_at=<iso>
 *   GET /sync/history/episodes?start_at=<iso>
 *   GET /sync/ratings/movies?start_at=<iso>
 *   GET /sync/ratings/shows?start_at=<iso>
 */

import { prisma } from "@/lib/db";
import { tmdb, type TmdbMovieDetail } from "@/lib/tmdb";
import { cacheMediaItem, findMediaItemByTmdb } from "@/lib/media";
import { ensureDefaultList } from "@/lib/default-lists";
import { rateLimit } from "@/lib/sync";

const BASE = "https://api.trakt.tv";

interface TraktIds {
  tmdb?: number;
  trakt?: number;
  imdb?: string;
  slug?: string;
}

interface TraktMovie {
  title: string;
  year: number;
  ids: TraktIds;
}
interface TraktShow {
  title: string;
  year: number;
  ids: TraktIds;
}
interface TraktEpisode {
  title: string;
  number: number;
  season: number;
  ids: TraktIds;
}
interface TraktHistoryItem {
  id: number;
  watched_at: string;
  action: string;
  type: "movie" | "episode";
  movie?: TraktMovie;
  show?: TraktShow;
  episode?: TraktEpisode;
}
interface TraktWatchlistItem {
  rank: number;
  id: number;
  listed_at: string;
  notes: string | null;
  type: "movie" | "show";
  movie?: TraktMovie;
  show?: TraktShow;
}
interface TraktRatingItem {
  rated_at: string;
  rating: number;
  type: "movie" | "show";
  movie?: TraktMovie;
  show?: TraktShow;
}

async function traktFetch<T>(token: string, path: string): Promise<T> {
  // Rate-limit: bucket per user — but traktFetch is called inside a per-user
  // loop, so we use a fixed bucket "trakt-sync" to keep the global cap.
  if (!rateLimit("trakt-sync", 60, 60_000)) {
    throw new Error("Rate limited");
  }
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "trakt-api-version": "2",
      "trakt-api-key": process.env.TRAKT_CLIENT_ID ?? "",
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`Trakt ${path} → ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export interface PeriodicSyncResult {
  source: "trakt";
  added: number;
  skipped: number;
  errors: string[];
}

export async function syncTraktForUser(
  userId: string,
  accessToken: string,
  since: Date | null
): Promise<PeriodicSyncResult> {
  const errors: string[] = [];
  let added = 0;
  let skipped = 0;

  const sinceParam = since ? `?start_at=${since.toISOString()}` : "";

  // --- Ensure MediaItem cache for everything we'll touch -------------------
  async function ensureMedia(
    tmdbId: number | undefined,
    mediaType: "movie" | "tv",
    fallbackTitle: string
  ): Promise<string | null> {
    if (!tmdbId) return null;
    const existing = await findMediaItemByTmdb(tmdbId, mediaType);
    if (existing) return existing.id;
    try {
      const detail: TmdbMovieDetail =
        mediaType === "movie"
          ? await tmdb.movieDetail(tmdbId)
          : await tmdb.tvDetail(tmdbId);
      const cached = await cacheMediaItem(detail, mediaType);
      return cached.id;
    } catch (err) {
      errors.push(
        `tmdb lookup failed for ${mediaType}:${tmdbId} (${fallbackTitle}): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      return null;
    }
  }

  // --- Ratings --------------------------------------------------------------
  try {
    const ratings = await traktFetch<TraktRatingItem[]>(accessToken, `/sync/ratings/movies${sinceParam}`);
    for (const r of ratings) {
      const tmdbId = r.movie?.ids?.tmdb;
      const mediaItemId = await ensureMedia(tmdbId, "movie", r.movie?.title ?? "?");
      if (!mediaItemId) {
        skipped++;
        continue;
      }
      await prisma.rating.upsert({
        where: { userId_mediaItemId: { userId, mediaItemId } },
        create: { userId, mediaItemId, score: r.rating, liked: r.rating >= 8, ratedAt: new Date(r.rated_at) },
        update: { score: r.rating, liked: r.rating >= 8, ratedAt: new Date(r.rated_at) },
      });
      added++;
    }
  } catch (err) {
    errors.push(`ratings/movies: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const ratings = await traktFetch<TraktRatingItem[]>(accessToken, `/sync/ratings/shows${sinceParam}`);
    for (const r of ratings) {
      const tmdbId = r.show?.ids?.tmdb;
      const mediaItemId = await ensureMedia(tmdbId, "tv", r.show?.title ?? "?");
      if (!mediaItemId) {
        skipped++;
        continue;
      }
      await prisma.rating.upsert({
        where: { userId_mediaItemId: { userId, mediaItemId } },
        create: { userId, mediaItemId, score: r.rating, liked: r.rating >= 8, ratedAt: new Date(r.rated_at) },
        update: { score: r.rating, liked: r.rating >= 8, ratedAt: new Date(r.rated_at) },
      });
      added++;
    }
  } catch (err) {
    errors.push(`ratings/shows: ${err instanceof Error ? err.message : String(err)}`);
  }

  // --- Watchlist ------------------------------------------------------------
  // v2: write Trakt's watchlist rows into the user's per-kind default
  // CustomList (ListEntry), not the legacy WatchlistItem table.
  try {
    const movies = await traktFetch<TraktWatchlistItem[]>(accessToken, `/sync/watchlist/movies`);
    const list = await ensureDefaultList(userId, "movie");
    let nextPos = ((await prisma.listEntry.aggregate({
      where: { customListId: list.id },
      _max: { position: true },
    }))._max.position ?? -1) + 1;
    for (const w of movies) {
      const tmdbId = w.movie?.ids?.tmdb;
      const mediaItemId = await ensureMedia(tmdbId, "movie", w.movie?.title ?? "?");
      if (!mediaItemId) {
        skipped++;
        continue;
      }
      await prisma.listEntry.upsert({
        where: {
          customListId_mediaItemId: {
            customListId: list.id,
            mediaItemId,
          },
        },
        create: {
          customListId: list.id,
          mediaItemId,
          note: w.notes ?? null,
          addedAt: new Date(w.listed_at),
          position: nextPos++,
        },
        update: { note: w.notes ?? null },
      });
      added++;
    }
  } catch (err) {
    errors.push(`watchlist/movies: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    const shows = await traktFetch<TraktWatchlistItem[]>(accessToken, `/sync/watchlist/shows`);
    const list = await ensureDefaultList(userId, "tv");
    let nextPos = ((await prisma.listEntry.aggregate({
      where: { customListId: list.id },
      _max: { position: true },
    }))._max.position ?? -1) + 1;
    for (const w of shows) {
      const tmdbId = w.show?.ids?.tmdb;
      const mediaItemId = await ensureMedia(tmdbId, "tv", w.show?.title ?? "?");
      if (!mediaItemId) {
        skipped++;
        continue;
      }
      await prisma.listEntry.upsert({
        where: {
          customListId_mediaItemId: {
            customListId: list.id,
            mediaItemId,
          },
        },
        create: {
          customListId: list.id,
          mediaItemId,
          note: w.notes ?? null,
          addedAt: new Date(w.listed_at),
          position: nextPos++,
        },
        update: { note: w.notes ?? null },
      });
      added++;
    }
  } catch (err) {
    errors.push(`watchlist/shows: ${err instanceof Error ? err.message : String(err)}`);
  }

  // --- Watch history (movies) ----------------------------------------------
  try {
    const items = await traktFetch<TraktHistoryItem[]>(accessToken, `/sync/history/movies${sinceParam}`);
    for (const h of items) {
      const tmdbId = h.movie?.ids?.tmdb;
      const mediaItemId = await ensureMedia(tmdbId, "movie", h.movie?.title ?? "?");
      if (!mediaItemId) {
        skipped++;
        continue;
      }
      await prisma.watchHistory.create({
        data: { userId, mediaItemId, watchedAt: new Date(h.watched_at), plays: 1 },
      });
      added++;
    }
  } catch (err) {
    errors.push(`history/movies: ${err instanceof Error ? err.message : String(err)}`);
  }

  // --- Watch history (episodes) --------------------------------------------
  try {
    const items = await traktFetch<TraktHistoryItem[]>(accessToken, `/sync/history/episodes${sinceParam}`);
    for (const h of items) {
      const tmdbId = h.show?.ids?.tmdb;
      const seasonNumber = h.episode?.season;
      const episodeNumber = h.episode?.number;
      const mediaItemId = await ensureMedia(tmdbId, "tv", h.show?.title ?? "?");
      if (!mediaItemId || seasonNumber == null || episodeNumber == null) {
        skipped++;
        continue;
      }
      await prisma.episodeProgress.upsert({
        where: {
          userId_mediaItemId_seasonNumber_episodeNumber: {
            userId,
            mediaItemId,
            seasonNumber,
            episodeNumber,
          },
        },
        create: {
          userId,
          mediaItemId,
          seasonNumber,
          episodeNumber,
          watchedAt: new Date(h.watched_at),
          plays: 1,
        },
        update: { watchedAt: new Date(h.watched_at), plays: { increment: 1 } },
      });
      added++;
    }
  } catch (err) {
    errors.push(`history/episodes: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { source: "trakt", added, skipped, errors };
}