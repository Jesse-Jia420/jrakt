import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";
// All upstream calls were removed in PR-C: getDirectorCompletions now
// reads purely from the local Credit/Person cache. The import above is
// kept solely for the `directorRowImage` helper exposed to the UI.

/**
 * Director-completion feed for the home hub.
 *
 * Pure SQL aggregation over the local `Credit` table — zero upstream
 * API calls. The Tradeoff: only directors of movies that have already
 * been indexed into the local Credit cache (via `persistMovieCredits`)
 * show up here. As backfill progresses, the feed improves organically.
 *
 * For each director the user has watched at least 2 movies of:
 *   total  = distinct credits in the Credit table for that director
 *   watched = distinct credits that overlap with the user's WatchHistory
 *
 * Sort: completion % desc, watched count desc, total desc. Top 5 by
 * default — the home page is a glance surface, not an exhaustive list.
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
  /** When the local-first image store has cached this film's poster, this
   * is the relative path under JRACT_IMAGE_DIR. `mediaImage()` will prefer
   * it over `posterPath`. */
  localPosterPath?: string | null;
  watched: boolean;
}

export async function getDirectorCompletions(
  userId: string,
  limit = 5
): Promise<DirectorCompletionRow[]> {
  // 1. Pull the set of mediaItemIds the user has watched (any kind).
  const watchedRows = await prisma.watchHistory.findMany({
    where: { userId },
    select: { mediaItemId: true },
  });
  const watchedMediaItemIds = Array.from(
    new Set(watchedRows.map((w) => w.mediaItemId))
  );
  if (watchedMediaItemIds.length === 0) return [];

  // 2. Pull every local Credit row tagged "director" for any movie the
  //    user has watched. From these we discover the candidate director
  //    Person ids.
  const watchedDirectorCredits = await prisma.credit.findMany({
    where: {
      role: "director",
      mediaItem: { mediaType: "movie" },
      mediaItemId: { in: watchedMediaItemIds },
    },
    select: { personId: true },
  });
  const candidateDirectorIds = Array.from(
    new Set(watchedDirectorCredits.map((c) => c.personId))
  );
  if (candidateDirectorIds.length === 0) return [];

  // 3. Now pull the FULL filmography of each candidate director from the
  //    local cache — these are rows where role = "director" and the
  //    mediaItem is a movie. We do NOT touch TMDB.
  const watchedSet = new Set(watchedMediaItemIds);
  const filmography = await prisma.credit.findMany({
    where: {
      role: "director",
      mediaItem: { mediaType: "movie" },
      personId: { in: candidateDirectorIds },
    },
    include: { person: true, mediaItem: true },
  });

  // 4. Group by director, compute stats.
  type Accum = {
    personId: string;
    name: string;
    profilePath: string | null;
    filmsByMediaItemId: Map<string, DirectorCompletionFilm>;
  };
  const accum = new Map<string, Accum>();
  for (const c of filmography) {
    let a = accum.get(c.personId);
    if (!a) {
      a = {
        personId: c.personId,
        name: c.person.name,
        profilePath: c.person.profilePath,
        filmsByMediaItemId: new Map(),
      };
      accum.set(c.personId, a);
    }
    const watched = watchedSet.has(c.mediaItemId);
    a.filmsByMediaItemId.set(c.mediaItemId, {
      tmdbId: c.mediaItem.tmdbId,
      title: c.mediaItem.title,
      year: c.mediaItem.year,
      posterPath: c.mediaItem.posterPath,
      localPosterPath: c.mediaItem.localPosterPath,
      watched,
    });
  }

  // 5. Project + filter + sort.
  const rows: DirectorCompletionRow[] = [];
  for (const a of accum.values()) {
    const films = sortFilms(Array.from(a.filmsByMediaItemId.values()));
    const watched = films.filter((f) => f.watched).length;
    if (watched < 2) continue; // match the old behavior (min 2 watched)
    const total = films.length;
    if (total === 0) continue;
    const percent = Math.round((watched / total) * 100);

    rows.push({
      id: 0,
      name: a.name,
      profilePath: a.profilePath,
      total,
      watched,
      percent,
      films,
    });
  }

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

/**
 * Helper for the row UI: combine a poster path with a tmdb image size.
 */
export function directorRowImage(path: string | null, size: "w185" | "w342" = "w185"): string | null {
  return tmdbImage(path, size);
}
