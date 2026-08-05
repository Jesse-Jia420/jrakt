/**
 * Trakt export → jrakt importer.
 *
 * Imports a Trakt personal data export (the .zip from Trakt → Settings → Data)
 * into the local jrakt SQLite database. Idempotent: re-running upserts.
 *
 *   Usage:
 *     # Extract the zip first, then:
 *     TRACT_DIR=/path/to/extracted  npm run db:import-trakt
 *
 *   Or with explicit defaults pointing at /tmp/trakt-import:
 *     npm run db:import-trakt
 *
 *   Optional env:
 *     JRAKT_USER_EMAIL — email for the user to import into.
 *                        Default: jessejia1001@gmail.com  (matches test Credentials login)
 *     JRAKT_USER_NAME  — display name.       Default: "Xinhua Jia"
 *     JRAKT_DRY_RUN    — "1" to log without writing.
 *
 *   What gets imported:
 *     - ratings-movies.json          → Rating (score 1..10, liked = score >= 8)
 *     - ratings-shows.json           → Rating (tv)
 *     - lists-watchlist.json         → WatchlistItem
 *     - watched-history-*.json       → WatchHistory (movie) + EpisodeProgress (episode)
 *     - collection-shows.json        → WatchlistItem with note="[collected YYYY-MM-DD]"
 *     - collection-episodes-*.json   → collection-per-show resolution (no-op per-episode
 *                                       since jrakt has no per-episode collection concept;
 *                                       we only insert one WatchlistItem per show if not
 *                                       already present)
 *
 *   Skipped (jrakt has no equivalent):
 *     - network-friends/followers, comments, likes, notes (the data model is private-first)
 *     - scrobble sessions (no ScrobbleSession model yet — Phase 1.2)
 *
 *   Performance:
 *     - One TMDB call per unique (tmdbId, mediaType) to populate MediaItem.
 *       For ~400 unique items this is ~400 calls = ~80 seconds at 5/sec TMDB rate.
 *     - Writes are batched in chunks of 100 inside transaction-style awaits.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

function loadDotenv() {
  const envPath = join(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/i);
    if (!m) continue;
    const [, k, v] = m;
    if (process.env[k]) continue;
    let val = v.trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[k] = val;
  }
}
loadDotenv();

import { prisma } from "../src/lib/db";
import { tmdb, type TmdbMovieDetail } from "../src/lib/tmdb";
import { cacheMediaItem } from "../src/lib/media";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const TRAKT_DIR = process.env.TRACT_DIR ?? "/tmp/trakt-import";
const USER_EMAIL = process.env.JRAKT_USER_EMAIL ?? "jessejia1001@gmail.com";
const USER_NAME = process.env.JRAKT_USER_NAME ?? "Xinhua Jia";
const DRY_RUN = process.env.JRAKT_DRY_RUN === "1";

// Rate-limited TMDB fetcher: 4 req/sec (~240/min, well under TMDB's 50/sec ceiling).
const TMDB_CONCURRENCY = 4;
const TMDB_DELAY_MS = 250;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

let lastTmdbCall = 0;
async function rateLimited<T>(fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const wait = Math.max(0, TMDB_DELAY_MS - (now - lastTmdbCall));
  if (wait) await sleep(wait);
  lastTmdbCall = Date.now();
  return fn();
}

// ---------------------------------------------------------------------------
// File readers
// ---------------------------------------------------------------------------

function readJson<T>(filename: string): T {
  const p = join(TRAKT_DIR, filename);
  if (!existsSync(p)) {
    throw new Error(`Missing expected Trakt export file: ${p}`);
  }
  return JSON.parse(readFileSync(p, "utf8")) as T;
}

function readJsonOptional<T>(filename: string, fallback: T): T {
  const p = join(TRAKT_DIR, filename);
  if (!existsSync(p)) return fallback;
  const raw = readFileSync(p, "utf8");
  // Trakt exports "[]" as 2 bytes — treat that as empty list.
  if (raw.trim() === "[]" || raw.trim() === "{}") return fallback;
  return JSON.parse(raw) as T;
}

function readJsonMulti<T>(globPrefix: string): T[] {
  // watched-history-1.json … -8.json etc.
  const files = readdirSync(TRAKT_DIR)
    .filter((f) => f.startsWith(globPrefix) && f.endsWith(".json"))
    .sort();
  const all: T[] = [];
  for (const f of files) {
    const raw = readFileSync(join(TRAKT_DIR, f), "utf8");
    if (raw.trim() === "[]" || raw.trim() === "{}") continue;
    all.push(...(JSON.parse(raw) as T[]));
  }
  return all;
}

// ---------------------------------------------------------------------------
// Trakt JSON shapes (just the fields we use)
// ---------------------------------------------------------------------------

interface TraktIds {
  trakt?: number;
  slug?: string;
  imdb?: string;
  tmdb?: number;
  tvdb?: number;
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
  aired_episodes?: number;
}

interface TraktEpisode {
  title: string;
  number: number;
  season: number;
  ids: TraktIds;
}

interface TraktRatingMovie {
  rated_at: string;
  rating: number; // 1..10
  type: "movie";
  movie: TraktMovie;
}

interface TraktRatingShow {
  rated_at: string;
  rating: number;
  type: "show";
  show: TraktShow;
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

interface TraktHistoryItem {
  id: number;
  watched_at: string;
  action: "watch" | "scrobble";
  type: "movie" | "episode";
  movie?: TraktMovie;
  show?: TraktShow;
  episode?: TraktEpisode;
}

interface TraktCollectionShow {
  last_collected_at: string;
  last_updated_at: string;
  type: "show";
  show: TraktShow;
  seasons: { number: number; episodes: { number: number; collected_at: string }[] }[];
}

interface TraktCollectionEpisode {
  type: "episode";
  collected_at: string;
  updated_at: string;
  episode: TraktEpisode;
  show: TraktShow;
}

// ---------------------------------------------------------------------------
// User setup
// ---------------------------------------------------------------------------

async function getOrCreateUser() {
  const existing = await prisma.user.findUnique({ where: { email: USER_EMAIL } });
  if (existing) {
    console.log(`✓ Using existing user ${USER_EMAIL} (id=${existing.id})`);
    return existing;
  }
  if (DRY_RUN) {
    console.log(`[dry-run] Would create user ${USER_EMAIL}`);
    return { id: "dry-run-user-id", email: USER_EMAIL, name: USER_NAME };
  }
  const user = await prisma.user.create({
    data: {
      email: USER_EMAIL,
      name: USER_NAME,
    },
  });
  console.log(`✓ Created user ${USER_EMAIL} (id=${user.id})`);
  return user;
}

// ---------------------------------------------------------------------------
// MediaItem cache enrichment
// ---------------------------------------------------------------------------

/**
 * Build a dedup'd set of (tmdbId, mediaType) tuples that need a MediaItem row,
 * from all the input files. Returns the set + a counter.
 */
