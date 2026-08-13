import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { tmdb, type TmdbMovieDetail } from "@/lib/tmdb";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";

/**
 * A single recommendation shown on the Discover page.
 */
export interface DiscoverItem {
  tmdbId: number;
  mediaType: "movie";
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  rating: number;
  matchScore: number; // 0..100
  reasons: string[]; // short, human-readable
  /** IMDb rating "8.8" — present when OMDB enrichment succeeded. */
  imdbRating?: string | null;
  /** Rotten Tomatoes "92%" — present when OMDB enrichment succeeded. */
  rottenTomatoes?: string | null;
}

const LOVED_THRESHOLD = 8;
const SIMILAR_PAGE_BUDGET = 1; // TMDB pages to read per loved movie (page 2 was never requested)
const DETAIL_CONCURRENCY = 10; // bounded parallel fetches for candidate details

interface Candidate {
  tmdbId: number;
  /** How many loved movies' similar/recommendations lists this candidate appeared in. */
  support: number;
  /** Title (best effort, from TMDB list payload). */
  listTitle?: string;
  /** TMDB vote_average from the list payload. */
  voteAverage: number;
  /** genre_ids at time of list call. */
  genreIds: number[];
}

function safeGenres(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Run an array of async workers with bounded concurrency.
 * Used to fetch TMDB detail pages without hammering the API.
 */
async function pooled<T, R>(items: T[], size: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      out[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(runners);
  return out;
}

/**
 * Build a Discover feed for the given user.
 *
 * Algorithm:
 *  1. Pull "loved" movies (Rating.score >= LOVED_THRESHOLD).
 *  2. Pull WatchHistory so we can exclude already-watched titles.
 *  3. For each loved movie, fetch `/movie/{id}/similar` and `/movie/{id}/recommendations`
 *     and collect candidate TMDB ids.
 *  4. Collect genres of loved movies (from cached MediaItem.genres), resolve
 *     them to TMDB integer ids via the genre list endpoint, and check overlap.
 *  5. For each unseen candidate, score = weighted blend of:
 *       - 50% support across loved-movie lists (popularity within the loved set)
 *       - 30% genre overlap with loved movies
 *       - 20% TMDB vote_average
 *  6. Take top N, fetch detail (bounded parallel), cache to MediaItem, return sorted desc.
 */
export async function getRecommendations(
  userId: string,
  limit = 30
): Promise<DiscoverItem[]> {
  // --- 1. Loved movies (from local cache) ---------------------------------
  const lovedRatings = await prisma.rating.findMany({
    where: { userId, score: { gte: LOVED_THRESHOLD } },
    include: { mediaItem: true },
    orderBy: { score: "desc" },
    take: 12, // cap; we don't need every 10/10 to make a good list
  });

  if (lovedRatings.length === 0) return [];

  const lovedLocal = lovedRatings.filter(
    (r) => r.mediaItem.mediaType === "movie" && r.mediaItem.tmdbId > 0
  );
  if (lovedLocal.length === 0) return [];

  // --- 2. Already-watched / watchlisted set (by TMDB id) ------------------
  // Lighter than WatchHistory/ListEntry + include: only need movie tmdbIds.
  const [watchedRows, watchlistRows] = await Promise.all([
    prisma.mediaItem.findMany({
      where: {
        mediaType: "movie",
        watchHistory: { some: { userId } },
      },
      select: { tmdbId: true },
    }),
    // v2: watchlist lives in ListEntry under the per-kind default CustomList.
    prisma.mediaItem.findMany({
      where: {
        mediaType: "movie",
        listEntries: { some: { customList: { userId, isDefault: true } } },
      },
      select: { tmdbId: true },
    }),
  ]);
  const watchedTmdbIds = new Set<number>();
  for (const w of watchedRows) {
    if (w.tmdbId > 0) watchedTmdbIds.add(w.tmdbId);
  }
  for (const w of watchlistRows) {
    if (w.tmdbId > 0) watchedTmdbIds.add(w.tmdbId);
  }

  // Also exclude the loved movies themselves from the candidate pool.
  const lovedTmdbIds = new Set<number>(lovedLocal.map((r) => r.mediaItem.tmdbId));

  // --- 3. Genre inventory for loved movies --------------------------------
  // MediaItem.genres is a JSON array of *names* (from `cacheMediaItem` →
  // `normalizeTmdbItem`). We resolve those names back to TMDB integer ids
  // using the genre list endpoint (cached 7 days).
  const lovedGenreNames = new Set<string>();
  for (const r of lovedLocal) {
    for (const g of safeGenres(r.mediaItem.genres)) lovedGenreNames.add(g);
  }

  // --- 4. Fetch similar + recommendations for each loved movie ------------
  const candidateMap = new Map<number, Candidate>();

  const recordCandidate = (id: number, opts: {
    title?: string;
    voteAverage?: number;
    genreIds?: number[];
  }) => {
    if (!Number.isFinite(id)) return;
    if (lovedTmdbIds.has(id)) return;
    if (watchedTmdbIds.has(id)) return;
    const existing = candidateMap.get(id);
    if (existing) {
      existing.support += 1;
      return;
    }
    candidateMap.set(id, {
      tmdbId: id,
      support: 1,
      listTitle: opts.title,
      voteAverage: opts.voteAverage ?? 0,
      genreIds: opts.genreIds ?? [],
    });
  };

  // Build a deduplicated list of (path, page) calls.
  const calls: Array<{ lovedTmdbId: number; path: string; page: number }> = [];
  const seen = new Set<string>();
  for (const loved of lovedLocal) {
    const id = loved.mediaItem.tmdbId;
    for (const path of [`/movie/${id}/similar`, `/movie/${id}/recommendations`]) {
      for (let page = 1; page <= SIMILAR_PAGE_BUDGET; page++) {
        const key = `${path}?page=${page}`;
        if (seen.has(key)) continue;
        seen.add(key);
        calls.push({ lovedTmdbId: id, path, page });
      }
    }
  }

  // Fire all calls in parallel. Next's fetch cache absorbs repeats and the
  // TMDB key is server-side only. Failed calls degrade to empty lists.
  const lists = await Promise.all(
    calls.map(async ({ path }) => {
      try {
        if (path.endsWith("/similar")) {
          const id = Number(path.split("/")[2]);
          return await tmdb.similarMovies(id, 1).catch(() => ({ results: [] }));
        }
        if (path.endsWith("/recommendations")) {
          const id = Number(path.split("/")[2]);
          return await tmdb.recommendedMovies(id, 1).catch(() => ({ results: [] }));
        }
        return { results: [] };
      } catch {
        return { results: [] as any[] };
      }
    })
  );

  for (const { results } of lists) {
    for (const m of results) {
      recordCandidate(Number(m.id), {
        title: m.title ?? m.name,
        voteAverage: Number(m.vote_average ?? 0),
        genreIds: Array.isArray(m.genre_ids) ? m.genre_ids.map(Number) : [],
      });
    }
  }

  if (candidateMap.size === 0) return [];

  // --- 5. Score candidates -------------------------------------------------
  const genreList = await tmdb
    .movieGenres()
    .catch(() => ({ genres: [] as { id: number; name: string }[] }));
  const idToName = new Map<number, string>(genreList.genres.map((g) => [g.id, g.name]));
  const lovedGenreIdSet = new Set<number>();
  for (const [id, name] of idToName) {
    if (lovedGenreNames.has(name)) lovedGenreIdSet.add(id);
  }

  // "Distance" for support: higher support == lower distance.
  const maxSupport = Math.max(...Array.from(candidateMap.values()).map((c) => c.support));

  const scored: Array<{ c: Candidate; score: number; reasons: string[] }> = [];
  for (const c of candidateMap.values()) {
    const overlapGenreIds = c.genreIds.filter((gid) => lovedGenreIdSet.has(gid));
    const sharedGenreNames = overlapGenreIds
      .map((gid) => idToName.get(gid))
      .filter((s): s is string => Boolean(s));

    // 50% — support, normalized 0..1
    const supportNorm = maxSupport > 0 ? c.support / maxSupport : 0;

    // 30% — genre overlap, normalized 0..1 (cap at 3 shared genres)
    const genreScore = sharedGenreNames.length > 0
      ? Math.min(sharedGenreNames.length, 3) / 3
      : 0;

    // 20% — TMDB vote_average, normalized 0..1 (0..10 → 0..1)
    const tmdbScore = Math.max(0, Math.min(10, c.voteAverage)) / 10;

    const raw = supportNorm * 50 + genreScore * 30 + tmdbScore * 20;
    const score = clampScore(raw);

    // Build short reasons
    const reasons: string[] = [];
    if (c.support > 1) {
      reasons.push(`Recommended because of ${c.support} films you loved`);
    } else {
      reasons.push(`Because you loved something similar`);
    }
    if (sharedGenreNames.length > 0) {
      const shown = sharedGenreNames.slice(0, 2).join(" & ");
      reasons.push(`Shares ${shown} with films you rated highly`);
    } else if (c.voteAverage >= 7.5) {
      reasons.push(`TMDB ★ ${c.voteAverage.toFixed(1)}`);
    }

    scored.push({ c, score, reasons });
  }

  scored.sort((a, b) => b.score - a.score);

  // --- 6. Resolve detail for top N (bounded parallel) ---------------------
  // Local-first: ask the dispatcher for the MediaItem. If hit-fresh, read
  // title/poster/releaseDate/rating straight off the cached row (no TMDB
  // call). On miss or stale, the dispatcher fetches the detail and we use
  // its fields.
  const top = scored.slice(0, limit);
  const detailed = await pooled(top, DETAIL_CONCURRENCY, async ({ c, score, reasons }) => {
    let detail: TmdbMovieDetail | null = null;
    const { item: local, stale } = await getOrFetchMediaItem(
      "tmdb",
      String(c.tmdbId),
      "movie"
    );
    if (local && !stale) {
      // Pure local hit — no need to call upstream for fields we already have.
      const item: DiscoverItem = {
        tmdbId: c.tmdbId,
        mediaType: "movie",
        title: local.title ?? c.listTitle ?? "Untitled",
        posterPath: local.posterPath ?? null,
        releaseDate: local.releaseDate ?? null,
        rating: local.rating ?? c.voteAverage ?? 0,
        matchScore: score,
        reasons: reasons.slice(0, 2),
      };
      return item;
    }
    try {
      detail = await tmdb.movieDetail(c.tmdbId);
    } catch {
      // If the detail call fails (e.g., 404), we still return a minimal item
      // built from the list payload so the card isn't blank.
    }
    const title = detail?.title ?? local?.title ?? c.listTitle ?? "Untitled";
    const releaseDate = detail?.release_date ?? local?.releaseDate ?? null;
    const rating = detail?.vote_average ?? local?.rating ?? c.voteAverage ?? 0;
    const item: DiscoverItem = {
      tmdbId: c.tmdbId,
      mediaType: "movie",
      title,
      posterPath: detail?.poster_path ?? local?.posterPath ?? null,
      releaseDate,
      rating,
      matchScore: score,
      reasons: reasons.slice(0, 2),
    };
    return item;
  });

  // Final sort by matchScore desc (stable w.r.t. detail fetch).
  detailed.sort((a, b) => b.matchScore - a.matchScore);
  return detailed;
}

/**
 * Cached wrapper around `getRecommendations`. Revalidates hourly; bust via
 * `revalidateTag(\`recs:${userId}\`)` when ratings/history change.
 */
export function getCachedRecommendations(
  userId: string,
  limit = 30
): Promise<DiscoverItem[]> {
  return unstable_cache(
    () => getRecommendations(userId, limit),
    [`recs`, userId, String(limit)],
    { revalidate: 3600, tags: [`recs:${userId}`] }
  )();
}
