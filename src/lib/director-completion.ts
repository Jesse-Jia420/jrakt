import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/utils";

/**
 * Director-completion feed for the home hub.
 *
 * For each director of the user's watched movies, fetch the rest of
 * their filmography from TMDB and compute what percentage the user
 * has already watched. Sort by completion % (descending), tie-break by
 * number of watched titles, then by filmography size.
 *
 * Results are deliberately capped at top 5 — the home page is a glance
 * surface, not an exhaustive list.
 *
 * API-cost strategy:
 *   - `movieCredits` is cached at the TMDB layer for 7 days.
 *   - `personMovieCredits` is cached for 1 day.
 *   - We fetch credits for *only* the watched movies (not the full
 *     filmography of every director known to TMDB), then once per
 *     director encountered we expand the filmography.
 */

export interface DirectorCompletionRow {
  /** TMDB person id. */
  id: number;
  name: string;
  profilePath: string | null;
  /** Total number of films in the director's filmography (>= 1). */
  total: number;
  /** Number of films the user has watched. */
  watched: number;
  /** 0..100 — watched / total. */
  percent: number;
  /**
   * Films to render in the row. Watched films first, then unwatched.
   * Both subsets are sorted by release year descending.
   */
  films: DirectorCompletionFilm[];
}

export interface DirectorCompletionFilm {
  tmdbId: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  watched: boolean;
}

export async function getDirectorCompletions(
  userId: string,
  limit = 5
): Promise<DirectorCompletionRow[]> {
  // 1. Pull the user's watched movies.
  const watched = await prisma.watchHistory.findMany({
    where: { userId, mediaItem: { mediaType: "movie" } },
    include: { mediaItem: true },
  });
  if (watched.length === 0) return [];

  // 2. Build a set of watched Tmdb IDs for fast lookup.
  const watchedTmdbIds = new Set<number>();
  for (const w of watched) {
    if (w.mediaItem?.tmdbId) watchedTmdbIds.add(w.mediaItem.tmdbId);
  }
  if (watchedTmdbIds.size === 0) return [];

  // 3. For each watched movie, fetch credits and collect director ids.
  //    Done in parallel with bounded concurrency.
  const directorIds = new Set<number>();
  const creditsByMovie = new Map<number, number[]>();
  await mapWithConcurrency(
    Array.from(watchedTmdbIds),
    6,
    async (tmdbId) => {
      try {
        const credits = await tmdb.movieCredits(tmdbId);
        const directors = credits.crew
          .filter((c) => c.job === "Director" && c.department === "Directing")
          .map((c) => c.id);
        creditsByMovie.set(tmdbId, directors);
        for (const d of directors) directorIds.add(d);
      } catch {
        // Ignore: TMDB errors should not break the home feed.
      }
    }
  );

  if (directorIds.size === 0) return [];

  // 4. For each director, fetch their filmography + name + profile.
  //    Build per-director completion stats.
  const rows: DirectorCompletionRow[] = [];
  await mapWithConcurrency(
    Array.from(directorIds),
    4,
    async (directorId) => {
      try {
        const [credits, person] = await Promise.all([
          tmdb.personMovieCredits(directorId),
          tmdb.person(directorId).catch(() => null),
        ]);
        // Only count *crew* entries where the job is "Director" — otherwise
        // we'd record movies where the person acted/cameoed.
        const directedRaw = (credits.crew ?? []).filter(
          (c: any) => c.job === "Director" && c.department === "Directing"
        );
        if (directedRaw.length === 0) return;

        // /person/{id}/movie_credits does not include the person's name
        // in the crew array, so we fetch /person/{id} explicitly.
        const name = person?.name?.trim() || "Unknown";
        const profilePath = person?.profile_path ?? null;

        // Build the filmography list, deduped by tmdb id.
        const seen = new Set<number>();
        const films: DirectorCompletionFilm[] = [];
        for (const m of directedRaw) {
          if (seen.has(m.id)) continue;
          seen.add(m.id);
          films.push({
            tmdbId: m.id,
            title: m.title ?? m.name ?? "",
            year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
            posterPath: m.poster_path ?? null,
            watched: watchedTmdbIds.has(m.id),
          });
        }

        const watchedCount = films.filter((f) => f.watched).length;
        if (watchedCount < 2) return; // min 2 watched to show up
        const total = films.length;
        const percent = Math.round((watchedCount / total) * 100);

        rows.push({
          id: directorId,
          name,
          profilePath,
          total,
          watched: watchedCount,
          percent,
          films: sortFilms(films),
        });
      } catch {
        // Ignore per-director failures.
      }
    }
  );

  // 5. Sort by completion %, tie-break by watched count, then total.
  rows.sort((a, b) => {
    if (b.percent !== a.percent) return b.percent - a.percent;
    if (b.watched !== a.watched) return b.watched - a.watched;
    return b.total - a.total;
  });

  return rows.slice(0, limit);
}

/**
 * Watched films first, then unwatched. Within each group, sort by year
 * descending (newest first). Stable order for films without a year.
 */
function sortFilms(films: DirectorCompletionFilm[]): DirectorCompletionFilm[] {
  const watched = films.filter((f) => f.watched).sort(byYearDesc);
  const unwatched = films.filter((f) => !f.watched).sort(byYearDesc);
  return [...watched, ...unwatched];
}

function byYearDesc(a: DirectorCompletionFilm, b: DirectorCompletionFilm): number {
  const ay = a.year ?? -Infinity;
  const by = b.year ?? -Infinity;
  return by - ay;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) break;
      results.push(await fn(items[i]));
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Helper for the row UI: combine a poster path with a tmdb image size.
 */
export function directorRowImage(path: string | null, size: "w185" | "w342" = "w185"): string | null {
  return tmdbImage(path, size);
}
