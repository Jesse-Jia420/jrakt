import { localDateKey } from "@/lib/utils";

export interface StatsInputHistory {
  watchedAt: Date;
  mediaItem: {
    title: string;
    genres: string | null;
    year: number | null;
    releaseDate: string | null;
  };
}

export interface StatsInputRating {
  score: number;
  ratedAt: Date;
  mediaItem: {
    title: string;
    genres: string | null;
    year: number | null;
  };
}

export interface Stats {
  total: number;
  thisYear: number;
  thisMonth: number;
  avgRating: number | null;
  favoriteDecade: string | null;
  byDecade: { decade: string; count: number }[];
  byGenre: { genre: string; count: number }[];
  byYear: { year: string; count: number }[];
  ratingDistribution: { score: number; count: number }[];
  heatmap: Record<string, number>; // YYYY-MM-DD -> count
  topRated: { title: string; score: number; year: number | null; genres: string[] }[];
}

function safeGenres(genres: string | null | undefined): string[] {
  if (!genres) return [];
  try {
    const parsed = JSON.parse(genres);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function computeStats(
  history: StatsInputHistory[],
  ratings: StatsInputRating[]
): Stats {
  const byDecade = new Map<string, number>();
  const byGenre = new Map<string, number>();
  const byYear = new Map<string, number>();
  const heatmap: Record<string, number> = {};
  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth(); // 0-indexed

  for (const h of history) {
    const date = h.watchedAt;
    const dateKey = localDateKey(date);
    heatmap[dateKey] = (heatmap[dateKey] ?? 0) + 1;

    if (date.getFullYear() === thisYear) {
      // counted below
    }
    const yearStr = (h.mediaItem.year ?? h.mediaItem.releaseDate?.slice(0, 4) ?? "").toString();
    if (yearStr) {
      const decade = `${Math.floor(Number(yearStr) / 10) * 10}s`;
      byDecade.set(decade, (byDecade.get(decade) ?? 0) + 1);
      byYear.set(yearStr, (byYear.get(yearStr) ?? 0) + 1);
    }
    for (const g of safeGenres(h.mediaItem.genres)) {
      byGenre.set(g, (byGenre.get(g) ?? 0) + 1);
    }
  }

  const thisYearCount = history.filter((h) => h.watchedAt.getFullYear() === thisYear).length;
  const thisMonthCount = history.filter((h) => {
    const d = h.watchedAt;
    return d.getFullYear() === thisYear && d.getMonth() === thisMonth;
  }).length;

  // Ratings
  const ratingDistribution = Array.from({ length: 10 }, (_, i) => ({ score: i + 1, count: 0 }));
  let ratingSum = 0;
  let ratingCount = 0;
  const ratedMovies: { title: string; score: number; year: number | null; genres: string[]; ratedAt: Date }[] = [];
  for (const r of ratings) {
    if (r.score >= 1 && r.score <= 10) {
      ratingDistribution[r.score - 1].count += 1;
      ratingSum += r.score;
      ratingCount += 1;
      ratedMovies.push({
        title: r.mediaItem.title,
        score: r.score,
        year: r.mediaItem.year,
        genres: safeGenres(r.mediaItem.genres),
        ratedAt: r.ratedAt,
      });
    }
  }
  ratedMovies.sort((a, b) => b.score - a.score);
  const topRated = ratedMovies.slice(0, 10);

  // Favorite decade
  const favoriteDecade = [...byDecade.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    total: history.length,
    thisYear: thisYearCount,
    thisMonth: thisMonthCount,
    avgRating: ratingCount > 0 ? ratingSum / ratingCount : null,
    favoriteDecade,
    byDecade: [...byDecade.entries()]
      .map(([decade, count]) => ({ decade, count }))
      .sort((a, b) => a.decade.localeCompare(b.decade)),
    byGenre: [...byGenre.entries()]
      .map(([genre, count]) => ({ genre, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
    byYear: [...byYear.entries()]
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => a.year.localeCompare(b.year)),
    ratingDistribution,
    heatmap,
    topRated,
  };
}