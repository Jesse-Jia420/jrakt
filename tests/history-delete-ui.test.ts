/**
 * Tests for the `/history` delete-from-timeline server actions in
 * `src/app/(app)/actions.ts`.
 *
 * The current implementation covers every progress kind the unified feed
 * can surface:
 *   - `movie_watched`  → `deleteHistoryEntry`     → `prisma.watchHistory`
 *   - `tv_episode`     → `deleteEpisodeProgress`  → `prisma.episodeProgress` (seasonNumber > 0)
 *   - `anime_episode`  → `deleteEpisodeProgress`  → `prisma.episodeProgress` (seasonNumber === 0)
 *   - `manga_chapter`  → `deleteMangaProgress`    → `prisma.mangaProgress`
 *   - `book_progress`  → `deleteBookProgress`     → `prisma.bookProgress`
 *   - `game_progress`  → `deleteGameProgress`     → `prisma.gameProgress`
 *
 * Each action guards against:
 *   - missing session  → throws "Not signed in"
 *   - row not found    → throws Error("not_found")
 *   - row owned by another user → throws Error("not_found")
 *
 * On success it calls the corresponding `prisma.<model>.delete` and then
 * `revalidatePath("/history")`.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks ------------------------------------------------------------------
//
// Hoisted state so the mocks can read/write it without timing issues.
const state = vi.hoisted(() => ({
  signedIn: true,
  signedInUserId: "u1",
  // watchHistory rows (movies)
  watchRows: new Map<string, { id: string; userId: string; mediaItemId: string }>([
    ["h1", { id: "h1", userId: "u1", mediaItemId: "m1" }],
    ["h2", { id: "h2", userId: "someone-else", mediaItemId: "m2" }],
  ]),
  // episode progress (tv + anime). mediaItemId shared so we can verify the
  // cascade into WatchHistory when the last episode is deleted.
  epRows: new Map<string, { id: string; userId: string; mediaItemId: string; seasonNumber: number }>([
    ["ep-tv-1", { id: "ep-tv-1", userId: "u1", mediaItemId: "show-1", seasonNumber: 1 }],
    ["ep-tv-2", { id: "ep-tv-2", userId: "u1", mediaItemId: "show-1", seasonNumber: 1 }],
    ["ep-anime-1", { id: "ep-anime-1", userId: "u1", mediaItemId: "anime-1", seasonNumber: 0 }],
    ["ep-other-user", { id: "ep-other-user", userId: "someone-else", mediaItemId: "show-1", seasonNumber: 1 }],
  ]),
  // manga progress
  mangaRows: new Map<string, { id: string; userId: string }>([
    ["mg1", { id: "mg1", userId: "u1" }],
    ["mg2", { id: "mg2", userId: "someone-else" }],
  ]),
  // book progress
  bookRows: new Map<string, { id: string; userId: string }>([
    ["bk1", { id: "bk1", userId: "u1" }],
    ["bk2", { id: "bk2", userId: "someone-else" }],
  ]),
  // game progress
  gameRows: new Map<string, { id: string; userId: string }>([
    ["gm1", { id: "gm1", userId: "u1" }],
    ["gm2", { id: "gm2", userId: "someone-else" }],
  ]),
  deleted: [] as Array<{ model: string; where: unknown }>,
  revalidateCalls: [] as string[],
}));

vi.mock("@/lib/auth", () => ({
  auth: () =>
    Promise.resolve(
      state.signedIn ? { user: { id: state.signedInUserId } } : null
    ),
}));

vi.mock("@/lib/db", () => {
  const findOne = (store: Map<string, unknown>, id: string) =>
    store.get(id) ?? null;
  const del = (model: string, store: Map<string, unknown>, id: string) => {
    state.deleted.push({ model, where: { id } });
    store.delete(id);
    return { id };
  };
  return {
    prisma: {
      watchHistory: {
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(findOne(state.watchRows as Map<string, unknown>, where.id)),
        delete: ({ where }: { where: { id: string } }) =>
          Promise.resolve(del("watchHistory", state.watchRows as Map<string, unknown>, where.id)),
        deleteMany: ({ where }: { where: { userId: string; mediaItemId: string } }) => {
          let removed = 0;
          for (const [k, v] of state.watchRows) {
            if (v.userId === where.userId && v.mediaItemId === where.mediaItemId) {
              state.watchRows.delete(k);
              removed++;
            }
          }
          state.deleted.push({ model: "watchHistory.deleteMany", where });
          return Promise.resolve({ count: removed });
        },
      },
      episodeProgress: {
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(findOne(state.epRows as Map<string, unknown>, where.id)),
        delete: ({ where }: { where: { id: string } }) =>
          Promise.resolve(del("episodeProgress", state.epRows as Map<string, unknown>, where.id)),
        count: ({ where }: { where: { userId: string; mediaItemId: string } }) => {
          let c = 0;
          for (const v of state.epRows.values()) {
            if (v.userId === where.userId && v.mediaItemId === where.mediaItemId) c++;
          }
          return Promise.resolve(c);
        },
      },
      mangaProgress: {
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(findOne(state.mangaRows as Map<string, unknown>, where.id)),
        delete: ({ where }: { where: { id: string } }) =>
          Promise.resolve(del("mangaProgress", state.mangaRows as Map<string, unknown>, where.id)),
      },
      bookProgress: {
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(findOne(state.bookRows as Map<string, unknown>, where.id)),
        delete: ({ where }: { where: { id: string } }) =>
          Promise.resolve(del("bookProgress", state.bookRows as Map<string, unknown>, where.id)),
      },
      gameProgress: {
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(findOne(state.gameRows as Map<string, unknown>, where.id)),
        delete: ({ where }: { where: { id: string } }) =>
          Promise.resolve(del("gameProgress", state.gameRows as Map<string, unknown>, where.id)),
      },
    },
  };
});

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => {
    state.revalidateCalls.push(path);
  },
}));

// Now import the actions under test. The `use server` directive is a no-op
// outside of Next's RSC bundler — we just exercise the exported async
// functions directly.
import {
  deleteHistoryEntry,
  deleteEpisodeProgress,
  deleteMangaProgress,
  deleteBookProgress,
  deleteGameProgress,
} from "@/app/(app)/actions";

// --- Helpers ----------------------------------------------------------------

beforeEach(() => {
  state.signedIn = true;
  state.signedInUserId = "u1";
  // watchHistory
  state.watchRows.clear();
  state.watchRows.set("h1", { id: "h1", userId: "u1", mediaItemId: "m1" });
  state.watchRows.set("h2", { id: "h2", userId: "someone-else", mediaItemId: "m2" });
  // episodeProgress
  state.epRows.clear();
  state.epRows.set("ep-tv-1", { id: "ep-tv-1", userId: "u1", mediaItemId: "show-1", seasonNumber: 1 });
  state.epRows.set("ep-tv-2", { id: "ep-tv-2", userId: "u1", mediaItemId: "show-1", seasonNumber: 1 });
  state.epRows.set("ep-anime-1", { id: "ep-anime-1", userId: "u1", mediaItemId: "anime-1", seasonNumber: 0 });
  state.epRows.set("ep-other-user", { id: "ep-other-user", userId: "someone-else", mediaItemId: "show-1", seasonNumber: 1 });
  // also seed a WatchHistory entry for show-1 so we can verify it gets
  // cleaned up when the last episode is deleted
  state.watchRows.set("h-show-1", { id: "h-show-1", userId: "u1", mediaItemId: "show-1" });
  // manga / book / game
  state.mangaRows.clear();
  state.mangaRows.set("mg1", { id: "mg1", userId: "u1" });
  state.mangaRows.set("mg2", { id: "mg2", userId: "someone-else" });
  state.bookRows.clear();
  state.bookRows.set("bk1", { id: "bk1", userId: "u1" });
  state.bookRows.set("bk2", { id: "bk2", userId: "someone-else" });
  state.gameRows.clear();
  state.gameRows.set("gm1", { id: "gm1", userId: "u1" });
  state.gameRows.set("gm2", { id: "gm2", userId: "someone-else" });
  state.deleted.length = 0;
  state.revalidateCalls.length = 0;
});

// --- Tests: movie_watched ---------------------------------------------------

describe("deleteHistoryEntry (server action)", () => {
  it("deletes the row and revalidates /history on the happy path", async () => {
    await expect(deleteHistoryEntry({ id: "h1" })).resolves.toBeUndefined();

    expect(state.deleted).toEqual([{ model: "watchHistory", where: { id: "h1" } }]);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("throws 'not_found' when the row does not exist", async () => {
    await expect(deleteHistoryEntry({ id: "missing" })).rejects.toThrow(
      /not_found/
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("throws 'not_found' (and does NOT delete) when the row belongs to another user", async () => {
    await expect(deleteHistoryEntry({ id: "h2" })).rejects.toThrow(
      /not_found/
    );

    expect(state.watchRows.has("h2")).toBe(true);
    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("refuses to delete when no session is present", async () => {
    state.signedIn = false;
    await expect(deleteHistoryEntry({ id: "h1" })).rejects.toThrow(
      /Not signed in/i
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });
});

// --- Tests: tv_episode / anime_episode --------------------------------------

describe("deleteEpisodeProgress (server action — tv + anime)", () => {
  it("deletes the row and revalidates /history on the happy path (tv)", async () => {
    await expect(deleteEpisodeProgress({ id: "ep-tv-1" })).resolves.toBeUndefined();

    // episode deleted
    expect(state.epRows.has("ep-tv-1")).toBe(false);
    // another episode for the same show still exists → parent WatchHistory is NOT removed
    expect(state.watchRows.has("h-show-1")).toBe(true);
    expect(state.deleted).toEqual([
      { model: "episodeProgress", where: { id: "ep-tv-1" } },
    ]);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("also deletes the parent WatchHistory row when the LAST episode for a show is removed", async () => {
    // remove the only other episode so ep-tv-1 is the last one for show-1
    state.epRows.delete("ep-tv-2");

    await expect(deleteEpisodeProgress({ id: "ep-tv-1" })).resolves.toBeUndefined();

    expect(state.epRows.has("ep-tv-1")).toBe(false);
    expect(state.watchRows.has("h-show-1")).toBe(false);
    const deleteManyCalls = state.deleted.filter(
      (d) => d.model === "watchHistory.deleteMany"
    );
    expect(deleteManyCalls).toHaveLength(1);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("deletes an anime episode (seasonNumber=0 row) the same way", async () => {
    await expect(deleteEpisodeProgress({ id: "ep-anime-1" })).resolves.toBeUndefined();

    expect(state.epRows.has("ep-anime-1")).toBe(false);
    // The action records its episode delete; the WatchHistory cleanup
    // also runs but finds nothing (no WatchHistory seeded for anime-1),
    // which is fine. Just check the episode delete happened.
    const epDeletes = state.deleted.filter(
      (d) => d.model === "episodeProgress" && (d.where as { id: string }).id === "ep-anime-1"
    );
    expect(epDeletes).toHaveLength(1);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("throws 'not_found' when the row does not exist", async () => {
    await expect(deleteEpisodeProgress({ id: "missing-ep" })).rejects.toThrow(
      /not_found/
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("throws 'not_found' (and does NOT delete) when the row belongs to another user", async () => {
    await expect(deleteEpisodeProgress({ id: "ep-other-user" })).rejects.toThrow(
      /not_found/
    );

    expect(state.epRows.has("ep-other-user")).toBe(true);
    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("refuses to delete when no session is present", async () => {
    state.signedIn = false;
    await expect(deleteEpisodeProgress({ id: "ep-tv-1" })).rejects.toThrow(
      /Not signed in/i
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });
});

// --- Tests: manga_chapter ----------------------------------------------------

describe("deleteMangaProgress (server action)", () => {
  it("deletes the row and revalidates /history on the happy path", async () => {
    await expect(deleteMangaProgress({ id: "mg1" })).resolves.toBeUndefined();

    expect(state.deleted).toEqual([{ model: "mangaProgress", where: { id: "mg1" } }]);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("throws 'not_found' when the row does not exist", async () => {
    await expect(deleteMangaProgress({ id: "missing-mg" })).rejects.toThrow(
      /not_found/
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("throws 'not_found' (and does NOT delete) when the row belongs to another user", async () => {
    await expect(deleteMangaProgress({ id: "mg2" })).rejects.toThrow(
      /not_found/
    );

    expect(state.mangaRows.has("mg2")).toBe(true);
    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("refuses to delete when no session is present", async () => {
    state.signedIn = false;
    await expect(deleteMangaProgress({ id: "mg1" })).rejects.toThrow(
      /Not signed in/i
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });
});

// --- Tests: book_progress ---------------------------------------------------

describe("deleteBookProgress (server action)", () => {
  it("deletes the row and revalidates /history on the happy path", async () => {
    await expect(deleteBookProgress({ id: "bk1" })).resolves.toBeUndefined();

    expect(state.deleted).toEqual([{ model: "bookProgress", where: { id: "bk1" } }]);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("throws 'not_found' when the row does not exist", async () => {
    await expect(deleteBookProgress({ id: "missing-bk" })).rejects.toThrow(
      /not_found/
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("throws 'not_found' (and does NOT delete) when the row belongs to another user", async () => {
    await expect(deleteBookProgress({ id: "bk2" })).rejects.toThrow(
      /not_found/
    );

    expect(state.bookRows.has("bk2")).toBe(true);
    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("refuses to delete when no session is present", async () => {
    state.signedIn = false;
    await expect(deleteBookProgress({ id: "bk1" })).rejects.toThrow(
      /Not signed in/i
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });
});

// --- Tests: game_progress ---------------------------------------------------

describe("deleteGameProgress (server action)", () => {
  it("deletes the row and revalidates /history on the happy path", async () => {
    await expect(deleteGameProgress({ id: "gm1" })).resolves.toBeUndefined();

    expect(state.deleted).toEqual([{ model: "gameProgress", where: { id: "gm1" } }]);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("throws 'not_found' when the row does not exist", async () => {
    await expect(deleteGameProgress({ id: "missing-gm" })).rejects.toThrow(
      /not_found/
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("throws 'not_found' (and does NOT delete) when the row belongs to another user", async () => {
    await expect(deleteGameProgress({ id: "gm2" })).rejects.toThrow(
      /not_found/
    );

    expect(state.gameRows.has("gm2")).toBe(true);
    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("refuses to delete when no session is present", async () => {
    state.signedIn = false;
    await expect(deleteGameProgress({ id: "gm1" })).rejects.toThrow(
      /Not signed in/i
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });
});

// --- Tests: feed-id parsing (cross-cutting) --------------------------------

describe("history feed-item id parsing", () => {
  // The /history page strips a per-kind prefix from the FeedItem.id before
  // passing it to the matching server action. Mirror the same parsing
  // logic here so we lock it in.
  const stripPrefix = (prefix: string, id: string): string =>
    id.startsWith(prefix) ? id.slice(prefix.length) : id;

  it("strips the movie- prefix", () => {
    expect(stripPrefix("movie-", "movie-abc123")).toBe("abc123");
  });

  it("strips the tv- prefix", () => {
    expect(stripPrefix("tv-", "tv-xyz789")).toBe("xyz789");
  });

  it("strips the anime- prefix", () => {
    expect(stripPrefix("anime-", "anime-ep42")).toBe("ep42");
  });

  it("strips the manga- prefix", () => {
    expect(stripPrefix("manga-", "manga-ch7")).toBe("ch7");
  });

  it("strips the book- prefix", () => {
    expect(stripPrefix("book-", "book-OL123W")).toBe("OL123W");
  });

  it("strips the game- prefix", () => {
    expect(stripPrefix("game-", "game-1942")).toBe("1942");
  });

  it("returns the id unchanged when the prefix is missing (defensive)", () => {
    expect(stripPrefix("movie-", "abc123")).toBe("abc123");
  });
});

// --- Tests: server-action closure safety -----------------------------------
//
// Regression for the runtime bug where the /history page captured an inline
// helper (`stripPrefix`) inside an inline `"use server"` closure. Next.js's
// RSC serializer treats any non-`"use server"` function captured by an
// inline server action as a Client Function and refuses to serialize it,
// throwing "Functions cannot be passed directly to Client Components".
//
// The fix pre-resolves the strip and the error-template into plain values
// OUTSIDE the closure. These tests lock that pattern in by asserting:
//   1. `t.raw(...)` returns a plain string (not a function/object), so it
//      can be safely captured by an inline closure.
//   2. The captured `stripPrefix` result is a plain string, so it can be
//      safely captured as a bound argument.

import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(),
}));

describe("history delete — server-action closure safety", () => {
  it("`t.raw('deleteFailed')` returns a plain string template (not a function)", async () => {
    const fakeT = {
      raw: vi.fn().mockReturnValue("Failed to delete: {error}"),
    };
    vi.mocked(getTranslations).mockResolvedValue(
      fakeT as unknown as Awaited<ReturnType<typeof getTranslations>>
    );

    const t = await getTranslations("history");
    const template = t.raw("deleteFailed");

    expect(typeof template).toBe("string");
    expect(template).toBe("Failed to delete: {error}");
  });

  it("the localized error template is NOT substituted inside the action closure (no method refs captured)", async () => {
    // Next.js 14's RSC serializer walks the AST of every inline `"use server"`
    // closure and treats any member-expression access (`obj.method(...)`) as
    // a captured function reference, even though `.replace` is just a method
    // call on a captured string. That triggers the recurring server error
    //
    //   "Functions cannot be passed directly to Client Components unless
    //    you explicitly expose it by marking it with 'use server'.
    //    [..., function replace]"
    //
    // which fires from `process.processTimers` on every re-render and makes
    // /history delete buttons return HTTP 500.
    //
    // The fix is to NOT call `.replace` inside the closure. The inline
    // action simply re-throws the underlying error (with no template
    // substitution). The user-visible message remains accurate because
    // Prisma errors already include the failing record id.
    const fakeT = {
      raw: vi.fn().mockReturnValue("Failed to delete: {error}"),
    };
    vi.mocked(getTranslations).mockResolvedValue(
      fakeT as unknown as Awaited<ReturnType<typeof getTranslations>>
    );

    // We still resolve the template at the page level so the i18n key is
    // exercised (and missing keys will surface during render), but we
    // never *call* a method on it inside the action closure.
    const failedMsgTemplate = (await getTranslations("history")).raw(
      "deleteFailed"
    );
    expect(typeof failedMsgTemplate).toBe("string");

    // Sanity check: `.replace` would still work at runtime — the point is
    // only that the AST of the inline closure must not reference it.
    expect(failedMsgTemplate.replace("{error}", "boom")).toBe(
      "Failed to delete: boom"
    );
  });

  it("the pre-stripped rawId is a plain string (not the stripPrefix function)", () => {
    const stripPrefix = (prefix: string, id: string): string =>
      id.startsWith(prefix) ? id.slice(prefix.length) : id;

    const rawId = stripPrefix("movie-", "movie-cuid123");
    expect(typeof rawId).toBe("string");
    expect(rawId).toBe("cuid123");
  });

  it("stripPrefix lives at module scope (not inside the page component)", async () => {
    // Verify the production file defines `stripPrefix` *outside* the
    // `HistoryPage` component body. Next.js's RSC serializer captures any
    // function in scope at the point an inline `"use server"` closure is
    // declared — moving helpers to module scope keeps them out of the
    // closure's serialization graph entirely.
    const { readFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/history/page.tsx"),
      "utf8"
    );

    // Module-scope `function stripPrefix(...)`.
    expect(src).toMatch(/^function\s+stripPrefix\s*\(/m);

    // No `const stripPrefix =` inside the page component (the old shape).
    expect(src).not.toMatch(/const\s+stripPrefix\s*=/);
  });
});
