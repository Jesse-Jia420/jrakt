export interface YearReviewHistory {
  watchedAt: Date;
  mediaItem: {
    id: string;
    tmdbId: number;
    mediaType: string;
    title: string;
    posterPath: string | null;
    genres: string | null;
    year: number | null;
    releaseDate: string | null;
  };
}

export interface YearReviewRating {
  score: number;
  mediaItemId: string;
  mediaItem: {
    id: string;
    tmdbId: number;
    mediaType: string;
    title: string;
    posterPath: string | null;
    year: number | null;
  };
}

export interface YearInReview {
  year: number;
  totalWatched: number;
  uniqueTitles: number;
  busiestMonth: { month: number; label: string; count: number } | null;
  longestStreak: number;
  topGenres: { genre: string; count: number }[];
  decadeBalance: { decade: string; count: number }[];
  numberOne: {
    tmdbId: number;
    mediaType: "movie" | "tv";
    title: string;
    posterPath: string | null;
    year: number | null;
    score: number;
  } | null;
  avgRating: number | null;
}

const MONTH_LABELS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function safeGenres(genres: string | null | undefined): string[] {
  if (!genres) return [];
  try {
    const parsed = JSON.parse(genres);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function utcDayKey(d: Date): string {
  // Re-export naming kept for call sites inside this file; keys must be
  // local calendar days so a "watched on Aug 9" local-midnight stamp
  // does not land on Aug 8 in the year-in-review heatmap.
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Longest consecutive-day streak within the year's heatmap. */
export function longestStreakDays(dayCounts: Record<string, number>): number {
  const days = Object.keys(dayCounts)
    .filter((d) => (dayCounts[d] ?? 0) > 0)
    .sort();
  if (days.length === 0) return 0;
  let best = 1;
  let cur = 1;
  for (let i = 1; i < days.length; i++) {
    const prev = new Date(`${days[i - 1]}T00:00:00.000Z`);
    const next = new Date(`${days[i]}T00:00:00.000Z`);
    const diff = (next.getTime() - prev.getTime()) / 86_400_000;
    if (diff === 1) {
      cur += 1;
      best = Math.max(best, cur);
    } else {
      cur = 1;
    }
  }
  return best;
}

export function computeYearInReview(
  year: number,
  history: YearReviewHistory[],
  ratings: YearReviewRating[]
): YearInReview {
  const inYear = history.filter((h) => h.watchedAt.getUTCFullYear() === year);
  const byMonth = new Map<number, number>();
  const byGenre = new Map<string, number>();
  const byDecade = new Map<string, number>();
  const heatmap: Record<string, number> = {};
  const unique = new Set<string>();

  for (const h of inYear) {
    unique.add(h.mediaItem.id);
    const month = h.watchedAt.getUTCMonth();
    byMonth.set(month, (byMonth.get(month) ?? 0) + 1);
    const day = utcDayKey(h.watchedAt);
    heatmap[day] = (heatmap[day] ?? 0) + 1;

    for (const g of safeGenres(h.mediaItem.genres)) {
      byGenre.set(g, (byGenre.get(g) ?? 0) + 1);
    }
    const y = h.mediaItem.year ?? Number(h.mediaItem.releaseDate?.slice(0, 4) || NaN);
    if (Number.isFinite(y)) {
      const decade = `${Math.floor(y / 10) * 10}s`;
      byDecade.set(decade, (byDecade.get(decade) ?? 0) + 1);
    }
  }

  const busiestEntry = [...byMonth.entries()].sort((a, b) => b[1] - a[1])[0];
  const busiestMonth = busiestEntry
    ? { month: busiestEntry[0], label: MONTH_LABELS[busiestEntry[0]], count: busiestEntry[1] }
    : null;

  // #1 = highest-rated title the user also watched this year.
  const watchedIds = unique;
  const yearRatings = ratings
    .filter((r) => watchedIds.has(r.mediaItemId))
    .sort((a, b) => b.score - a.score || a.mediaItem.title.localeCompare(b.mediaItem.title));

  const top = yearRatings[0];
  const numberOne = top
    ? {
        tmdbId: top.mediaItem.tmdbId,
        mediaType: (top.mediaItem.mediaType === "tv" ? "tv" : "movie") as "movie" | "tv",
        title: top.mediaItem.title,
        posterPath: top.mediaItem.posterPath,
        year: top.mediaItem.year,
        score: top.score,
      }
    : null;

  const avgRating =
    yearRatings.length > 0
      ? yearRatings.reduce((s, r) => s + r.score, 0) / yearRatings.length
      : null;

  return {
    year,
    totalWatched: inYear.length,
    uniqueTitles: unique.size,
    busiestMonth,
    longestStreak: longestStreakDays(heatmap),
    topGenres: [...byGenre.entries()]
      .map(([genre, count]) => ({ genre, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    decadeBalance: [...byDecade.entries()]
      .map(([decade, count]) => ({ decade, count }))
      .sort((a, b) => a.decade.localeCompare(b.decade)),
    numberOne,
    avgRating,
  };
}
