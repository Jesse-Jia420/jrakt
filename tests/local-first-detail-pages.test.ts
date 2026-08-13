/**
 * End-to-end-ish tests for the local-first detail-page refactor.
 *
 * These tests don't spin up Next.js — instead they exercise the cache
 * dispatcher and the helper path that detail pages use to "render
 * cached snapshot when upstream is unavailable". The contract:
 *
 *   1. First call to `getOrFetchMediaItem("tmdb", "<id>", "movie")` for a
 *      missing row calls upstream exactly once and persists the result.
 *   2. Second call (within the freshness window) returns the cached row
 *      and calls upstream ZERO additional times.
 *   3. A stale second call returns the cached row immediately AND kicks
 *      off a background refresh — the call returns synchronously without
 *      waiting for the refresh.
 *
 * We also test the supporting `mediaImage()` helper to confirm it
 * prefers `localPosterPath` over the TMDB URL fallback.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

vi.mock("@/lib/auth", () => ({
  auth: async () => null,
}));

// --- Upstream stub ---------------------------------------------------------

const upstreamCalls: { method: string; id: number; at: number }[] = [];
const upstreamImpl = {
  movieDetail: vi.fn(async (id: number) => {
    upstreamCalls.push({ method: "movieDetail", id, at: Date.now() });
    return {
      id,
      title: `Movie ${id}`,
      original_title: `Movie ${id}`,
      overview: "from upstream",
      poster_path: `/upstream-${id}.jpg`,
      backdrop_path: null,
      release_date: "2024-01-01",
      vote_average: 7.5,
      vote_count: 100,
      popularity: 10,
      runtime: 120,
    } as any;
  }),
  tvDetail: vi.fn(async (id: number) => {
    upstreamCalls.push({ method: "tvDetail", id, at: Date.now() });
    return {
      id,
      name: `Show ${id}`,
      original_name: `Show ${id}`,
      overview: "from upstream",
      poster_path: null,
      backdrop_path: null,
      first_air_date: "2024-01-01",
      vote_average: 7.5,
      vote_count: 100,
      popularity: 10,
      episode_run_time: [22],
    } as any;
  }),
  similarMovies: vi.fn(async () => ({ results: [] })),
  recommendedMovies: vi.fn(async () => ({ results: [] })),
  onTheAirTv: vi.fn(async () => ({ results: [], total_pages: 1 })),
  upcomingMovies: vi.fn(async () => ({ results: [], total_pages: 1 })),
  nowPlayingMovies: vi.fn(async () => ({ results: [], total_pages: 1 })),
  movieGenres: vi.fn(async () => ({ genres: [] })),
  tvSeason: vi.fn(async () => ({ episodes: [] })),
  search: vi.fn(async () => ({ results: [] })),
  externalIds: vi.fn(async () => ({ imdb_id: null })),
};

vi.mock("@/lib/tmdb", () => ({
  tmdb: upstreamImpl,
  normalizeTmdbItem: (item: any, mediaType: "movie" | "tv") => ({
    tmdbId: item.id ?? item.tmdbId,
    mediaType,
    title: item.title ?? item.name ?? "Untitled",
    originalTitle: item.original_title ?? item.original_name ?? null,
    overview: item.overview ?? null,
    posterPath: item.poster_path ?? null,
    backdropPath: item.backdrop_path ?? null,
    releaseDate: item.release_date ?? item.first_air_date ?? null,
    year: Number((item.release_date ?? item.first_air_date ?? "").slice(0, 4)) || null,
    rating: item.vote_average ?? null,
    voteCount: item.vote_count ?? null,
    popularity: item.popularity ?? null,
    runtime: item.runtime ?? (item.episode_run_time?.[0] ?? null),
  }),
}));

const prisma = new PrismaClient();
const PREFIX = "lfdp-";

// Each test gets a unique tmdbId so the (tmdbId, mediaType) unique
// constraint doesn't conflict with the seed data. We delete rows
// in this range in beforeAll/afterAll so the test suite stays
// idempotent across runs.
let tmdbCounter = 2_100_000_000;
function uniqueTmdbId(): number {
  tmdbCounter += 1;
  return tmdbCounter;
}

async function clearTestMediaItems() {
  await prisma.mediaItem.deleteMany({
    where: {
      OR: [
        { sourceId: { startsWith: PREFIX } },
        { tmdbId: { gte: 2_100_000_000 } },
      ],
    },
  });
}

beforeAll(async () => {
  await clearTestMediaItems();
});

afterAll(async () => {
  await clearTestMediaItems();
  await prisma.$disconnect();
});

beforeEach(() => {
  upstreamCalls.length = 0;
  upstreamImpl.movieDetail.mockClear();
  upstreamImpl.tvDetail.mockClear();
});

const { getOrFetchMediaItem } = await import("@/lib/cache/media-item-cache");
const { mediaImage, tmdbImage } = await import("@/lib/utils");

// --- The contract ---------------------------------------------------------

describe("detail-page local-first read pattern", () => {
  it("first call → 1 upstream hit; second call (fresh) → 0 upstream hits", async () => {
    const tmdbId = uniqueTmdbId();
    const sourceId = String(tmdbId);
    const before = upstreamImpl.movieDetail.mock.calls.length;

    // 1st call: miss
    const r1 = await getOrFetchMediaItem("tmdb", sourceId, "movie");
    expect(r1.item).not.toBeNull();
    expect(r1.stale).toBe(false);
    expect(upstreamImpl.movieDetail.mock.calls.length).toBe(before + 1);

    // 2nd call: hit-fresh — should be a pure DB read.
    const r2 = await getOrFetchMediaItem("tmdb", sourceId, "movie");
    expect(r2.item?.id).toBe(r1.item?.id);
    expect(r2.stale).toBe(false);
    expect(upstreamImpl.movieDetail.mock.calls.length).toBe(before + 1);
  });

  it("stale call returns immediately, refreshes in background, never blocks", async () => {
    const tmdbId = uniqueTmdbId();
    const sourceId = String(tmdbId);

    // Seed an already-stale row that points at our test id.
    await prisma.mediaItem.create({
      data: {
        source: "tmdb",
        sourceId,
        mediaType: "movie",
        tmdbId,
        title: "Stale Snapshot",
        freshnessUntil: new Date(Date.now() - 60_000),
        metadata: JSON.stringify({ imdb_id: "tt0000099" }),
      },
    });

    const before = upstreamImpl.movieDetail.mock.calls.length;
    const start = Date.now();
    const { item, stale } = await getOrFetchMediaItem("tmdb", sourceId, "movie");
    const elapsed = Date.now() - start;

    // Returned synchronously with the cached snapshot.
    expect(stale).toBe(true);
    expect(item?.title).toBe("Stale Snapshot");
    // Did NOT block on the upstream call.
    expect(elapsed).toBeLessThan(200);
    // The background refresh fires async — give it a tick.
    await new Promise((r) => setTimeout(r, 30));
    expect(upstreamImpl.movieDetail.mock.calls.length).toBe(before + 1);
  });
});

describe("mediaImage() prefers local over remote", () => {
  it("returns /api/image/... path when localPosterPath is set", () => {
    const item = {
      localPosterPath: "movie/tmdb/550_poster.webp",
      posterPath: "/abc.jpg",
    } as any;
    expect(mediaImage(item, "poster", "original")).toBe(
      "/api/image/movie/tmdb/550_poster.webp"
    );
  });

  it("falls back to TMDB URL when localPosterPath is missing", () => {
    const item = {
      localPosterPath: null,
      posterPath: "/abc.jpg",
    } as any;
    expect(mediaImage(item, "poster", "original")).toBe(tmdbImage("/abc.jpg", "original"));
  });

  it("returns null when neither path is set", () => {
    const item = { localPosterPath: null, posterPath: null } as any;
    expect(mediaImage(item, "poster", "original")).toBeNull();
  });

  it("backdrop variant uses localBackdropPath", () => {
    const item = {
      localBackdropPath: "movie/tmdb/550_backdrop.webp",
      backdropPath: "/bd.jpg",
    } as any;
    expect(mediaImage(item, "backdrop", "w780")).toBe(
      "/api/image/movie/tmdb/550_backdrop.webp"
    );
  });
});