import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";
import { persistMovieCredits } from "@/lib/person-cache";

/**
 * Person-completion logic for the /completion page.
 *
 * The home page has its own narrower version (directors of watched
 * movies only). This file is the cross-type, cross-role generalization
 * used by /completion and the people detail page.
 *
 * For every (person, role) pair where the user has watched at least
 * one title, we compute:
 *
 *   total  = # of distinct titles in jrakt's local Credit cache
 *            for this person+role
 *   watched = # of distinct titles the user has in WatchHistory
 *             (any status) for those same media items
 *   percent = round(watched / total * 100)
 *
 * A row only appears if `watched >= 1` (per spec: "progress > 0%").
 * Sort: percent desc, watched desc, total desc.
 *
 * Notes:
 *  - "Title" is identified by MediaItem.id, not TMDB id, so cross-
 *    source credits (e.g. an AniList staff row + a TMDB row that both
 *    point at the same movie) aren't double-counted — the local
 *    MediaItem is the canonical dedupe key.
 *  - This is a pure SQL aggregation over the Credit table. No TMDB
 *    calls happen on the hot path.
 */

export type CompletionRole =
  | "director"
  | "actor"
  | "writer"
  | "producer"
  | "composer"
  | "creator"
  | "author"
  | "developer"
  | "other";

export interface CompletionRow {
  /** Person.id (local cuid). */
  personId: string;
  source: string;
  sourceId: string;
  name: string;
  profilePath: string | null;
  /** What they did on the watched titles. */
  role: CompletionRole;
  /** MediaType(s) of the watched titles (e.g. ["movie"]). */
  watchedMediaTypes: string[];
  /** Distinct title count from local Credit cache for (person, role). */
  total: number;
  /** Distinct title count the user has in WatchHistory. */
  watched: number;
  /** 0..100. */
  percent: number;
  /** Sorted watched-first, then unwatched. */
  films: CompletionFilm[];
}

export interface CompletionFilm {
  mediaItemId: string;
  /** Tmdb id when the item came from TMDB; otherwise null. */
  tmdbId: number | null;
  mediaType: string;
  title: string;
  year: number | null;
  posterPath: string | null;
  watched: boolean;
}

export interface CompletionFilters {
  /** Restrict to a single mediaType (e.g. "movie"). null = all types. */
  mediaType?: string | null;
  /** Restrict to a single role (e.g. "director"). null = all roles. */
  role?: CompletionRole | null;
  /** Minimum watched count. Default 1 (only rows with progress > 0%). */
  minWatched?: number;
  /** Cap rows. Default 1000 (effectively unlimited for /completion). */
  limit?: number;
}

/**
 * Ensure a user has Credit rows for every watched movie they've ever
 * logged. Called lazily on first visit to /completion (and on demand
 * by the home page).
 *
 * Idempotent — running twice yields the same final state.
 */
export async function backfillUserMovieCredits(userId: string): Promise<void> {
  const watched = await prisma.watchHistory.findMany({
    where: { userId, mediaItem: { mediaType: "movie" } },
    include: { mediaItem: true },
  });
  for (const w of watched) {
    if (!w.mediaItem) continue;
    // Skip items that already have at least one Credit row.
    const have = await prisma.credit.count({
      where: { mediaItemId: w.mediaItem.id },
    });
    if (have > 0) continue;
    try {
      await persistMovieCredits(w.mediaItem.id, w.mediaItem.tmdbId, {
        scope: "completion",
      });
    } catch {
      /* swallow — backfill is best-effort */
    }
  }
}

/**
 * Compute completion rows for a user.
 *
 * One row per (person, role, mediaType-bucket) tuple. The mediaType
 * bucket is implicit — we just collect all the media types the user
 * has watched this person in. The UI renders the row once with a
 * multi-type chip list.
 */