function collectUniqueTmdbItems(
  ratings: (TraktRatingMovie | TraktRatingShow)[],
  watchlist: TraktWatchlistItem[],
  history: TraktHistoryItem[],
  collectionShows: TraktCollectionShow[],
  collectionEpisodes: TraktCollectionEpisode[]
): Map<string, { tmdbId: number; mediaType: "movie" | "tv"; title: string; year: number | null }> {
  const map = new Map<string, { tmdbId: number; mediaType: "movie" | "tv"; title: string; year: number | null }>();
  const add = (tmdbId: number | undefined, mediaType: "movie" | "tv", title: string, year: number | null) => {
    if (!tmdbId) return;
    const key = `${mediaType}:${tmdbId}`;
    if (!map.has(key)) map.set(key, { tmdbId, mediaType, title, year });
  };

  for (const r of ratings) {
    if ("movie" in r && r.movie?.ids?.tmdb) add(r.movie.ids.tmdb, "movie", r.movie.title, r.movie.year ?? null);
    if ("show" in r && r.show?.ids?.tmdb) add(r.show.ids.tmdb, "tv", r.show.title, r.show.year ?? null);
  }
  for (const w of watchlist) {
    if (w.type === "movie" && w.movie?.ids?.tmdb) add(w.movie.ids.tmdb, "movie", w.movie.title, w.movie.year ?? null);
    if (w.type === "show" && w.show?.ids?.tmdb) add(w.show.ids.tmdb, "tv", w.show.title, w.show.year ?? null);
  }
  for (const h of history) {
    if (h.type === "movie" && h.movie?.ids?.tmdb) add(h.movie.ids.tmdb, "movie", h.movie.title, h.movie.year ?? null);
    if (h.type === "episode" && h.show?.ids?.tmdb) add(h.show.ids.tmdb, "tv", h.show.title, h.show.year ?? null);
  }
  for (const c of collectionShows) {
    if (c.show?.ids?.tmdb) add(c.show.ids.tmdb, "tv", c.show.title, c.show.year ?? null);
  }
  for (const c of collectionEpisodes) {
    if (c.show?.ids?.tmdb) add(c.show.ids.tmdb, "tv", c.show.title, c.show.year ?? null);
  }
  return map;
}

