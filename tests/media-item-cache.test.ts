/**
 * Tests for src/lib/cache/media-item-cache.ts (the local-first dispatcher).
 *
 * We mock the upstream @/lib/tmdb module so the test never reaches the
 * network. Each test seeds a MediaItem row with a known `freshnessUntil`
 * and asserts which upstream call (if any) was made by the dispatcher.
 *
 * The state machine being tested:
 *   - hit-fresh   → returns cached row, NO upstream call
 *   - hit-stale   → returns cached row, background-refresh kicks in,
 *                   upstream call happens asynchronously
 *   - miss        → synchronous upstream call, row is written
 *   - miss+upstream-fail → returns { item: null }
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

// The dispatcher imports cacheAniListItem / cacheMangaItem / cacheBookItem
// / cacheGame from app pages that pull in @/lib/auth (next-auth). The full
// next-auth env loading chain doesn't work under vitest's module
// resolution, so stub the auth module out — these tests never read
// session state.
vi.mock("@/lib/auth", () => ({
  auth: async () => null,
}));

// --- Mocks ------------------------------------------------------------------
//
// We stub @/lib/tmdb so fetchAndCache doesn't actually go to TMDB.
// The same call counter is read by every test so we can assert "was
// tmdb.movieDetail invoked?".

const upstreamCalls: { method: string; args: unknown[] }[] = [];
const upstreamImpl = {
  movieDetail: vi.fn(async (id: number) => {
    upstreamCalls.push({ method: "movieDetail", args: [id] });
    return {
      id,
      title: `Upstream Movie ${id}`,
      original_title: `Upstream Movie ${id}`,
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
    upstreamCalls.push({ method: "tvDetail", args: [id] });
    return {
      id,
      name: `Upstream Show ${id}`,
      original_name: `Upstream Show ${id}`,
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

// --- Test setup -------------------------------------------------------------

const prisma = new PrismaClient();

const PREFIX = "mic-test-";
let counter = 0;
function uniqueSourceId(): string {
  counter += 1;
  return `${PREFIX}${Date.now()}-${counter}`;
}

async function clearTestMediaItems() {
  await prisma.mediaItem.deleteMany({
    where: {
      OR: [
        { sourceId: { startsWith: PREFIX } },
        { tmdbId: { gte: 2_000_000_000 } },
      ],
    },
  });
}

afterAll(async () => {
  await clearTestMediaItems();
  await prisma.$disconnect();
});

beforeEach(() => {
  upstreamCalls.length = 0;
  upstreamImpl.movieDetail.mockClear();
  upstreamImpl.tvDetail.mockClear();
});

// Important: import AFTER the mock is registered so the dispatcher picks
// up the stubbed `tmdb`.
const { getOrFetchMediaItem } = await import("@/lib/cache/media-item-cache");

// --- Tests ------------------------------------------------------------------

describe("getOrFetchMediaItem (TMDB dispatcher)", () => {
  beforeAll(async () => {
    await clearTestMediaItems();
  });

  it("hit-fresh: returns cached row without calling upstream", async () => {
    const tmdbId = uniqueTmdbId();
    const sourceId = String(tmdbId);
    // Seed a fresh row directly.
    await prisma.mediaItem.create({
      data: {
        source: "tmdb",
        sourceId,
        mediaType: "movie",
        tmdbId,
        title: "Seeded Hit-Fresh",
        freshnessUntil: new Date(Date.now() + 60_000),
        metadata: JSON.stringify({ imdb_id: "tt0000001" }),
      },
    });
    const before = upstreamImpl.movieDetail.mock.calls.length;
    const { item, stale } = await getOrFetchMediaItem("tmdb", sourceId, "movie");
    const after = upstreamImpl.movieDetail.mock.calls.length;
    expect(after).toBe(before);
    expect(stale).toBe(false);
    expect(item?.title).toBe("Seeded Hit-Fresh");
  });

  it("hit-stale: returns cached row immediately, refreshes in background", async () => {
    const tmdbId = uniqueTmdbId();
    const sourceId = String(tmdbId);
    await prisma.mediaItem.create({
      data: {
        source: "tmdb",
        sourceId,
        mediaType: "movie",
        tmdbId,
        title: "Stale Snapshot",
        freshnessUntil: new Date(Date.now() - 60_000), // already stale
        metadata: JSON.stringify({ imdb_id: "tt0000002" }),
      },
    });
    const { item, stale } = await getOrFetchMediaItem("tmdb", sourceId, "movie");
    expect(stale).toBe(true);
    expect(item?.title).toBe("Stale Snapshot");

    // Give the background refresh a few ticks to run.
    await new Promise((r) => setTimeout(r, 50));
    expect(upstreamImpl.movieDetail).toHaveBeenCalled();
  });

  it("miss: synchronously calls upstream and writes the row", async () => {
    const sourceId = uniqueSourceId();
    const tmdbId = uniqueTmdbId();
    // Patch the mock so this test gets the right title.
    upstreamImpl.movieDetail.mockImplementationOnce(async (id: number) => {
      upstreamCalls.push({ method: "movieDetail", args: [id] });
      return {
        id,
        title: `Upstream Movie ${tmdbId}`,
        original_title: `Upstream Movie ${tmdbId}`,
        overview: "from upstream",
        poster_path: `/upstream-${tmdbId}.jpg`,
        backdrop_path: null,
        release_date: "2024-01-01",
        vote_average: 7.5,
        vote_count: 100,
        popularity: 10,
        runtime: 120,
      } as any;
    });
    const { item, stale } = await getOrFetchMediaItem("tmdb", String(tmdbId), "movie");
    expect(stale).toBe(false);
    expect(item).not.toBeNull();
    expect(item?.title).toBe(`Upstream Movie ${tmdbId}`);
    expect(upstreamImpl.movieDetail).toHaveBeenCalled();

    // Row should now exist with a fresh `freshnessUntil`.
    const fromDb = await prisma.mediaItem.findUnique({
      where: { source_sourceId: { source: "tmdb", sourceId: String(tmdbId) } },
    });
    expect(fromDb).not.toBeNull();
    expect(fromDb?.freshnessUntil).not.toBeNull();
    expect(fromDb!.freshnessUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it("miss + upstream failure: returns { item: null } and writes nothing", async () => {
    const tmdbId = uniqueTmdbId();
    const sourceId = String(tmdbId);
    upstreamImpl.movieDetail.mockImplementationOnce(async () => {
      throw new Error("TMDB down");
    });
    const { item, stale } = await getOrFetchMediaItem("tmdb", sourceId, "movie");
    expect(stale).toBe(false);
    expect(item).toBeNull();

    // No row should have been persisted.
    const fromDb = await prisma.mediaItem.findUnique({
      where: { source_sourceId: { source: "tmdb", sourceId } },
    });
    expect(fromDb).toBeNull();
  });
});

// Each test gets a unique tmdbId so the (tmdbId, mediaType) unique
// constraint doesn't conflict with the seed data. We pick a range
// safely above 2 billion so widget.test.ts's random sampler (which
// tops out around 1.1 billion) can't collide with us.
let tmdbCounter = 2_000_000_000;
function uniqueTmdbId(): number {
  tmdbCounter += 1;
  return tmdbCounter;
}
