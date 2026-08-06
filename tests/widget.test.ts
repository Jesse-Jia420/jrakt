/**
 * Tests for the iOS Scriptable widget surface:
 *   - GET /api/widget/latest
 *   - getWidgetLatest (helper)
 *
 * We import the route handler directly (matching the pattern used in
 * mcp-write.test.ts) and stub `next/headers` so the test runs without a
 * live session/cookies — we synthesize the `Authorization: Bearer …`
 * header on the Request itself.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { randomBytes, createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

let authHeader = "";
vi.mock("next/headers", () => ({
  headers: () => ({
    get(name: string) {
      if (name.toLowerCase() === "authorization") return authHeader;
      return null;
    },
  }),
}));

import { GET as widgetLatest } from "@/app/api/widget/latest/route";
import { getWidgetLatest } from "@/lib/widget";

const prisma = new PrismaClient();

const DEV_USER_ID = "cmsgk82dh0000auusts6o2d45"; // dev user from seed
// We use a dedicated user per "happy path" test so the latest-row race
// is contained. The dev user is only used for the auth tests below.
let USER_ID = "";

// Two tokens — one used for the happy path, one used for the ?token=
// query-string fallback. Both are scoped to the same dev user.
let BEARER_RAW = "";
let QUERY_RAW = "";
const BEARER_PREFIX = "jkt_widget";
const QUERY_PREFIX = "jkt_widgetq";

async function createToken(raw: string, prefix: string, name: string): Promise<string> {
  const hash = createHash("sha256").update(raw).digest("hex");
  await prisma.syncToken.create({
    data: {
      userId: USER_ID,
      name,
      tokenHash: hash,
      prefix,
      scopes: "read,write,sync",
    },
  });
  return raw;
}

beforeAll(async () => {
  BEARER_RAW = await createToken(
    "jkt_test_" + randomBytes(18).toString("base64url"),
    BEARER_PREFIX,
    `widget-test-bearer-${Date.now()}`
  );
  QUERY_RAW = await createToken(
    "jkt_test_" + randomBytes(18).toString("base64url"),
    QUERY_PREFIX,
    `widget-test-query-${Date.now()}`
  );
  authHeader = `Bearer ${BEARER_RAW}`;
});

// Wipe any test-tagged progress rows between tests so they don't fight
// over which one is "the latest". Real seed/import data uses different
// (source, sourceId) tuples, so we only delete rows that point at our
// `wt-*` mediaItems.
async function clearTestProgress() {
  await prisma.bookProgress.deleteMany({
    where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "wt-" } } },
  });
  await prisma.gameProgress.deleteMany({
    where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "wt-" } } },
  });
  await prisma.mangaProgress.deleteMany({
    where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "wt-" } } },
  });
  await prisma.episodeProgress.deleteMany({
    where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "wt-" } } },
  });
  await prisma.watchHistory.deleteMany({
    where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "wt-" } } },
  });
}

afterAll(async () => {
  // Each describe block manages its own per-user data; the global
  // afterAll just disconnects the prisma client.
  await prisma.$disconnect();
});

async function call(
  handler: (req: Request) => Promise<Response>,
  init: RequestInit = {}
): Promise<{ status: number; data: any }> {
  const req = new Request("http://localhost/api/test", init);
  const res = await handler(req);
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

function uniqSourceId(label: string): string {
  return `wt-${label}-${randomBytes(4).toString("hex")}`;
}

interface SeededMediaItem {
  id: string;
  title: string;
  posterPath: string | null;
  source: string;
  year: number | null;
  tmdbId: number;
  sourceId: string;
  mediaType: "movie" | "tv" | "anime" | "manga" | "book" | "game";
}

async function seedMediaItem(label: string, opts: {
  mediaType: SeededMediaItem["mediaType"];
  source?: string;
  title?: string;
  posterPath?: string | null;
  year?: number | null;
}): Promise<SeededMediaItem> {
  const source = opts.source ?? "tmdb";
  const sourceId = uniqSourceId(label);
  // Always allocate a unique tmdbId — `(tmdbId, mediaType)` has a unique
  // constraint, so even non-TMDB sources can't collide with seeded rows
  // (which already use tmdbId=0 for some AniList/OpenLibrary items).
  const tmdbId = Math.floor(Math.random() * 1_000_000_000) + 100_000;
  const item = await prisma.mediaItem.create({
    data: {
      tmdbId,
      source,
      sourceId,
      mediaType: opts.mediaType,
      title: opts.title ?? `WT (${label}) ${sourceId.slice(-6)}`,
      posterPath: opts.posterPath ?? "/test-poster.jpg",
      year: opts.year ?? 2024,
    },
  });
  return {
    id: item.id,
    title: item.title,
    posterPath: item.posterPath,
    source: item.source,
    year: item.year,
    tmdbId: item.tmdbId,
    sourceId: item.sourceId ?? sourceId,
    mediaType: opts.mediaType,
  };
}

describe("GET /api/widget/latest — auth", () => {
  // Auth tests run against the dev user — no progress assertions.
  USER_ID = DEV_USER_ID;

  it("returns 401 when no Authorization header is set", async () => {
    const prev = authHeader;
    authHeader = "";
    const res = await call(widgetLatest);
    expect(res.status).toBe(401);
    expect(res.data.error).toBe("unauthorized");
    authHeader = prev;
  });

  it("returns 401 when an invalid token is passed via Authorization", async () => {
    const prev = authHeader;
    authHeader = "Bearer jkt_definitely_not_a_real_token";
    const res = await call(widgetLatest);
    expect(res.status).toBe(401);
    authHeader = prev;
  });

  it("accepts a token via the ?token=… query string", async () => {
    const req = new Request(
      `http://localhost/api/test?token=${encodeURIComponent(QUERY_RAW)}`
    );
    const res = await widgetLatest(req);
    expect(res.status).toBe(200);
  });

  it("rejects an unknown token from the query string", async () => {
    const prev = authHeader;
    authHeader = ""; // clear bearer so we exercise the query path
    try {
      const req = new Request(
        `http://localhost/api/test?token=jkt_unknown_xxxxxxxxxxxxxxxxxxxxx`
      );
      const res = await widgetLatest(req);
      expect(res.status).toBe(401);
    } finally {
      authHeader = prev;
    }
  });
});

describe("GET /api/widget/latest — empty history", () => {
  it("returns 200 with all-null fields when the user has no history", async () => {
    // Pick a random userId that's guaranteed to have nothing.
    // Easiest: create a fresh user + token, then call.
    const userId = `wt-empty-${randomBytes(4).toString("hex")}`;
    await prisma.user.create({
      data: { id: userId, email: `${userId}@example.test` },
    });
    const raw = "jkt_test_" + randomBytes(18).toString("base64url");
    const hash = createHash("sha256").update(raw).digest("hex");
    await prisma.syncToken.create({
      data: {
        userId,
        name: `widget-empty-${Date.now()}`,
        tokenHash: hash,
        prefix: raw.slice(0, 8),
        scopes: "read",
      },
    });

    const prev = authHeader;
    authHeader = `Bearer ${raw}`;
    try {
      const res = await call(widgetLatest);
      expect(res.status).toBe(200);
      expect(res.data.title).toBeNull();
      expect(res.data.kind).toBeNull();
      expect(res.data.posterUrl).toBeNull();
      expect(res.data.link).toBeNull();
    } finally {
      authHeader = prev;
    }

    // Cleanup
    await prisma.syncToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  });
});

describe("GET /api/widget/latest — happy path", () => {
  beforeAll(async () => {
    // Spin up an isolated user + token so the "latest" race only sees
    // rows this describe block inserts.
    USER_ID = `wt-user-${randomBytes(4).toString("hex")}`;
    await prisma.user.create({
      data: { id: USER_ID, email: `${USER_ID}@example.test` },
    });
    const raw = "jkt_test_" + randomBytes(18).toString("base64url");
    const hash = createHash("sha256").update(raw).digest("hex");
    await prisma.syncToken.create({
      data: {
        userId: USER_ID,
        name: `widget-happy-${Date.now()}`,
        tokenHash: hash,
        prefix: raw.slice(0, 8),
        scopes: "read",
      },
    });
    authHeader = `Bearer ${raw}`;
  });

  beforeEach(async () => {
    // Clear any progress rows from prior tests in this describe block —
    // every test in here is asserting it owns "the latest" row.
    await clearTestProgress();
  });

  afterAll(async () => {
    await clearTestProgress();
    await prisma.mediaItem.deleteMany({
      where: { sourceId: { startsWith: "wt-" } },
    });
    await prisma.syncToken.deleteMany({ where: { userId: USER_ID } });
    await prisma.user.delete({ where: { id: USER_ID } });
  });

  it("returns the latest movie WatchHistory row as the widget payload", async () => {
    const movie = await seedMediaItem("latest-movie", {
      mediaType: "movie",
      posterPath: "/latest-movie.jpg",
      title: "Latest Movie Title",
      year: 2024,
    });

    // Insert two rows — make the older one come first, then a more recent
    // one that should win. Use current time so we beat any pre-existing
    // history rows in the dev db.
    const now = Date.now();
    const older = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const newer = new Date(now);
    await prisma.watchHistory.create({
      data: {
        userId: USER_ID,
        mediaItemId: movie.id,
        watchedAt: older,
      },
    });
    await prisma.watchHistory.create({
      data: {
        userId: USER_ID,
        mediaItemId: movie.id,
        watchedAt: newer,
      },
    });

    const res = await call(widgetLatest);
    expect(res.status).toBe(200);
    expect(res.data.title).toBe("Latest Movie Title");
    expect(res.data.kind).toBe("movie");
    expect(res.data.year).toBe(2024);
    expect(res.data.watchedAt).toBe(newer.toISOString());
    expect(res.data.mediaItemId).toBe(movie.id);
    expect(res.data.watchedAt).toBe(newer.toISOString());
    expect(res.data.link).toBe(`/movies/${movie.tmdbId}`);
    // TMDB poster paths are expanded to fully-qualified URLs.
    expect(res.data.posterUrl).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w185\/latest-movie\.jpg$/);
  });

  it("prefers the most recent row across all six media types", async () => {
    // Seed one row per type. The book row gets the freshest timestamp so
    // it should win, regardless of what order the source tables are read
    // in. We use `Date.now()` (plus offsets) to also beat any pre-existing
    // rows in the dev db.
    const now = Date.now();
    const movie = await seedMediaItem("across-movie", { mediaType: "movie" });
    const tv = await seedMediaItem("across-tv", { mediaType: "tv" });
    const anime = await seedMediaItem("across-anime", { mediaType: "anime", source: "anilist" });
    const manga = await seedMediaItem("across-manga", { mediaType: "manga", source: "anilist" });
    const book = await seedMediaItem("across-book", {
      mediaType: "book",
      source: "openlibrary",
      posterPath: "https://covers.openlibrary.org/b/id/12345-L.jpg",
    });
    const game = await seedMediaItem("across-game", { mediaType: "game", source: "igdb" });

    await prisma.watchHistory.create({
      data: { userId: USER_ID, mediaItemId: movie.id, watchedAt: new Date(now - 6 * 60 * 60 * 1000) },
    });
    await prisma.episodeProgress.create({
      data: {
        userId: USER_ID,
        mediaItemId: tv.id,
        seasonNumber: 1,
        episodeNumber: 1,
        watchedAt: new Date(now - 5 * 60 * 60 * 1000),
      },
    });
    await prisma.episodeProgress.create({
      data: {
        userId: USER_ID,
        mediaItemId: anime.id,
        seasonNumber: 0,
        episodeNumber: 1,
        watchedAt: new Date(now - 4 * 60 * 60 * 1000),
      },
    });
    await prisma.mangaProgress.create({
      data: { userId: USER_ID, mediaItemId: manga.id, readAt: new Date(now - 3 * 60 * 60 * 1000) },
    });
    await prisma.gameProgress.create({
      data: {
        userId: USER_ID,
        mediaItemId: game.id,
        startedAt: new Date(now - 2 * 60 * 60 * 1000),
      },
    });
    await prisma.bookProgress.create({
      data: {
        userId: USER_ID,
        mediaItemId: book.id,
        finishedAt: new Date(now - 1 * 60 * 60 * 1000),
      },
    });

    const res = await call(widgetLatest);
    expect(res.status).toBe(200);
    expect(res.data.kind).toBe("book");
    expect(res.data.mediaItemId).toBe(book.id);
    // OpenLibrary covers are absolute already.
    expect(res.data.posterUrl).toMatch(/^https?:\/\//);
    expect(res.data.link).toBe(`/books/${encodeURIComponent(book.sourceId)}`);
  });

  it("passes absolute URLs through unchanged for non-TMDB sources", async () => {
    const anime = await seedMediaItem("anilist-absolute", {
      mediaType: "anime",
      source: "anilist",
      posterPath: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/123.jpg",
    });
    await prisma.episodeProgress.create({
      data: {
        userId: USER_ID,
        mediaItemId: anime.id,
        seasonNumber: 0,
        episodeNumber: 5,
        watchedAt: new Date(Date.now()),
      },
    });

    const res = await call(widgetLatest);
    expect(res.status).toBe(200);
    expect(res.data.kind).toBe("anime");
    expect(res.data.posterUrl).toBe(
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/123.jpg"
    );
    expect(res.data.link).toBe(`/anime/${anime.sourceId}`);
  });

  it("includes the user's book rating in the score field", async () => {
    const book = await seedMediaItem("scored-book", {
      mediaType: "book",
      source: "openlibrary",
    });
    await prisma.bookProgress.create({
      data: {
        userId: USER_ID,
        mediaItemId: book.id,
        finishedAt: new Date(Date.now()),
        rating: 8,
      },
    });

    const res = await call(widgetLatest);
    expect(res.status).toBe(200);
    expect(res.data.kind).toBe("book");
    expect(res.data.score).toBe(8);
  });
});

describe("getWidgetLatest helper", () => {
  USER_ID = DEV_USER_ID;

  it("returns the EMPTY_WIDGET shape when there's no history", async () => {
    const userId = `wt-helper-${randomBytes(4).toString("hex")}`;
    await prisma.user.create({
      data: { id: userId, email: `${userId}@example.test` },
    });
    try {
      const result = await getWidgetLatest(userId);
      expect(result.title).toBeNull();
      expect(result.kind).toBeNull();
      expect(result.year).toBeNull();
      expect(result.posterUrl).toBeNull();
      expect(result.watchedAt).toBeNull();
      expect(result.score).toBeNull();
      expect(result.mediaItemId).toBeNull();
      expect(result.link).toBeNull();
    } finally {
      await prisma.user.delete({ where: { id: userId } });
    }
  });
});