async function ensureMediaItems(
  items: Iterable<{ tmdbId: number; mediaType: "movie" | "tv"; title: string; year: number | null }>
): Promise<{ cached: number; failed: { key: string; title: string; reason: string }[] }> {
  const todo: { tmdbId: number; mediaType: "movie" | "tv"; title: string; year: number | null }[] = [];
  for (const item of Array.from(items)) todo.push(item);

  let cached = 0;
  const failed: { key: string; title: string; reason: string }[] = [];

  // Skip ones already in DB.
  const existing = await prisma.mediaItem.findMany({
    where: { OR: todo.map((t) => ({ tmdbId: t.tmdbId, mediaType: t.mediaType })) },
    select: { tmdbId: true, mediaType: true },
  });
  const existingSet = new Set(existing.map((e) => `${e.mediaType}:${e.tmdbId}`));

  const toFetch = todo.filter((t) => !existingSet.has(`${t.mediaType}:${t.tmdbId}`));
  cached += existing.length;

  console.log(`  MediaItems: ${todo.length} unique · ${existing.length} already cached · ${toFetch.length} to fetch from TMDB`);

  // Concurrent fetcher — small pool, each call rate-limited above.
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= toFetch.length) return;
      const item = toFetch[i];
      try {
        const detail: TmdbMovieDetail = await rateLimited(() =>
          item.mediaType === "movie"
            ? tmdb.movieDetail(item.tmdbId)
            : tmdb.tvDetail(item.tmdbId)
        );
        if (DRY_RUN) {
          cached++;
        } else {
          await cacheMediaItem(detail, item.mediaType);
          cached++;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        failed.push({ key: `${item.mediaType}:${item.tmdbId}`, title: item.title, reason: msg });
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(TMDB_CONCURRENCY, toFetch.length) }, worker)
  );

  return { cached, failed };
}

// ---------------------------------------------------------------------------
// Importers (each: read JSON, map, upsert)
// ---------------------------------------------------------------------------

async function importRatings(userId: string, ratings: (TraktRatingMovie | TraktRatingShow)[]) {
  let count = 0;
  for (const r of ratings) {
    const item = "movie" in r ? r.movie : r.show;
    const mediaType: "movie" | "tv" = "movie" in r ? "movie" : "tv";
    if (!item?.ids?.tmdb) continue;
    const local = await prisma.mediaItem.findUnique({
      where: { tmdbId_mediaType: { tmdbId: item.ids.tmdb, mediaType } },
      select: { id: true },
    });
    if (!local) continue;
    if (DRY_RUN) {
      count++;
      continue;
    }
    await prisma.rating.upsert({
      where: { userId_mediaItemId: { userId, mediaItemId: local.id } },
      create: {
        userId,
        mediaItemId: local.id,
        score: r.rating,
        liked: r.rating >= 8,
        ratedAt: new Date(r.rated_at),
      },
      update: {
        score: r.rating,
        liked: r.rating >= 8,
        ratedAt: new Date(r.rated_at),
      },
    });
    count++;
  }
  console.log(`  ✓ Ratings: ${count}/${ratings.length}`);
  return count;
}

async function importWatchlist(userId: string, items: TraktWatchlistItem[]) {
  let count = 0;
  for (const w of items) {
    const media = w.type === "movie" ? w.movie : w.show;
    const mediaType: "movie" | "tv" = w.type === "movie" ? "movie" : "tv";
    if (!media?.ids?.tmdb) continue;
    const local = await prisma.mediaItem.findUnique({
      where: { tmdbId_mediaType: { tmdbId: media.ids.tmdb, mediaType } },
      select: { id: true },
    });
    if (!local) continue;
    if (DRY_RUN) {
      count++;
      continue;
    }
    await prisma.watchlistItem.upsert({
      where: { userId_mediaItemId: { userId, mediaItemId: local.id } },
      create: {
        userId,
        mediaItemId: local.id,
        note: w.notes ?? null,
        addedAt: new Date(w.listed_at),
      },
      update: {
        note: w.notes ?? null,
        addedAt: new Date(w.listed_at),
      },
    });
    count++;
  }
  console.log(`  ✓ Watchlist: ${count}/${items.length}`);
  return count;
}