export async function getPersonCompletions(
  userId: string,
  filters: CompletionFilters = {}
): Promise<CompletionRow[]> {
  const minWatched = filters.minWatched ?? 1;
  const limit = filters.limit ?? 1000;

  // 1. Pull every credit row for any media item the user has in their
  //    WatchHistory. This is the entire working set.
  const watchedIds = await prisma.watchHistory.findMany({
    where: { userId },
    select: { mediaItemId: true },
  });
  const watchedIdSet = new Set(watchedIds.map((w) => w.mediaItemId));
  if (watchedIdSet.size === 0) return [];

  const credits = await prisma.credit.findMany({
    where: {
      mediaItemId: { in: Array.from(watchedIdSet) },
      ...(filters.role ? { role: filters.role } : {}),
    },
    include: {
      person: true,
      mediaItem: true,
    },
  });

  // 2. Pull the full filmography for those people (so we can compute
  //    "total"). One query per role bucket, batched via groupBy.
  //
  //    For perf, we look up all (person, role) totals via a single
  //    groupBy query and merge with the watched-only credits from
  //    step 1.
  const personRolePairs = new Map<string, { personId: string; role: string }>();
  for (const c of credits) {
    personRolePairs.set(`${c.personId}::${c.role}`, {
      personId: c.personId,
      role: c.role,
    });
  }

  if (personRolePairs.size === 0) return [];

  // Distinct mediaItemId totals per (person, role). Credit can contain
  // duplicate rows for the same media (re-persist / multi-job), so a raw
  // groupBy `_count` inflates total and understates percent — and false
  // 100% rows then crowd incompletes out of the limit window.
  const totalCredits = await prisma.credit.findMany({
    where: {
      OR: Array.from(personRolePairs.values()).map((p) => ({
        personId: p.personId,
        role: p.role,
      })),
    },
    select: { personId: true, role: true, mediaItemId: true },
  });
  const totalsMedia = new Map<string, Set<string>>();
  for (const c of totalCredits) {
    const key = `${c.personId}::${c.role}`;
    let set = totalsMedia.get(key);
    if (!set) {
      set = new Set();
      totalsMedia.set(key, set);
    }
    set.add(c.mediaItemId);
  }
  const totalsMap = new Map<string, number>();
  for (const [key, set] of totalsMedia) {
    totalsMap.set(key, set.size);
  }

  // 3. Aggregate per (person, role). For each, compute watched =
  //    number of distinct mediaItemIds that overlap with watchedIdSet.
  type Accum = {
    personId: string;
    role: CompletionRole;
    watchedMediaItemIds: Set<string>;
    watchedMediaTypes: Set<string>;
    filmsByMediaItemId: Map<string, CompletionFilm>;
    total: number;
    person: { source: string; sourceId: string; name: string; profilePath: string | null };
  };
  const accum = new Map<string, Accum>();
  for (const c of credits) {
    const key = `${c.personId}::${c.role}`;
    let a = accum.get(key);
    if (!a) {
      a = {
        personId: c.personId,
        role: c.role as CompletionRole,
        watchedMediaItemIds: new Set(),
        watchedMediaTypes: new Set(),
        filmsByMediaItemId: new Map(),
        total: totalsMap.get(key) ?? 0,
        person: {
          source: c.person.source,
          sourceId: c.person.sourceId,
          name: c.person.name,
          profilePath: c.person.profilePath,
        },
      };
      accum.set(key, a);
    }
    if (watchedIdSet.has(c.mediaItemId)) {
      a.watchedMediaItemIds.add(c.mediaItemId);
      a.watchedMediaTypes.add(c.mediaItem.mediaType);
      a.filmsByMediaItemId.set(c.mediaItemId, {
        mediaItemId: c.mediaItem.id,
        tmdbId: c.mediaItem.tmdbId,
        mediaType: c.mediaItem.mediaType,
        title: c.mediaItem.title,
        year: c.mediaItem.year,
        posterPath: c.mediaItem.posterPath,
        watched: true,
      });
    }
  }

  // 4. For each (person, role), pull the unwatched side too — the
  //    films the user *hasn't* seen. This makes the row richer.
  await Promise.all(
    Array.from(accum.values()).map(async (a) => {
      const unwatchedCredits = await prisma.credit.findMany({
        where: {
          personId: a.personId,
          role: a.role,
          mediaItemId: { notIn: Array.from(watchedIdSet) },
        },
        include: { mediaItem: true },
        take: 200, // cap to keep row length sane
      });
      for (const c of unwatchedCredits) {
        if (a.filmsByMediaItemId.has(c.mediaItemId)) continue;
        a.filmsByMediaItemId.set(c.mediaItemId, {
          mediaItemId: c.mediaItem.id,
          tmdbId: c.mediaItem.tmdbId,
          mediaType: c.mediaItem.mediaType,
          title: c.mediaItem.title,
          year: c.mediaItem.year,
          posterPath: c.mediaItem.posterPath,
          watched: false,
        });
      }
    })
  );

  // 5. Project into CompletionRow[] and filter / sort.
  const rows: CompletionRow[] = [];
  for (const a of accum.values()) {
    const watched = a.watchedMediaItemIds.size;
    if (watched < minWatched) continue;
    const total = a.total;
    if (total === 0) continue;
    const percent = Math.round((watched / total) * 100);
    if (percent <= 0) continue;

    if (filters.mediaType) {
      const mt = filters.mediaType;
      if (!a.watchedMediaTypes.has(mt)) continue;
    }

    rows.push({
      personId: a.personId,
      source: a.person.source,
      sourceId: a.person.sourceId,
      name: a.person.name,
      profilePath: a.person.profilePath,
      role: a.role,
      watchedMediaTypes: Array.from(a.watchedMediaTypes).sort(),
      total,
      watched,
      percent,
      films: sortCompletionFilms(Array.from(a.filmsByMediaItemId.values())),
    });
  }

  rows.sort((a, b) => {
    // Incomplete first so /completion?filter=progress is never an empty
    // slice of false-100% actor/director stubs that filled the limit.
    const aDone = a.percent >= 100 ? 1 : 0;
    const bDone = b.percent >= 100 ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    if (b.percent !== a.percent) return b.percent - a.percent;
    if (b.watched !== a.watched) return b.watched - a.watched;
    return b.total - a.total;
  });

  return rows.slice(0, limit);
}

