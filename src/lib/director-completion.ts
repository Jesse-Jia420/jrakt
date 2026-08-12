import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";
import { scheduleDirectorFilmography } from "@/lib/person-filmography";
// getDirectorCompletions reads from the local Credit/Person cache. For
// directors the user has watched >= 2 films of, we lazily schedule a
// background filmography backfill so that `total` reflects the
// director's full catalog — without it, every row collapses to 100%
// because total = watched.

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
  /** TMDB person id. Kept as `id` for backward compatibility with callers
   *  that only need the upstream id; `personId` is the local cuid that
   *  `/people/{source}/{sourceId}` resolves to. */
  id: number;
  /** Local Person.id (cuid). */
  personId: string;
  /** Person source ("tmdb", "anilist", ...). Used to build the people page URL. */
  source: string;
  /** Person sourceId. Used to build the people page URL. */
  sourceId: string;
  name: string;
  profilePath: string | null;
  /** Local-cached profile image path. `personImage()` prefers this over
   *  `profilePath`. May be null until the first request triggers
   *  `afterCachePersonProfile`. */
  localProfilePath: string | null;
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
  //    Person ids (and their TMDB ids, for filmography backfill).
  const watchedDirectorCredits = await prisma.credit.findMany({
    where: {
      role: "director",
      mediaItem: { mediaType: "movie" },
      mediaItemId: { in: watchedMediaItemIds },
    },
    select: { personId: true },
    distinct: ["personId"],
  });
  const candidateDirectorIds = Array.from(
    new Set(watchedDirectorCredits.map((c) => c.personId))
  );
  if (candidateDirectorIds.length === 0) return [];

  // 2a. Schedule a background filmography backfill for each candidate
  //     director so subsequent calls have real "total" data. Best-effort
  //     — the aggregation below still works on whatever is in the local
  //     cache right now. Swallow any prisma errors so the completion
  //     feed still renders when this path is unavailable (e.g. tests
  //     that mock a slimmed-down prisma surface).
  try {
    const candidatePeople = await prisma.person.findMany({
      where: { id: { in: candidateDirectorIds }, source: "tmdb" },
      select: { id: true, sourceId: true },
    });
    for (const p of candidatePeople) {
      const tmdbId = Number(p.sourceId);
      if (Number.isInteger(tmdbId) && tmdbId > 0) {
        scheduleDirectorFilmography(p.id, tmdbId);
      }
    }
  } catch {
    /* scheduleDirectorFilmography is best-effort — see comment above */
  }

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
    source: string;
    sourceId: string;
    upstreamId: number;
    name: string;
    profilePath: string | null;
    localProfilePath: string | null;
    filmsByMediaItemId: Map<string, DirectorCompletionFilm>;
  };
  const accum = new Map<string, Accum>();
  for (const c of filmography) {
    let a = accum.get(c.personId);
    if (!a) {
      a = {
        personId: c.personId,
        source: c.person.source,
        sourceId: c.person.sourceId,
        upstreamId: Number(c.person.sourceId),
        name: c.person.name,
        profilePath: c.person.profilePath,
        localProfilePath: (c.person as { localProfilePath?: string | null })
          .localProfilePath ?? null,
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
      id: Number.isInteger(a.upstreamId) ? a.upstreamId : 0,
      personId: a.personId,
      source: a.source,
      sourceId: a.sourceId,
      name: a.name,
      profilePath: a.profilePath,
      localProfilePath: a.localProfilePath,
      total,
      watched,
      percent,
      films,
    });
  }

  // Prefer incomplete rows (percent < 100) — those are actionable on the
  // Home glance surface. False-100% rows (filmography cache still thin)
  // used to crowd out real incompletes and then get filtered away, leaving
  // the Completion section empty.
  rows.sort((a, b) => {
    const aDone = a.percent >= 100 ? 1 : 0;
    const bDone = b.percent >= 100 ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    if (b.watched !== a.watched) return b.watched - a.watched;
    if (b.percent !== a.percent) return b.percent - a.percent;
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