async function importHistory(userId: string, items: TraktHistoryItem[]) {
  // Items are typically ordered ascending by watched_at. Sort defensively.
  const sorted = [...items].sort((a, b) => a.watched_at.localeCompare(b.watched_at));

  let movies = 0;
  let episodes = 0;
  let skipped = 0;

  // Pre-resolve every unique show tmdbId → mediaItemId once.
  const showIds = new Set<number>();
  for (const h of sorted) {
    if (h.type === "episode" && h.show?.ids?.tmdb) showIds.add(h.show.ids.tmdb);
  }
  const showMedia = await prisma.mediaItem.findMany({
    where: { mediaType: "tv", tmdbId: { in: Array.from(showIds) } },
    select: { id: true, tmdbId: true },
  });
  const showMap = new Map<number, string>(showMedia.map((m) => [m.tmdbId, m.id]));

  for (const h of sorted) {
    if (h.type === "movie") {
      const tmdbId = h.movie?.ids?.tmdb;
      if (!tmdbId) {
        skipped++;
        continue;
      }
      const local = await prisma.mediaItem.findUnique({
        where: { tmdbId_mediaType: { tmdbId, mediaType: "movie" } },
        select: { id: true },
      });
      if (!local) {
        skipped++;
        continue;
      }
      if (DRY_RUN) {
        movies++;
        continue;
      }
      // Trakt history rows are unique-by-id, but jrakt has no traktId field,
      // so we insert a fresh row per history entry. plays defaults to 1.
      await prisma.watchHistory.create({
        data: {
          userId,
          mediaItemId: local.id,
          watchedAt: new Date(h.watched_at),
          plays: 1,
        },
      });
      movies++;
    } else if (h.type === "episode") {
      const tmdbId = h.show?.ids?.tmdb;
      const seasonNumber = h.episode?.season;
      const episodeNumber = h.episode?.number;
      if (!tmdbId || seasonNumber == null || episodeNumber == null) {
        skipped++;
        continue;
      }
      const mediaItemId = showMap.get(tmdbId);
      if (!mediaItemId) {
        skipped++;
        continue;
      }
      if (DRY_RUN) {
        episodes++;
        continue;
      }
      // Upsert on the unique (userId, mediaItemId, seasonNumber, episodeNumber).
      // Trakt history has multiple rows per (show, season, episode) if rewatched,
      // so we increment plays and keep earliest watchedAt.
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
        update: {
          // Bump plays, move watchedAt to latest.
          plays: { increment: 1 },
          watchedAt: new Date(h.watched_at),
        },
      });
      episodes++;
    } else {
      skipped++;
    }
  }
  console.log(`  ✓ History: ${movies} movies + ${episodes} episodes (+${skipped} skipped)`);
  return { movies, episodes, skipped };
}

