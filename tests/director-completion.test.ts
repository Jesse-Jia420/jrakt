import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit tests for getDirectorCompletions().
 *
 * We mock the Prisma client + TMDB helpers, then drive a small
 * fixture through the function and assert:
 *   - the watched/unwatched split is correct
 *   - rows are sorted by completion %
 *   - rows with fewer than 2 watched are filtered out
 *   - the percent rounding is correct
 */

const state = vi.hoisted(() => ({
  // mediaItem rows indexed by cuid
  mediaItems: [] as Array<{ id: string; tmdbId: number; mediaType: string; title: string }>,
  // watchHistory rows for the active user
  history: [] as Array<{ userId: string; mediaItemId: string }>,
  activeUserId: "u1",
  tmdbCalls: 0,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    watchHistory: {
      findMany: async ({ where }: { where: { userId: string } }) => {
        return state.history
          .filter((h) => h.userId === where.userId)
          .map((h) => ({
            userId: h.userId,
            mediaItem: state.mediaItems.find((m) => m.id === h.mediaItemId) ?? null,
          }));
      },
    },
  },
}));

const movieCreditsMock = vi.fn();
const personMovieCreditsMock = vi.fn();
const personMock = vi.fn();
vi.mock("@/lib/tmdb", () => ({
  tmdb: {
    movieCredits: (...args: any[]) => {
      state.tmdbCalls++;
      return movieCreditsMock(...args);
    },
    personMovieCredits: (...args: any[]) => {
      state.tmdbCalls++;
      return personMovieCreditsMock(...args);
    },
    person: (...args: any[]) => {
      state.tmdbCalls++;
      return personMock(...args);
    },
  },
}));
vi.mock("@/lib/utils", () => ({
  tmdbImage: (p: string | null) => (p ? `https://img/${p}` : null),
}));

import { getDirectorCompletions } from "@/lib/director-completion";

function setHistory(userId: string, items: typeof state.mediaItems, historyIds: string[]) {
  state.activeUserId = userId;
  state.mediaItems = items;
  state.history = historyIds.map((mid) => ({ userId, mediaItemId: mid }));
}

