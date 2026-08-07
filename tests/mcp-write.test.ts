/**
 * Tests for the jrakt MCP write surface — route handlers.
 *
 * These tests import the route handler functions directly and invoke
 * them with a synthetic `Request`. That sidesteps the need to run a
 * full `next build` for tests (the build is currently broken by an
 * unrelated in-progress change to src/app/(app)/lists/actions.ts).
 *
 * We also stub `next/headers` for `authenticateSyncRequest` so the
 * tests run without a live session/cookies — they synthesize the
 * "Authorization: Bearer …" header on the Request itself.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomBytes, createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

// Stub next/headers BEFORE importing route modules so authenticateSyncRequest
// can read our injected header.
let authHeader = "";
vi.mock("next/headers", () => ({
  headers: () => ({
    get(name: string) {
      if (name.toLowerCase() === "authorization") return authHeader;
      return null;
    },
  }),
}));

// The routes imported below now pull in @/lib/cache/media-item-cache (the
// local-first dispatcher), which in turn imports the per-kind cache writers
// in src/app/(app)/{anime,manga,books,games}/actions.ts — those files import
// @/lib/auth (next-auth). Under vitest's ESM resolution the
// `next-auth → next/server` chain can't resolve `next/server` without a
// `.js` extension, so the entire test suite fails to load. The same
// workaround is already used in tests/media-item-cache.test.ts: stub out
// @/lib/auth so the dispatcher chain stops at the auth boundary. None of
// the routes exercised here read session state — they use
// `authenticateSyncRequest` (sync tokens), which is mocked separately
// above via `next/headers`.
vi.mock("@/lib/auth", () => ({
  auth: async () => null,
}));

// Now import the handlers.
import { POST as deleteHistory } from "@/app/api/sync/history/delete/route";
import { POST as dedupeHistory } from "@/app/api/sync/history/dedupe/route";
import { POST as markWatched } from "@/app/api/sync/history/mark-watched/route";
import { POST as upsertRating } from "@/app/api/sync/ratings/upsert/route";
import { POST as addToWatchlist } from "@/app/api/sync/watchlist/add/route";
import { POST as removeFromWatchlist } from "@/app/api/sync/watchlist/remove/route";
import { POST as createList } from "@/app/api/sync/lists/create/route";
import { POST as addToList } from "@/app/api/sync/lists/[id]/add/route";
import { POST as removeFromList } from "@/app/api/sync/lists/[id]/remove/route";

const prisma = new PrismaClient();

const USER_ID = "cmsgk82dh0000auusts6o2d45"; // dev user from seed
let TOKEN = "";

beforeAll(async () => {
  const raw = "jkt_test_" + randomBytes(18).toString("base64url");
  const hash = createHash("sha256").update(raw).digest("hex");
  const prefix = raw.slice(0, 8);
  await prisma.syncToken.create({
    data: { userId: USER_ID, name: `mcp-write-test-${Date.now()}`, tokenHash: hash, prefix, scopes: "read,write,sync" },
  });
  TOKEN = raw;
  authHeader = `Bearer ${TOKEN}`;
});

afterAll(async () => {
  await prisma.rating.deleteMany({ where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "mcpw-" } } } });
  await prisma.watchHistory.deleteMany({
    where: { userId: USER_ID, mediaItem: { sourceId: { startsWith: "mcpw-" } } },
  });
  await prisma.listEntry.deleteMany({
    where: {
      customList: {
        userId: USER_ID,
        OR: [
          { name: { startsWith: "mcpw-" } },
          { name: { in: ["Movies: Watchlist", "TV: Watchlist", "Anime: Default list", "Manga: Default list", "Books: Default list", "Games: Default list"] } },
        ],
      },
      mediaItem: { sourceId: { startsWith: "mcpw-" } },
    },
  });
  await prisma.customList.deleteMany({
    where: {
      userId: USER_ID,
      name: { startsWith: "mcpw-" },
    },
  });
  await prisma.mediaItem.deleteMany({ where: { sourceId: { startsWith: "mcpw-" } } });
  await prisma.syncToken.deleteMany({ where: { userId: USER_ID, name: { startsWith: "mcp-write-test-" } } });
  await prisma.$disconnect();
});

async function call<T>(handler: (req: Request, ctx?: unknown) => Promise<Response>, body: unknown): Promise<{ status: number; data: T }> {
  const req = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await handler(req);
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data: data as T };
}

function uniqTmdbId(): number {
  // Random TMDB-style integer id (TMDB ids are ≤ 9 digits).
  return Math.floor(Math.random() * 1_000_000_000);
}

function uniqSourceId(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

describe("MCP write surface — history/dedupe", () => {
  it("dryRun reports duplicates without deleting", async () => {
    const tmdbId = uniqTmdbId();
    const sourceId = String(tmdbId);
    const media = await prisma.mediaItem.create({
      data: {
        tmdbId,
        source: "tmdb",
        sourceId,
        mediaType: "movie",
        title: `MCPW test (${tmdbId})`,
      },
    });
    const ts = new Date("2026-04-01T20:00:00.000Z");
    for (let i = 0; i < 3; i++) {
      await prisma.watchHistory.create({ data: { userId: USER_ID, mediaItemId: media.id, watchedAt: ts } });
    }

    const dry = await call<{ removed: number; kept: number; dryRun: boolean; fuzzyWindowMinutes: number }>(
      dedupeHistory,
      { dryRun: true }
    );
    expect(dry.status).toBe(200);
    expect(dry.data.dryRun).toBe(true);
    expect(dry.data.removed).toBeGreaterThanOrEqual(2);
    expect(dry.data.fuzzyWindowMinutes).toBe(0);

    const after = await prisma.watchHistory.count({ where: { userId: USER_ID, mediaItemId: media.id } });
    expect(after).toBe(3);
  });

  it("commits deletion when dryRun=false", async () => {
    const tmdbId = uniqTmdbId();
    const sourceId = String(tmdbId);
    const media = await prisma.mediaItem.create({
      data: {
        tmdbId,
        source: "tmdb",
        sourceId,
        mediaType: "movie",
        title: `MCPW test (${tmdbId})`,
      },
    });
    const ts = new Date("2026-04-02T20:00:00.000Z");
    for (let i = 0; i < 4; i++) {
      await prisma.watchHistory.create({ data: { userId: USER_ID, mediaItemId: media.id, watchedAt: ts } });
    }

    const committed = await call<{ removed: number; kept: number; dryRun: boolean }>(
      dedupeHistory,
      { dryRun: false }
    );
    expect(committed.status).toBe(200);
    expect(committed.data.dryRun).toBe(false);

    const after = await prisma.watchHistory.count({ where: { userId: USER_ID, mediaItemId: media.id } });
    expect(after).toBe(1);
  });

  it("fuzzyWindowMinutes collapses near-duplicate timestamps", async () => {
    const tmdbId = uniqTmdbId();
    const sourceId = String(tmdbId);
    const media = await prisma.mediaItem.create({
      data: {
        tmdbId,
        source: "tmdb",
        sourceId,
        mediaType: "tv",
        title: `MCPW fuzzy test (${tmdbId})`,
      },
    });
    const base = new Date("2026-04-03T20:00:00.000Z").getTime();
    for (let i = 0; i < 4; i++) {
      await prisma.watchHistory.create({
        data: {
          userId: USER_ID,
          mediaItemId: media.id,
          watchedAt: new Date(base + i * 3 * 60_000),
        },
      });
    }

    const fuzzy = await call<{ removed: number; kept: number }>(dedupeHistory, {
      dryRun: true,
      fuzzyWindowMinutes: 5,
    });
    expect(fuzzy.status).toBe(200);

    const after = await prisma.watchHistory.count({ where: { userId: USER_ID, mediaItemId: media.id } });
    expect(after).toBe(4); // dryRun — unchanged
    expect(fuzzy.data.removed).toBeGreaterThanOrEqual(3);
  });
});

describe("MCP write surface — ratings/upsert", () => {
  it("creates a rating on a fresh mediaItem, then updates it", async () => {
    const sourceId = String(uniqTmdbId());
    const first = await call<{ ratingId: string; score: number; mediaItemId: string }>(upsertRating, {
      source: "tmdb",
      sourceId,
      mediaType: "movie",
      score: 7,
    });
    expect(first.status).toBe(200);
    expect(first.data.score).toBe(7);

    const second = await call<{ ratingId: string; score: number }>(upsertRating, {
      source: "tmdb",
      sourceId,
      mediaType: "movie",
      score: 9,
    });
    expect(second.status).toBe(200);
    expect(second.data.ratingId).toBe(first.data.ratingId);
    expect(second.data.score).toBe(9);

    const media = await prisma.mediaItem.findUnique({ where: { source_sourceId: { source: "tmdb", sourceId } } });
    expect(media).not.toBeNull();
    const rating = await prisma.rating.findFirst({
      where: { userId: USER_ID, mediaItemId: media!.id },
    });
    expect(rating?.score).toBe(9);
  });

  it("rejects source/mediaType mismatch", async () => {
    const r = await call<{ error: string }>(upsertRating, {
      source: "openlibrary",
      sourceId: uniqSourceId("mcpw"),
      mediaType: "movie",
      score: 8,
    });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe("source_mediaType_mismatch");
  });
});

describe("MCP write surface — history/mark-watched", () => {
  it("creates a WatchHistory row, lazily upserting the MediaItem", async () => {
    const sourceId = String(uniqTmdbId());
    const res = await call<{ ok: boolean; historyId: string; mediaItemId: string }>(markWatched, {
      source: "tmdb",
      sourceId,
      mediaType: "movie",
    });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);

    const media = await prisma.mediaItem.findUnique({
      where: { source_sourceId: { source: "tmdb", sourceId } },
    });
    expect(media).not.toBeNull();

    const row = await prisma.watchHistory.findUnique({ where: { id: res.data.historyId } });
    expect(row?.userId).toBe(USER_ID);
    expect(row?.mediaItemId).toBe(media!.id);
    expect(row?.status).toBe("completed");
  });

  it("rejects non-movie/non-tv with a hint", async () => {
    const r = await call<{ error: string }>(markWatched, {
      source: "anilist",
      sourceId: String(uniqTmdbId()),
      mediaType: "anime",
    });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe("unsupported_media_type");
  });
});

describe("MCP write surface — watchlist routes through default list helper", () => {
  it("add → remove creates and tears down a ListEntry on the user's default list", async () => {
    const sourceId = String(uniqTmdbId());

    // Seed the default list explicitly. The route uses
    // addMediaItemToDefaultList which itself calls ensureDefaultList, so
    // this is belt-and-suspenders.
    await prisma.customList.upsert({
      where: { userId_name: { userId: USER_ID, name: "Movies: Watchlist" } },
      create: { userId: USER_ID, name: "Movies: Watchlist", isPublic: false, isDefault: true },
      update: { isDefault: true },
    });

    const add = await call<{ ok: boolean; listEntryId: string; mediaItemId: string }>(
      addToWatchlist,
      { source: "tmdb", sourceId, mediaType: "movie" }
    );
    expect(add.status).toBe(200);
    expect(add.data.ok).toBe(true);

    const entry = await prisma.listEntry.findUnique({ where: { id: add.data.listEntryId } });
    expect(entry).not.toBeNull();
    const list = await prisma.customList.findUnique({ where: { id: entry!.customListId } });
    expect(list?.name).toBe("Movies: Watchlist");
    expect(list?.isDefault).toBe(true);

    const remove = await call<{ ok: boolean; removed: number }>(removeFromWatchlist, {
      source: "tmdb",
      sourceId,
      mediaType: "movie",
    });
    expect(remove.status).toBe(200);
    expect(remove.data.removed).toBe(1);
  });
});

describe("MCP write surface — lists/create + lists/[id]/add + /remove", () => {
  it("creates a list, adds an item, removes it", async () => {
    const listName = uniqSourceId("mcpw-list");

    const created = await call<{ ok: boolean; listId: string; name: string }>(createList, {
      name: listName,
      mediaType: "movie",
    });
    expect(created.status).toBe(200);
    expect(created.data.ok).toBe(true);
    expect(created.data.name).toBe(listName);

    const sourceId = String(uniqTmdbId());
    const addReq = new Request("http://localhost/api/sync/lists/" + created.data.listId + "/add", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: "tmdb", sourceId, mediaType: "movie" }),
    });
    const addedRes = await addToList(addReq, { params: { id: created.data.listId } });
    expect(addedRes.status).toBe(200);
    const addedData = (await addedRes.json()) as { ok: boolean; listEntryId: string };
    expect(addedData.ok).toBe(true);

    const removedRes = await removeFromList(
      new Request("http://localhost/api/sync/lists/" + created.data.listId + "/remove", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "tmdb", sourceId, mediaType: "movie" }),
      }),
      { params: { id: created.data.listId } }
    );
    expect(removedRes.status).toBe(200);
    const removedData = (await removedRes.json()) as { ok: boolean; removed: number };
    expect(removedData.removed).toBe(1);
  });

  it("create_list rejects duplicate name with 409", async () => {
    const listName = uniqSourceId("mcpw-dup");
    const first = await call<{ ok: boolean; listId: string }>(createList, {
      name: listName,
      mediaType: "tv",
    });
    expect(first.status).toBe(200);

    const second = await call<{ error: string }>(createList, {
      name: listName,
      mediaType: "tv",
    });
    expect(second.status).toBe(409);
    expect(second.data.error).toBe("name_conflict");
  });
});

describe("MCP write surface — history/delete", () => {
  it("deletes an existing history row owned by the user", async () => {
    const tmdbId = uniqTmdbId();
    const sourceId = String(tmdbId);
    const media = await prisma.mediaItem.create({
      data: {
        tmdbId,
        source: "tmdb",
        sourceId,
        mediaType: "movie",
        title: `MCPW delete test (${tmdbId})`,
      },
    });
    const row = await prisma.watchHistory.create({
      data: {
        userId: USER_ID,
        mediaItemId: media.id,
        watchedAt: new Date("2026-04-04T20:00:00.000Z"),
      },
    });

    const res = await call<{ ok: boolean; deleted: number; id: string }>(deleteHistory, { id: row.id });
    expect(res.status).toBe(200);
    expect(res.data.ok).toBe(true);
    expect(res.data.id).toBe(row.id);

    const after = await prisma.watchHistory.findUnique({ where: { id: row.id } });
    expect(after).toBeNull();
  });

  it("returns 404 for an unknown id", async () => {
    const res = await call<{ error: string }>(deleteHistory, { id: "does-not-exist" });
    expect(res.status).toBe(404);
    expect(res.data.error).toBe("not_found");
  });
});
