import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem, type MediaSource, type MediaKind } from "@/lib/media";
import { cacheAniListItem } from "@/app/(app)/anime/actions";
import { cacheMangaItem } from "@/app/(app)/manga/actions";
import { cacheBookItem } from "@/app/(app)/books/actions";
import { cacheGame } from "@/app/(app)/games/actions";
import { detail as anilistDetail } from "@/lib/sources/anilist";
import { search as olSearch, work as olWork } from "@/lib/sources/openlibrary";
import { detail as igdbDetail } from "@/lib/sources/igdb";
import { isFresh } from "@/lib/cache/freshness";
import { scheduleEnsureImdbIdFromItem } from "@/lib/imdb-metadata";
import type { MediaItem as PrismaMediaItem } from "@prisma/client";

/**
 * Local-first dispatcher for MediaItem rows.
 *
 * Read paths should always go through `getOrFetchMediaItem()` instead of
 * calling the upstream API directly. The contract:
 *
 *   - Hit + fresh → return the cached row, never call the network.
 *   - Hit + stale → return the cached row immediately, refresh in the
 *     background (best-effort, errors are swallowed — we never block).
 *   - Miss        → synchronously call the upstream API, write to the DB,
 *     return the fresh row.
 *
 * Concurrent first visits for the same (source, sourceId) share a single
 * upstream call via an in-memory single-flight map keyed by `${source}:${sourceId}`.
 * On any source error we throw; callers decide whether to render notFound
 * (detail page) or swallow (background refresh).
 */

export type { MediaSource, MediaKind };

export interface GetOrFetchResult {
  item: PrismaMediaItem | null;
  stale: boolean;
}

// --- Single-flight ------------------------------------------------------------
//
// Keyed by `${source}:${sourceId}`. While a fetch is in flight, concurrent
// callers await the same promise. The promise resolves with the row (or
// rethrows). We never write null here — when an upstream call fails, the
// promise rejects so callers can react (detail page → notFound, background →
// swallow).

const inFlight = new Map<string, Promise<PrismaMediaItem | null>>();

function flightKey(source: MediaSource, sourceId: string): string {
  return `${source}:${sourceId}`;
}

function singleFlight(
  source: MediaSource,
  sourceId: string,
  doFetch: () => Promise<PrismaMediaItem | null>
): Promise<PrismaMediaItem | null> {
  const key = flightKey(source, sourceId);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const promise = doFetch().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

// --- Source routers ----------------------------------------------------------

/**
 * Fetch + cache a media item synchronously by source. Throws on any upstream
 * error — callers are responsible for their own error policy.
 */
async function fetchAndCache(
  source: MediaSource,
  sourceId: string,
  kind: MediaKind
): Promise<PrismaMediaItem> {
  if (source === "tmdb") {
    const numeric = Number(sourceId);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      throw new Error(`Invalid TMDB id: ${sourceId}`);
    }
    if (kind === "movie") {
      const detail = await tmdb.movieDetail(numeric);
      return cacheMediaItem(detail, "movie");
    }
    if (kind === "tv") {
      const detail = await tmdb.tvDetail(numeric);
      return cacheMediaItem(detail, "tv");
    }
    throw new Error(`Unsupported TMDB kind: ${kind}`);
  }

  if (source === "anilist") {
    const numeric = Number(sourceId);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      throw new Error(`Invalid AniList id: ${sourceId}`);
    }
    if (kind === "anime") {
      const media = await anilistDetail(numeric, "ANIME");
      const normalized = normalizeForAniList(media, "anime");
      return cacheAniListItem(normalized);
    }
    if (kind === "manga") {
      const media = await anilistDetail(numeric, "MANGA");
      const normalized = normalizeForAniList(media, "manga");
      return cacheMangaItem(normalized);
    }
    throw new Error(`Unsupported AniList kind: ${kind}`);
  }

  if (source === "openlibrary") {
    if (kind !== "book") {
      throw new Error(`Unsupported openlibrary kind: ${kind}`);
    }
    // Books preserve the two-call semantic from /books/[id]:
    //   search by `key:/works/<id>` to materialize a doc with cover + author,
    //   then /works/<id>.json for the long-form description.
    const docs = await olSearch(`key:/works/${sourceId}`, 1);
    const doc = docs[0];
    if (!doc) {
      throw new Error(`OpenLibrary work ${sourceId} not found`);
    }
    const wk = await olWork(doc.key);
    const norm = normalizeForBook(doc, wk);
    return cacheBookItem(norm);
  }

  if (source === "igdb") {
    if (kind !== "game") {
      throw new Error(`Unsupported IGDB kind: ${kind}`);
    }
    const numeric = Number(sourceId);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      throw new Error(`Invalid IGDB id: ${sourceId}`);
    }
    const game = await igdbDetail(numeric);
    return cacheGame(game);
  }

  throw new Error(`Unsupported source: ${source}`);
}

