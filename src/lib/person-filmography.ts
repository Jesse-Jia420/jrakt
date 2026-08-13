/**
 * Director / author filmography backfill.
 *
 * The local `Credit` table is only populated for media items the user has
 * already visited. That breaks `getDirectorCompletions` — without the
 * full filmography, "watched / total" collapses to 100% for every
 * director (because total = watched).
 *
 * `ensureDirectorFilmography(personId)` pulls the director's full movie
 * credits from TMDB and writes Credit rows for every movie they directed.
 * It also calls `cacheMediaItem` for each so the poster / metadata are
 * available locally — which is what makes the unwatched-half of the
 * completion row renderable.
 *
 * Throttled via `Person.filmographyFetchedAt` — we won't re-fetch within
 * `FILMOGRAPHY_REFRESH_DAYS`. Director-only for now; actors / writers
 * are out of scope (the home page only shows directors).
 */
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { upsertMediaItem } from "@/lib/media";
import { upsertTmdbPersonShallow } from "@/lib/person-cache";

const FILMOGRAPHY_REFRESH_DAYS = 30;

function getAfter(): ((cb: () => Promise<unknown> | unknown) => void) | null {
  const g = globalThis as { unstable_after?: unknown };
  const candidate = g.unstable_after;
  return typeof candidate === "function"
    ? (candidate as (cb: () => Promise<unknown> | unknown) => void)
    : null;
}

/**
 * Single-flight keyed by TMDB person id. Two concurrent calls for the
 * same director share one upstream hit.
 */
const inFlight = new Map<number, Promise<void>>();

/**
 * Top-level entry. Returns immediately after scheduling; safe to call
 * from a request handler.
 */
export function scheduleDirectorFilmography(
  personLocalId: string,
  tmdbPersonId: number
): void {
  if (!personLocalId) return;
  if (!Number.isInteger(tmdbPersonId) || tmdbPersonId <= 0) return;
  const task = () => {
    ensureDirectorFilmography(personLocalId, tmdbPersonId).catch(() => {
      /* swallow — filmography backfill is best-effort */
    });
  };
  const after = getAfter();
  if (after) {
    try {
      after(task);
      return;
    } catch {
      /* fall through */
    }
  }
  try {
    setImmediate(task);
  } catch {
    /* give up silently */
  }
}

/**
 * Sync (awaitable) filmography fetch. Use this in seed scripts or tests
 * where you need to wait for the work to finish. The schedule* variant
 * is what request handlers should use.
 */
export async function ensureDirectorFilmography(
  personLocalId: string,
  tmdbPersonId: number,
  opts: { force?: boolean } = {}
): Promise<void> {
  // De-dupe concurrent calls for the same person.
  const key = tmdbPersonId;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const p = doFetch(personLocalId, tmdbPersonId, opts).finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, p);
  return p;
}

async function doFetch(
  personLocalId: string,
  tmdbPersonId: number,
  opts: { force?: boolean } = {}
): Promise<void> {
  // 1. Throttle: skip if fetched recently (unless force).
  const person = await prisma.person.findUnique({
    where: { id: personLocalId },
    select: { filmographyFetchedAt: true, source: true, sourceId: true },
  });
  if (!person) return;

  if (!opts.force && person.filmographyFetchedAt) {
    const ageMs = Date.now() - person.filmographyFetchedAt.getTime();
    if (ageMs < FILMOGRAPHY_REFRESH_DAYS * 24 * 60 * 60 * 1000) return;
  }

  // 2. Fetch director's movie credits + (for TV directors) tv credits.
  // The crew[].job === "Director" filter is what makes this
  // director-scoped — TMDB's /person/{id}/movie_credits returns cast +
  // crew for every movie the person touched.
  let crewDirecting: {
    id: number;
    title?: string;
    name?: string;
    release_date?: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
    vote_average?: number;
    vote_count?: number;
    popularity?: number;
  }[] = [];

  try {
    const mc = await tmdb.personMovieCredits(tmdbPersonId);
    crewDirecting = (mc.crew ?? []).filter(
      (c) => (c as { job?: string }).job === "Director"
    );
  } catch {
    // Do NOT markFetched on failure — that would throttle retries for
    // FILMOGRAPHY_REFRESH_DAYS and leave Home Completion stuck at
    // false 100% (total === watched from watched-only Credit rows).
    return;
  }

  // 3. For each directed movie, ensure a MediaItem row + a Credit row
  // linking back to this director. We don't need full movie details —
  // just enough to populate poster + title + year + a Credit row.
  for (const m of crewDirecting) {
    const movieTmdbId = m.id;
    if (!Number.isInteger(movieTmdbId) || movieTmdbId <= 0) continue;
    try {
      const releaseDate = (m.release_date ?? "").slice(0, 10) || null;
      const year = (m.release_date ?? "").slice(0, 4)
        ? Number((m.release_date ?? "").slice(0, 4))
        : null;
      const voteAverage =
        typeof m.vote_average === "number" && m.vote_average > 0
          ? m.vote_average
          : null;

      const cached = await upsertMediaItem({
        source: "tmdb",
        sourceId: String(movieTmdbId),
        mediaType: "movie",
        title: m.title ?? "",
        posterPath: m.poster_path ?? null,
        backdropPath: m.backdrop_path ?? null,
        releaseDate,
        year,
        rating: voteAverage,
        voteCount:
          typeof m.vote_count === "number" && m.vote_count > 0
            ? m.vote_count
            : null,
        popularity:
          typeof m.popularity === "number" && m.popularity > 0
            ? m.popularity
            : null,
      });

      // Find this director's local Person row id by (source, sourceId).
      const directorLocal = await prisma.person.findUnique({
        where: {
          source_sourceId: { source: "tmdb", sourceId: String(tmdbPersonId) },
        },
        select: { id: true },
      });
      if (!directorLocal) continue;

      // Upsert the Credit row. We use a stable sourceCreditId of
      // `filmography:{tmdbPersonId}:{movieTmdbId}` since the
      // /person/{id}/movie_credits payload doesn't include the
      // per-credit `credit_id`.
      await prisma.credit.upsert({
        where: {
          personId_mediaItemId_role_sourceCreditId: {
            personId: directorLocal.id,
            mediaItemId: cached.id,
            role: "director",
            sourceCreditId: `filmography:${tmdbPersonId}:${movieTmdbId}`,
          },
        },
        create: {
          personId: directorLocal.id,
          mediaItemId: cached.id,
          role: "director",
          sourceCreditId: `filmography:${tmdbPersonId}:${movieTmdbId}`,
          orderIndex: 0,
          mediaItemType: "movie",
          cachedAt: new Date(),
        },
        update: {
          // No-op update — we just want the row to exist.
          mediaItemType: "movie",
        },
      });
    } catch {
      /* swallow per-movie errors — backfill is best-effort */
    }
  }

  await markFetched(personLocalId);
}

async function markFetched(personLocalId: string): Promise<void> {
  await prisma.person
    .update({
      where: { id: personLocalId },
      data: { filmographyFetchedAt: new Date() },
    })
    .catch(() => {
      /* swallow — throttle marker is best-effort */
    });
}

// Re-export helper so other modules don't need to import from two places.
export { upsertTmdbPersonShallow };