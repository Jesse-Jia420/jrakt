import { describe, it, expect } from "vitest";
import { computeStats } from "@/lib/stats";

describe("computeStats", () => {
  const ratings = [
    {
      score: 9,
      ratedAt: new Date("2026-01-01"),
      mediaItem: { title: "A", genres: JSON.stringify(["Drama"]), year: 2010 },
    },
    {
      score: 7,
      ratedAt: new Date("2026-01-02"),
      mediaItem: { title: "B", genres: JSON.stringify(["Drama", "Action"]), year: 2015 },
    },
    {
      score: 10,
      ratedAt: new Date("2025-12-31"),
      mediaItem: { title: "C", genres: JSON.stringify(["Action"]), year: 2005 },
    },
  ];

  const history = ratings.map((r, i) => ({
    watchedAt: r.ratedAt,
    mediaItem: {
      title: r.mediaItem.title,
      genres: r.mediaItem.genres,
      year: r.mediaItem.year,
      releaseDate: `${r.mediaItem.year}-01-01`,
    },
  }));

  it("totals and averages", () => {
    const s = computeStats(history, ratings);
    expect(s.total).toBe(3);
    expect(s.avgRating).toBeCloseTo(8.666, 2);
  });

  it("counts current year correctly", () => {
    const s = computeStats(history, ratings);
    expect(s.thisYear).toBe(2);
  });

  it("favorite decade by count", () => {
    const s = computeStats(history, ratings);
    expect(s.favoriteDecade).toBe("2010s");
  });

  it("breaks down genres", () => {
    const s = computeStats(history, ratings);
    const drama = s.byGenre.find((g) => g.genre === "Drama");
    const action = s.byGenre.find((g) => g.genre === "Action");
    expect(drama?.count).toBe(2);
    expect(action?.count).toBe(2);
  });

  it("top rated sorted desc", () => {
    const s = computeStats(history, ratings);
    expect(s.topRated[0].title).toBe("C");
    expect(s.topRated[0].score).toBe(10);
  });

  it("handles empty inputs", () => {
    const s = computeStats([], []);
    expect(s.total).toBe(0);
    expect(s.avgRating).toBeNull();
    expect(s.favoriteDecade).toBeNull();
  });
});