// --- Background refresh ------------------------------------------------------

async function refreshMediaItemInBackground(
  source: MediaSource,
  sourceId: string,
  kind: MediaKind
): Promise<void> {
  try {
    await singleFlight(source, sourceId, async () => {
      try {
        return await fetchAndCache(source, sourceId, kind);
      } catch {
        return null;
      }
    });
  } catch {
    // Background-only path — never throws.
  }
}

// --- Public API --------------------------------------------------------------

/**
 * Three-state local-first read for a MediaItem row.
 *
 *   1. Local row exists and `freshnessUntil > now` → { item, stale: false }
 *   2. Local row exists but stale → { item, stale: true }, plus a
 *      background refresh kick-off (errors swallowed).
 *   3. Local row missing → await upstream fetch + cache, return new row.
 *
 * Returns `{ item: null }` when the local cache is missing AND the upstream
 * fetch fails. Callers on a detail page should treat `null` as `notFound()`;
 * callers doing background work should treat `null` as "give up for now".
 */
export async function getOrFetchMediaItem(
  source: MediaSource,
  sourceId: string,
  kind: MediaKind
): Promise<GetOrFetchResult> {
  if (!sourceId) return { item: null, stale: false };

  // 1. Consult the local cache first.
  const local = await prisma.mediaItem.findUnique({
    where: { source_sourceId: { source, sourceId } },
  });

  if (local) {
    const fresh = isFresh(local.freshnessUntil);
    if (!fresh) {
      // Stale — return immediately, refresh in the background.
      void refreshMediaItemInBackground(source, sourceId, kind).catch(() => {});
    }
    // Opportunistic self-heal: browsing / detail hits fill missing
    // metadata.imdb_id without blocking the response.
    scheduleEnsureImdbIdFromItem(local);
    return { item: local, stale: !fresh };
  }

  // 2. Miss — fetch upstream synchronously, write, return.
  try {
    const fetched = await singleFlight(source, sourceId, () =>
      fetchAndCache(source, sourceId, kind)
    );
    scheduleEnsureImdbIdFromItem(fetched);
    return { item: fetched, stale: false };
  } catch {
    return { item: null, stale: false };
  }
}

// --- Local helpers: normalize source-specific payloads to the writer inputs.
// Kept private to this module — they only exist so `fetchAndCache` can hand
// the writers something they accept.

import type { AniListMedia } from "@/lib/sources/anilist";
import type { OpenLibraryDoc, OpenLibraryWork } from "@/lib/sources/openlibrary";
import { normalizeAniList } from "@/lib/sources/anilist";
import { normalizeOpenLibrary } from "@/lib/sources/openlibrary";

function normalizeForAniList(
  media: AniListMedia,
  kind: "anime"
): Parameters<typeof cacheAniListItem>[0];
function normalizeForAniList(
  media: AniListMedia,
  kind: "manga"
): Parameters<typeof cacheMangaItem>[0];
function normalizeForAniList(
  media: AniListMedia,
  kind: "anime" | "manga"
):
  | Parameters<typeof cacheAniListItem>[0]
  | Parameters<typeof cacheMangaItem>[0] {
  const n = normalizeAniList(media, kind);
  return {
    anilistId: n.anilistId,
    mediaType: kind,
    title: n.title,
    originalTitle: n.originalTitle,
    overview: n.overview,
    posterPath: n.posterPath,
    backdropPath: n.backdropPath,
    releaseDate: n.releaseDate,
    year: n.year,
    runtime: n.runtime,
    rating: n.rating,
    popularity: n.popularity,
    genres: n.genres,
    metadata: {
      status: n.status,
      format: n.format,
      season: n.season,
      seasonYear: n.seasonYear,
      studios: n.studios,
      synonyms: n.synonyms,
      chapters: n.chapters,
      volumes: n.volumes,
      episodes: n.episodes,
    },
  };
}

function normalizeForBook(
  doc: OpenLibraryDoc,
  wk: OpenLibraryWork | null
): Parameters<typeof cacheBookItem>[0] {
  const n = normalizeOpenLibrary(doc, wk);
  return {
    openLibraryKey: n.openLibraryKey,
    sourceId: n.sourceId,
    title: n.title,
    originalTitle: null,
    overview: n.description,
    posterPath: n.coverUrl,
    backdropPath: null,
    releaseDate: n.firstPublishYear ? String(n.firstPublishYear) : null,
    year: n.firstPublishYear,
    rating: null,
    popularity: null,
    genres: n.subjects,
    metadata: {
      authors: n.authors,
      publishers: n.publishers,
      isbn: n.isbn,
      pageCount: n.pageCount,
      coverId: n.coverId,
      workKey: n.openLibraryKey,
    },
  };
}

// Re-export for callers that want a single import surface.
export { isFresh };