import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit tests for getDirectorCompletions() after PR-C refactor.
 *
 * The function is now pure SQL over the local `Credit` table — zero
 * TMDB calls. We mock the Prisma client (watchHistory + credit) and
 * drive a small fixture through the function, asserting the same
 * invariants the old TMDB-backed version promised:
 *   - the watched/unwatched split is correct
 *   - rows are sorted by completion %
 *   - rows with fewer than 2 watched are filtered out
 *   - the percent rounding is correct
 *   - NO upstream TMDB calls happen
 */

const state = vi.hoisted(() => ({
  // mediaItem rows indexed by cuid
  mediaItems: [] as Array<{
    id: string;
    tmdbId: number;
    mediaType: string;
    title: string;
    year: number | null;
    posterPath: string | null;
  }>,
  // watchHistory rows for the active user
  history: [] as Array<{ userId: string; mediaItemId: string }>,
  // local Credit rows: each is a (personId, mediaItemId, role="director")
  credits: [] as Array<{ personId: string; mediaItemId: string; role: string }>,
  // local Person rows: each is the Person backing a director id
  persons: [] as Array<{
    id: string;
    source: string;
    sourceId: string;
    name: string;
    profilePath: string | null;
  }>,
  activeUserId: "u1",
  tmdbCalls: 0,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    watchHistory: {
      findMany: async ({ where }: { where: { userId: string } }) => {
        return state.history
          .filter((h) => h.userId === where.userId)
          .map((h) => ({ mediaItemId: h.mediaItemId }));
      },
    },
    credit: {
      findMany: async ({ where }: any) => {
        // Two queries: (1) watched director credits, (2) filmography.
        // We dispatch by which filter fields are present.
        let rows = state.credits.filter((c) => c.role === "director");
        if (where.mediaItemId?.in) {
          rows = rows.filter((r) => where.mediaItemId.in.includes(r.mediaItemId));
        }
        if (where.personId?.in) {
          rows = rows.filter((r) => where.personId.in.includes(r.personId));
        }
        if (where.mediaItem?.mediaType) {
          const mt = where.mediaItem.mediaType;
          rows = rows.filter((r) => {
            const mi = state.mediaItems.find((m) => m.id === r.mediaItemId);
            return mi?.mediaType === mt;
          });
        }
        return rows.map((r) => ({
          personId: r.personId,
          mediaItemId: r.mediaItemId,
          person: state.persons.find((p) => p.id === r.personId) ?? null,
          mediaItem: state.mediaItems.find((m) => m.id === r.mediaItemId) ?? null,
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

interface FakeMedia {
  id: string;
  tmdbId: number;
  title: string;
  year?: number | null;
}

function setHistory(userId: string, items: FakeMedia[], watchedIds: string[]) {
  state.activeUserId = userId;
  state.mediaItems = items.map((m) => ({
    id: m.id,
    tmdbId: m.tmdbId,
    mediaType: "movie",
    title: m.title,
    year: m.year ?? null,
    posterPath: null,
  }));
  state.history = watchedIds.map((mid) => ({ userId, mediaItemId: mid }));
}

function setDirectorFilmography(
  directorName: string,
  mediaIds: string[]
): void {
  const personId = `p_${directorName.toLowerCase().replace(/\s+/g, "_")}`;
  if (!state.persons.find((p) => p.id === personId)) {
    state.persons.push({
      id: personId,
      source: "tmdb",
      sourceId: `tmdb_${directorName}`,
      name: directorName,
      profilePath: null,
    });
  }
  for (const mid of mediaIds) {
    if (!state.credits.find((c) => c.personId === personId && c.mediaItemId === mid)) {
      state.credits.push({ personId, mediaItemId: mid, role: "director" });
    }
  }
}

describe("getDirectorCompletions (local-cache)", () => {
  beforeEach(() => {
    movieCreditsMock.mockReset();
    personMovieCreditsMock.mockReset();
    personMock.mockReset();
    state.mediaItems = [];
    state.history = [];
    state.credits = [];
    state.persons = [];
    state.tmdbCalls = 0;
  });

  it("returns empty when user has no history", async () => {
    const rows = await getDirectorCompletions("u1");
    expect(rows).toEqual([]);
    expect(state.tmdbCalls).toBe(0);
  });

  it("returns empty when user has no director credits in cache", async () => {
    setHistory("u1", [{ id: "m1", tmdbId: 10, title: "A" }], ["m1"]);
    // No credits registered → no candidates
    const rows = await getDirectorCompletions("u1");
    expect(rows).toEqual([]);
  });

  it("computes per-director completion %", async () => {
    setHistory(
      "u1",
      [
        { id: "m1", tmdbId: 10, title: "A", year: 2020 },
        { id: "m2", tmdbId: 20, title: "B", year: 2018 },
        { id: "m3", tmdbId: 30, title: "C", year: 2016 },
        { id: "m4", tmdbId: 40, title: "D", year: 2014 },
      ],
      ["m1", "m2"]
    );
    setDirectorFilmography("Director X", ["m1", "m2", "m3", "m4"]);

    const rows = await getDirectorCompletions("u1");
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Director X");
    expect(rows[0].watched).toBe(2);
    expect(rows[0].total).toBe(4);
    expect(rows[0].percent).toBe(50);
    expect(state.tmdbCalls).toBe(0);
  });

  it("filters directors with fewer than 2 watched films", async () => {
    setHistory(
      "u1",
      [
        { id: "m1", tmdbId: 10, title: "A", year: 2020 },
        { id: "m2", tmdbId: 11, title: "B", year: 2018 },
      ],
      ["m1"]
    );
    setDirectorFilmography("Director X", ["m1", "m2"]);

    const rows = await getDirectorCompletions("u1");
    expect(rows).toEqual([]);
  });

  it("sorts by percent descending", async () => {
    setHistory(
      "u1",
      [
        { id: "a1", tmdbId: 11, title: "A1", year: 2020 },
        { id: "a2", tmdbId: 12, title: "A2", year: 2018 },
        { id: "b1", tmdbId: 21, title: "B1", year: 2020 },
        { id: "b2", tmdbId: 22, title: "B2", year: 2018 },
        { id: "b3", tmdbId: 99, title: "B3", year: 2016 },
      ],
      ["a1", "a2", "b1", "b2"]
    );
    // Director A: 2/2 = 100%
    setDirectorFilmography("A", ["a1", "a2"]);
    // Director B: 2/3 = 67%
    setDirectorFilmography("B", ["b1", "b2", "b3"]);

    const rows = await getDirectorCompletions("u1");
    expect(rows.map((r) => r.name)).toEqual(["A", "B"]);
    expect(rows[0].percent).toBe(100);
    expect(rows[1].percent).toBe(67);
  });

  it("puts watched films first, sorted by year desc", async () => {
    setHistory(
      "u1",
      [
        { id: "m1", tmdbId: 10, title: "Old watched", year: 2010 },
        { id: "m2", tmdbId: 30, title: "New watched", year: 2020 },
        { id: "m3", tmdbId: 50, title: "Old unwatched", year: 2008 },
        { id: "m4", tmdbId: 60, title: "New unwatched", year: 2022 },
      ],
      ["m1", "m2"]
    );
    setDirectorFilmography("Director", ["m1", "m2", "m3", "m4"]);

    const rows = await getDirectorCompletions("u1");
    expect(rows[0].films.map((f) => f.title)).toEqual([
      "New watched",
      "Old watched",
      "New unwatched",
      "Old unwatched",
    ]);
  });
});