import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: async () => null,
}));

import { normalizeImportPayload } from "@/lib/export-import";

describe("normalizeImportPayload", () => {
  it("passes through jrakt exports", () => {
    const raw = {
      format: "jrakt",
      version: 1,
      history: [{ tmdbId: 550, mediaType: "movie", watchedAt: "2026-01-01T00:00:00.000Z", plays: 1 }],
      ratings: [],
    };
    const out = normalizeImportPayload(raw);
    expect(out.history?.[0]?.tmdbId).toBe(550);
  });

  it("maps Trakt history movies and episodes", () => {
    const out = normalizeImportPayload({
      history: [
        {
          type: "movie",
          watched_at: "2026-01-01T00:00:00.000Z",
          movie: { ids: { tmdb: 550 }, title: "Fight Club", year: 1999 },
        },
        {
          type: "episode",
          watched_at: "2026-01-02T00:00:00.000Z",
          show: { ids: { tmdb: 1396 }, title: "Breaking Bad", year: 2008 },
          episode: { season: 1, number: 1, title: "Pilot" },
        },
      ],
    });
    expect(out.history).toHaveLength(1);
    expect(out.history?.[0]?.tmdbId).toBe(550);
    expect(out.episodeProgress).toHaveLength(1);
    expect(out.episodeProgress?.[0]).toMatchObject({
      tmdbId: 1396,
      seasonNumber: 1,
      episodeNumber: 1,
    });
  });

  it("maps Trakt ratings and watchlist", () => {
    const out = normalizeImportPayload({
      ratings: [
        {
          type: "movie",
          rating: 9,
          rated_at: "2026-01-01T00:00:00.000Z",
          movie: { ids: { tmdb: 27205 }, title: "Inception", year: 2010 },
        },
      ],
      watchlist: [
        {
          type: "show",
          listed_at: "2026-01-03T00:00:00.000Z",
          notes: "later",
          show: { ids: { tmdb: 66732 }, title: "Stranger Things", year: 2016 },
        },
      ],
    });
    expect(out.ratings?.[0]).toMatchObject({ tmdbId: 27205, mediaType: "movie", rating: 9 });
    expect(out.watchlist?.[0]).toMatchObject({ tmdbId: 66732, mediaType: "tv", note: "later" });
  });

  it("rejects non-objects", () => {
    expect(() => normalizeImportPayload(null)).toThrow(/JSON object/);
  });
});
