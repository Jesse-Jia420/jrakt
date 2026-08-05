import { describe, it, expect } from "vitest";
import { computeYearInReview, longestStreakDays } from "@/lib/year-in-review";

describe("longestStreakDays", () => {
  it("counts consecutive days", () => {
    expect(
      longestStreakDays({
        "2025-01-01": 1,
        "2025-01-02": 2,
        "2025-01-03": 1,
        "2025-01-05": 1,
      })
    ).toBe(3);
  });

  it("handles empty", () => {
    expect(longestStreakDays({})).toBe(0);
  });
});

describe("computeYearInReview", () => {
  const history = [
    {
      watchedAt: new Date("2025-01-01T12:00:00Z"),
      mediaItem: {
        id: "a",
        tmdbId: 1,
        mediaType: "movie",
        title: "A",
        posterPath: null,
        genres: JSON.stringify(["Drama"]),
        year: 2010,
        releaseDate: "2010-01-01",
      },
    },
    {
      watchedAt: new Date("2025-01-02T12:00:00Z"),
      mediaItem: {
        id: "b",
        tmdbId: 2,
        mediaType: "movie",
        title: "B",
        posterPath: null,
        genres: JSON.stringify(["Action"]),
        year: 2005,
        releaseDate: "2005-01-01",
      },
    },
    {
      watchedAt: new Date("2025-03-10T12:00:00Z"),
      mediaItem: {
        id: "a",
        tmdbId: 1,
        mediaType: "movie",
        title: "A",
        posterPath: null,
        genres: JSON.stringify(["Drama"]),
        year: 2010,
        releaseDate: "2010-01-01",
      },
    },
    {
      watchedAt: new Date("2024-12-31T12:00:00Z"),
      mediaItem: {
        id: "c",
        tmdbId: 3,
        mediaType: "movie",
        title: "C",
        posterPath: null,
        genres: JSON.stringify(["Comedy"]),
        year: 1999,
        releaseDate: "1999-01-01",
      },
    },
  ];

  const ratings = [
    {
      score: 9,
      mediaItemId: "a",
      mediaItem: {
        id: "a",
        tmdbId: 1,
        mediaType: "movie",
        title: "A",
        posterPath: null,
        year: 2010,
      },
    },
    {
      score: 7,
      mediaItemId: "b",
      mediaItem: {
        id: "b",
        tmdbId: 2,
        mediaType: "movie",
        title: "B",
        posterPath: null,
        year: 2005,
      },
    },
  ];

  it("filters to the requested year", () => {
    const r = computeYearInReview(2025, history, ratings);
    expect(r.totalWatched).toBe(3);
    expect(r.uniqueTitles).toBe(2);
  });

  it("picks busiest month", () => {
    const r = computeYearInReview(2025, history, ratings);
    expect(r.busiestMonth?.month).toBe(0); // January
    expect(r.busiestMonth?.count).toBe(2);
  });

  it("picks number one from ratings of watched titles", () => {
    const r = computeYearInReview(2025, history, ratings);
    expect(r.numberOne?.title).toBe("A");
    expect(r.numberOne?.score).toBe(9);
  });
});