describe("getDirectorCompletions", () => {
  beforeEach(() => {
    movieCreditsMock.mockReset();
    personMovieCreditsMock.mockReset();
    personMock.mockReset();
    state.mediaItems = [];
    state.history = [];
    state.tmdbCalls = 0;
    // Default: every director has a name + profile.
    personMock.mockImplementation(async (id: number) => ({
      id,
      name: `Director ${id}`,
      profile_path: null,
    }));
  });

  it("returns empty when user has no history", async () => {
    state.activeUserId = "u1";
    state.mediaItems = [];
    state.history = [];
    const rows = await getDirectorCompletions("u1");
    expect(rows).toEqual([]);
    expect(state.tmdbCalls).toBe(0);
  });

  it("computes per-director completion %", async () => {
    setHistory(
      "u1",
      [
        { id: "m1", tmdbId: 10, mediaType: "movie", title: "A" },
        { id: "m2", tmdbId: 20, mediaType: "movie", title: "B" },
      ],
      ["m1", "m2"]
    );
    movieCreditsMock.mockResolvedValue({
      id: 10,
      cast: [],
      crew: [{ id: 100, name: "Director X", job: "Director", department: "Directing", profile_path: null }],
    });
    personMock.mockResolvedValue({
      id: 100,
      name: "Director X",
      profile_path: null,
    });
    personMovieCreditsMock.mockResolvedValue({
      id: 100,
      cast: [],
      crew: [
        { id: 10, name: "Director X", job: "Director", department: "Directing", profile_path: null, title: "A", release_date: "2020-01-01", poster_path: null },
        { id: 20, name: "Director X", job: "Director", department: "Directing", profile_path: null, title: "B", release_date: "2018-01-01", poster_path: null },
        { id: 30, name: "Director X", job: "Director", department: "Directing", profile_path: null, title: "C", release_date: "2016-01-01", poster_path: null },
        { id: 40, name: "Director X", job: "Director", department: "Directing", profile_path: null, title: "D", release_date: "2014-01-01", poster_path: null },
      ],
    });

    const rows = await getDirectorCompletions("u1");
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Director X");
    expect(rows[0].watched).toBe(2);
    expect(rows[0].total).toBe(4);
    expect(rows[0].percent).toBe(50);
  });

  it("filters directors with fewer than 2 watched films", async () => {
    setHistory(
      "u1",
      [{ id: "m1", tmdbId: 10, mediaType: "movie", title: "A" }],
      ["m1"]
    );
    movieCreditsMock.mockResolvedValue({
      id: 10,
      cast: [],
      crew: [{ id: 100, name: "Director X", job: "Director", department: "Directing", profile_path: null }],
    });
    personMovieCreditsMock.mockResolvedValue({
      id: 100,
      cast: [],
      crew: [
        { id: 10, name: "Director X", job: "Director", department: "Directing", profile_path: null, title: "A", release_date: "2020-01-01", poster_path: null },
        { id: 11, name: "Director X", job: "Director", department: "Directing", profile_path: null, title: "B", release_date: "2018-01-01", poster_path: null },
      ],
    });
    const rows = await getDirectorCompletions("u1");
    expect(rows).toEqual([]);
  });

  it("sorts by percent descending", async () => {
    setHistory(
      "u1",
      [
        { id: "a1", tmdbId: 11, mediaType: "movie", title: "A1" },
        { id: "a2", tmdbId: 12, mediaType: "movie", title: "A2" },
        { id: "b1", tmdbId: 21, mediaType: "movie", title: "B1" },
        { id: "b2", tmdbId: 22, mediaType: "movie", title: "B2" },
      ],
      ["a1", "a2", "b1", "b2"]
    );
    personMock.mockImplementation(async (id: number) => ({
      id,
      name: id === 100 ? "A" : "B",
      profile_path: null,
    }));
    movieCreditsMock.mockImplementation(async (id: number) => {
      const dir = id <= 19 ? 100 : 200;
      return {
        id,
        cast: [],
        crew: [{ id: dir, name: dir === 100 ? "A" : "B", job: "Director", department: "Directing", profile_path: null }],
      };
    });
    personMovieCreditsMock.mockImplementation(async (id: number) => {
      if (id === 100) {
return {
        id: 100,
        cast: [],
        crew: [
          { id: 11, name: "A", job: "Director", department: "Directing", profile_path: null, title: "A1", release_date: "2020-01-01", poster_path: null },
          { id: 12, name: "A", job: "Director", department: "Directing", profile_path: null, title: "A2", release_date: "2018-01-01", poster_path: null },
        ],
      };
    }
    return {
      id: 200,
      cast: [],
      crew: [
        { id: 21, name: "B", job: "Director", department: "Directing", profile_path: null, title: "B1", release_date: "2020-01-01", poster_path: null },
        { id: 22, name: "B", job: "Director", department: "Directing", profile_path: null, title: "B2", release_date: "2018-01-01", poster_path: null },
        { id: 99, name: "B", job: "Director", department: "Directing", profile_path: null, title: "B3", release_date: "2016-01-01", poster_path: null },
      ],
    };
    });
    const rows = await getDirectorCompletions("u1");
    expect(rows.map((r) => r.name)).toEqual(["A", "B"]);
    expect(rows[0].percent).toBe(100);
    expect(rows[1].percent).toBe(67);
  });

  it("puts watched films first, sorted by year desc", async () => {
    setHistory(
      "u1",
      [
        { id: "m1", tmdbId: 10, mediaType: "movie", title: "Old watched" },
        { id: "m2", tmdbId: 30, mediaType: "movie", title: "New watched" },
      ],
      ["m1", "m2"]
    );
    movieCreditsMock.mockResolvedValue({
      id: 10,
      cast: [],
      crew: [{ id: 100, name: "Director", job: "Director", department: "Directing", profile_path: null }],
    });
    personMovieCreditsMock.mockResolvedValue({
      id: 100,
      cast: [],
      crew: [
        { id: 10, name: "Director", job: "Director", department: "Directing", profile_path: null, title: "Old watched", release_date: "2010-01-01", poster_path: null },
        { id: 30, name: "Director", job: "Director", department: "Directing", profile_path: null, title: "New watched", release_date: "2020-01-01", poster_path: null },
        { id: 50, name: "Director", job: "Director", department: "Directing", profile_path: null, title: "Old unwatched", release_date: "2008-01-01", poster_path: null },
        { id: 60, name: "Director", job: "Director", department: "Directing", profile_path: null, title: "New unwatched", release_date: "2022-01-01", poster_path: null },
      ],
    });
    const rows = await getDirectorCompletions("u1");
    expect(rows[0].films.map((f) => f.title)).toEqual([
      "New watched",
      "Old watched",
      "New unwatched",
      "Old unwatched",
    ]);
  });
});