function sortCompletionFilms(films: CompletionFilm[]): CompletionFilm[] {
  const watched = films
    .filter((f) => f.watched)
    .sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity));
  const unwatched = films
    .filter((f) => !f.watched)
    .sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity));
  return [...watched, ...unwatched];
}

/** Helper for UI rendering — render a TMDB-style profile path at a given size. */
export function personProfileImage(path: string | null): string | null {
  return tmdbImage(path, "h632");
}

/**
 * Iterate every user who has any WatchHistory rows and run
 * `backfillUserMovieCredits` + director filmography refresh for each.
 * Used by the scheduled cron (see `/api/cron/completion`) so the home
 * page / completion dashboard can trust its Credit cache to be hot
 * without paying TMDB on first visit.
 *
 * Best-effort: a single failing user does not abort the sweep.
 */
export async function refreshAllCompletions(): Promise<{
  usersProcessed: number;
  usersSkipped: number;
  errors: number;
  filmographiesRefreshed: number;
}> {
  const userIds = await prisma.watchHistory.findMany({
    select: { userId: true },
    distinct: ["userId"],
  });
  let errors = 0;
  let usersProcessed = 0;
  let filmographiesRefreshed = 0;
  for (const { userId } of userIds) {
    try {
      await backfillUserMovieCredits(userId);
      filmographiesRefreshed += await backfillUserDirectorFilmographies(userId);
      usersProcessed++;
    } catch (err) {
      errors++;
      console.error(
        `[cron/completion] user=${userId} backfill failed`,
        err
      );
    }
  }
  return { usersProcessed, usersSkipped: 0, errors, filmographiesRefreshed };
}

/**
 * Pull full TMDB filmographies for directors the user has watched at
 * least twice. Always force-refetches (bypasses the 30-day throttle) so
 * a thin/false-100% Credit cache cannot stick after a failed TMDB call.
 */
export async function backfillUserDirectorFilmographies(
  userId: string,
  opts: { limit?: number } = {}
): Promise<number> {
  const { ensureDirectorFilmography } = await import("@/lib/person-filmography");
  const limit = opts.limit ?? 40;

  const watchedRows = await prisma.watchHistory.findMany({
    where: { userId, mediaItem: { mediaType: "movie" } },
    select: { mediaItemId: true },
  });
  const watchedIds = Array.from(new Set(watchedRows.map((w) => w.mediaItemId)));
  if (watchedIds.length === 0) return 0;

  const watchedDirectorCredits = await prisma.credit.findMany({
    where: {
      role: "director",
      mediaItem: { mediaType: "movie" },
      mediaItemId: { in: watchedIds },
    },
    select: { personId: true, mediaItemId: true },
  });

  const watchedByPerson = new Map<string, Set<string>>();
  for (const c of watchedDirectorCredits) {
    let set = watchedByPerson.get(c.personId);
    if (!set) {
      set = new Set();
      watchedByPerson.set(c.personId, set);
    }
    set.add(c.mediaItemId);
  }

  const candidates = Array.from(watchedByPerson.entries())
    .filter(([, films]) => films.size >= 2)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, limit);

  if (candidates.length === 0) return 0;

  const people = await prisma.person.findMany({
    where: {
      id: { in: candidates.map(([id]) => id) },
      source: "tmdb",
    },
    select: { id: true, sourceId: true },
  });
  const byId = new Map(people.map((p) => [p.id, p]));

  let refreshed = 0;
  for (const [personId] of candidates) {
    const person = byId.get(personId);
    if (!person) continue;
    const tmdbId = Number(person.sourceId);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) continue;

    // Always force on the cron path — request-time scheduleDirectorFilmography
    // still respects the 30-day throttle. Daily force keeps Home Completion
    // from getting stuck on a thin/false-100% Credit cache.
    try {
      await ensureDirectorFilmography(personId, tmdbId, { force: true });
      refreshed++;
    } catch {
      /* best-effort */
    }
  }
  return refreshed;
}