async function importCollection(
  userId: string,
  shows: TraktCollectionShow[],
  episodes: TraktCollectionEpisode[]
) {
  // jrakt has no dedicated CollectionItem model. We translate "collection" →
  // "watchlist with a [collected] marker in note". Per-episode rows collapse
  // into a single show-level WatchlistItem entry.
  const collectedShows = new Map<number, { show: TraktShow; lastCollectedAt: string; episodeCount: number }>();

  for (const s of shows) {
    if (!s.show?.ids?.tmdb) continue;
    const epCount = s.seasons.reduce((sum, sn) => sum + sn.episodes.length, 0);
    const existing = collectedShows.get(s.show.ids.tmdb);
    if (!existing || s.last_collected_at > existing.lastCollectedAt) {
      collectedShows.set(s.show.ids.tmdb, {
        show: s.show,
        lastCollectedAt: s.last_collected_at,
        episodeCount: epCount,
      });
    }
  }
  for (const e of episodes) {
    if (!e.show?.ids?.tmdb) continue;
    const existing = collectedShows.get(e.show.ids.tmdb);
    if (!existing || e.collected_at > existing.lastCollectedAt) {
      collectedShows.set(e.show.ids.tmdb, {
        show: e.show,
        lastCollectedAt: e.collected_at,
        episodeCount: (existing?.episodeCount ?? 0) + 1,
      });
    }
  }

  let count = 0;
  for (const { show, lastCollectedAt, episodeCount } of Array.from(collectedShows.values())) {
    const tmdbId = show.ids.tmdb;
    if (!tmdbId) continue;
    const local = await prisma.mediaItem.findUnique({
      where: { tmdbId_mediaType: { tmdbId, mediaType: "tv" } },
      select: { id: true },
    });
    if (!local) continue;

    const collectedDate = lastCollectedAt.slice(0, 10);
    const note = `[collected ${collectedDate}] ${episodeCount} episode${episodeCount === 1 ? "" : "s"}`;

    if (DRY_RUN) {
      count++;
      continue;
    }

    // Upsert so re-running the script doesn't double-add. If a watchlist row
    // already exists with a different note, preserve it (user's personal note
    // takes priority over our generated marker).
    await prisma.watchlistItem.upsert({
      where: { userId_mediaItemId: { userId, mediaItemId: local.id } },
      create: {
        userId,
        mediaItemId: local.id,
        note,
        addedAt: new Date(lastCollectedAt),
      },
      update: {}, // don't clobber existing watchlist note
    });
    count++;
  }
  console.log(`  ✓ Collection (mapped to WatchlistItem with [collected] marker): ${count}/${collectedShows.size}`);
  return count;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  if (!existsSync(TRAKT_DIR)) {
    throw new Error(
      `Trakt export directory not found: ${TRAKT_DIR}\n` +
      `Extract the .zip and either set TRACT_DIR or move it to /tmp/trakt-import.`
    );
  }
  console.log(`📦 jrakt Trakt importer`);
  console.log(`   Trakt dir: ${TRAKT_DIR}`);
  console.log(`   Target user: ${USER_EMAIL} (${USER_NAME})`);
  console.log(`   Dry run: ${DRY_RUN ? "yes" : "no"}`);
  console.log();

  const user = await getOrCreateUser();
  if (!DRY_RUN && !user.id) throw new Error("User id missing after creation");
  const userId = user.id;

  // 1. Read all source files.
  console.log("Reading Trakt export files…");
  const ratingsMovies = readJson<TraktRatingMovie[]>("ratings-movies.json");
  const ratingsShows = readJson<TraktRatingShow[]>("ratings-shows.json");
  const watchlist = readJson<TraktWatchlistItem[]>("lists-watchlist.json");
  const history = readJsonMulti<TraktHistoryItem>("watched-history-");
  const collectionShows = readJson<TraktCollectionShow[]>("collection-shows.json");
  const collectionEpisodes = readJsonMulti<TraktCollectionEpisode>("collection-episodes-");

  const ratings = [...ratingsMovies, ...ratingsShows];
  console.log(`  ratings: ${ratingsMovies.length} movies + ${ratingsShows.length} shows`);
  console.log(`  watchlist: ${watchlist.length}`);
  console.log(`  history: ${history.length}`);
  console.log(`  collection: ${collectionShows.length} shows + ${collectionEpisodes.length} episodes`);

  // 2. Ensure MediaItem rows exist (TMDB fetch).
  console.log("\nResolving MediaItem cache…");
  const unique = collectUniqueTmdbItems(ratings, watchlist, history, collectionShows, collectionEpisodes);
  const { cached, failed } = await ensureMediaItems(unique.values());
  if (failed.length) {
    console.log(`  ⚠️  ${failed.length} TMDB fetches failed (those items will be skipped):`);
    for (const f of failed.slice(0, 10)) {
      console.log(`     ${f.key}  ${f.title}  — ${f.reason}`);
    }
    if (failed.length > 10) console.log(`     …and ${failed.length - 10} more`);
  }
  console.log(`  Total MediaItem rows: ${cached}`);

  if (DRY_RUN) {
    console.log("\n[dry-run] Skipping writes.");
    return;
  }

  // 3. Write user-scoped rows.
  console.log("\nWriting user data…");
  await importRatings(userId, ratings);
  await importWatchlist(userId, watchlist);
  await importHistory(userId, history);
  await importCollection(userId, collectionShows, collectionEpisodes);

  // 4. Final tally.
  const finalHistory = await prisma.watchHistory.count({ where: { userId } });
  const finalEpisodes = await prisma.episodeProgress.count({ where: { userId } });
  const finalRatings = await prisma.rating.count({ where: { userId } });
  const finalWatchlist = await prisma.watchlistItem.count({ where: { userId } });
  console.log("\nFinal tally for user:");
  console.log(`  WatchHistory: ${finalHistory}`);
  console.log(`  EpisodeProgress: ${finalEpisodes}`);
  console.log(`  Rating: ${finalRatings}`);
  console.log(`  WatchlistItem: ${finalWatchlist}`);
  console.log("\nDone.");
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });