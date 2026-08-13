/**
 * Self-heal helpers for `MediaItem.metadata.imdb_id`.
 *
 * Two complementary paths fill gaps created by shallow upserts, TV rows
 * (TMDB detail has no `imdb_id`), or older `cacheMediaItem` writes that
 * wiped metadata:
 *
 *   1. Opportunistic — when a user hits a movie/TV detail / browse path,
 *      `scheduleEnsureImdbId` resolves the id from TMDB in the background
 *      and merges it into metadata.
 *   2. Nightly — `backfillMissingImdbIds` scans the local cache for
 *      movie/TV rows missing `imdb_id` and fills a bounded batch (cron).
 *
 * Contract: best-effort, never throws to callers, never overwrites other
 * metadata keys (OMDb ratings, AniList extras, etc.).
 */
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";

export type ImdbMediaKind = "movie" | "tv";

export interface ImdbEnsureTarget {
  id: string;
  tmdbId: number;
  mediaType: ImdbMediaKind;
  metadata?: string | null;
}

export interface BackfillImdbResult {
  scanned: number;
  missing: number;
  filled: number;
  failed: number;
  skipped: number;
}

function getAfter(): ((cb: () => Promise<unknown> | unknown) => void) | null {
  const g = globalThis as { unstable_after?: unknown };
  const candidate = g.unstable_after;
  return typeof candidate === "function"
    ? (candidate as (cb: () => Promise<unknown> | unknown) => void)
    : null;
}

/** Pull a `tt…` IMDb id out of MediaItem.metadata JSON. */
export function parseImdbIdFromMetadata(
  metadata: string | null | undefined
): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { imdb_id?: unknown }).imdb_id === "string"
    ) {
      const id = (parsed as { imdb_id: string }).imdb_id.trim();
      if (id.startsWith("tt")) return id;
    }
    return null;
  } catch {
    return null;
  }
}

export function metadataMissingImdbId(
  metadata: string | null | undefined
): boolean {
  return parseImdbIdFromMetadata(metadata) == null;
}

/** Normalize a candidate id; reject non-`tt` values. */
export function normalizeImdbId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  return id.startsWith("tt") ? id : null;
}

/**
 * Merge `imdb_id` into an existing metadata blob without dropping other
 * keys. Returns the stringified JSON ready to persist.
 */
export function mergeImdbIdIntoMetadata(
  existingRaw: string | null | undefined,
  imdbId: string
): string {
  let existing: Record<string, unknown> = {};
  if (existingRaw) {
    try {
      const parsed = JSON.parse(existingRaw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      existing = {};
    }
  }
  return JSON.stringify({ ...existing, imdb_id: imdbId });
}

/**
 * Persist `imdb_id` onto MediaItem.metadata (merge). No-op when the row
 * already has the same id. Fail silently for callers that fire-and-forget.
 */
export async function persistImdbIdToMediaItem(
  mediaItemId: string,
  existingRaw: string | null | undefined,
  imdbId: string
): Promise<string | null> {
  const normalized = normalizeImdbId(imdbId);
  if (!normalized) return null;
  const current = parseImdbIdFromMetadata(existingRaw);
  if (current === normalized) return current;
  try {
    const next = mergeImdbIdIntoMetadata(existingRaw, normalized);
    await prisma.mediaItem.update({
      where: { id: mediaItemId },
      data: { metadata: next },
    });
    return normalized;
  } catch {
    return null;
  }
}

/**
 * Resolve an IMDb id from TMDB for a movie or TV row.
 * Uses `/external_ids` only — lighter than re-fetching full detail, and
 * avoids stacking an extra `movieDetail` on top of the dispatcher's
 * stale-refresh path.
 */
export async function resolveImdbIdFromTmdb(
  mediaType: ImdbMediaKind,
  tmdbId: number
): Promise<string | null> {
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  try {
    const ids = await tmdb.externalIds(mediaType, tmdbId);
    return normalizeImdbId(ids?.imdb_id);
  } catch {
    return null;
  }
}

// Single-flight keyed by mediaItem id so concurrent detail / browse /
// enrich paths share one TMDB round-trip.
const inFlight = new Map<string, Promise<string | null>>();

/**
 * If the local row is missing `metadata.imdb_id`, fetch it from TMDB and
 * merge-write. Returns the id (existing or newly filled), or null.
 */
export async function ensureImdbIdForMediaItem(
  target: ImdbEnsureTarget
): Promise<string | null> {
  if (!target?.id) return null;
  if (target.mediaType !== "movie" && target.mediaType !== "tv") return null;
  if (!Number.isInteger(target.tmdbId) || target.tmdbId <= 0) return null;

  const existing = parseImdbIdFromMetadata(target.metadata);
  if (existing) return existing;

  const pending = inFlight.get(target.id);
  if (pending) return pending;

  const promise = (async (): Promise<string | null> => {
    // Re-read in case another writer filled it while we were queued.
    const row = await prisma.mediaItem.findUnique({
      where: { id: target.id },
      select: { id: true, metadata: true, tmdbId: true, mediaType: true },
    });
    if (!row) return null;
    const already = parseImdbIdFromMetadata(row.metadata);
    if (already) return already;

    const imdbId = await resolveImdbIdFromTmdb(
      target.mediaType,
      target.tmdbId
    );
    if (!imdbId) return null;
    return persistImdbIdToMediaItem(row.id, row.metadata, imdbId);
  })().finally(() => {
    inFlight.delete(target.id);
  });

  inFlight.set(target.id, promise);
  return promise;
}

/**
 * Fire-and-forget ensure. Safe from RSC / route handlers; uses
 * `unstable_after` when available so the work outlives the response.
 */
export function scheduleEnsureImdbId(target: ImdbEnsureTarget): void {
  if (!target?.id) return;
  if (!metadataMissingImdbId(target.metadata)) return;
  if (target.mediaType !== "movie" && target.mediaType !== "tv") return;
  if (!Number.isInteger(target.tmdbId) || target.tmdbId <= 0) return;

  const task = () => {
    ensureImdbIdForMediaItem(target).catch(() => {
      /* swallow — opportunistic fill must never break the page */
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
    void Promise.resolve().then(task);
  }
}

/**
 * Schedule ensure for a Prisma-ish MediaItem row when it is movie/tv and
 * missing imdb_id. Used by the local-first dispatcher on every hit.
 */
export function scheduleEnsureImdbIdFromItem(item: {
  id: string;
  tmdbId: number | null;
  mediaType: string;
  metadata: string | null;
} | null | undefined): void {
  if (!item) return;
  if (item.mediaType !== "movie" && item.mediaType !== "tv") return;
  const tmdbId = item.tmdbId ?? 0;
  if (!tmdbId || tmdbId <= 0) return;
  scheduleEnsureImdbId({
    id: item.id,
    tmdbId,
    mediaType: item.mediaType,
    metadata: item.metadata,
  });
}

/**
 * Nightly / on-demand batch: find TMDB movie/TV rows whose metadata is
 * missing `imdb_id` and fill up to `limit` of them.
 *
 * Priority:
 *   1. Rows referenced by WatchHistory / Rating / ListItem (user-touched)
 *   2. Remaining cache rows by popularity desc, then recent cachedAt
 *
 * Obscure filmography stubs often have no TMDB imdb_id; deprioritizing
 * them keeps the nightly quota on titles users actually open.
 */
export async function backfillMissingImdbIds(opts?: {
  limit?: number;
  concurrency?: number;
}): Promise<BackfillImdbResult> {
  const limit = Math.max(1, Math.min(opts?.limit ?? 200, 1000));
  const concurrency = Math.max(1, Math.min(opts?.concurrency ?? 4, 8));

  const select = {
    id: true,
    tmdbId: true,
    mediaType: true,
    metadata: true,
  } as const;

  // Phase 1 — user-touched rows (history / ratings / lists).
  const touched = await prisma.mediaItem.findMany({
    where: {
      source: "tmdb",
      mediaType: { in: ["movie", "tv"] },
      tmdbId: { gt: 0 },
      OR: [
        { watchHistory: { some: {} } },
        { ratings: { some: {} } },
        { listEntries: { some: {} } },
      ],
    },
    select,
    orderBy: [{ popularity: "desc" }, { cachedAt: "desc" }],
    take: Math.min(limit * 3, 1500),
  });

  const touchedMissing = touched.filter(
    (r) =>
      (r.mediaType === "movie" || r.mediaType === "tv") &&
      metadataMissingImdbId(r.metadata)
  );

  // Phase 2 — general cache, if we still have budget.
  const remainingBudget = Math.max(limit * 3 - touchedMissing.length, limit);
  const general = await prisma.mediaItem.findMany({
    where: {
      source: "tmdb",
      mediaType: { in: ["movie", "tv"] },
      tmdbId: { gt: 0 },
      id: { notIn: touchedMissing.map((r) => r.id) },
    },
    select,
    orderBy: [{ popularity: "desc" }, { cachedAt: "desc" }],
    take: Math.min(remainingBudget, 2000),
  });

  const generalMissing = general.filter(
    (r) =>
      (r.mediaType === "movie" || r.mediaType === "tv") &&
      metadataMissingImdbId(r.metadata)
  );

  const missing = [...touchedMissing, ...generalMissing];
  const work = missing.slice(0, limit);
  const scanned = touched.length + general.length;

  let filled = 0;
  let failed = 0;
  let skipped = 0;

  for (let i = 0; i < work.length; i += concurrency) {
    const chunk = work.slice(i, i + concurrency);
    const results = await Promise.all(
      chunk.map(async (row) => {
        try {
          const id = await ensureImdbIdForMediaItem({
            id: row.id,
            tmdbId: row.tmdbId,
            mediaType: row.mediaType as ImdbMediaKind,
            metadata: row.metadata,
          });
          if (id) return "filled" as const;
          return "skipped" as const; // TMDB has no imdb_id (rare / stub)
        } catch {
          return "failed" as const;
        }
      })
    );
    for (const r of results) {
      if (r === "filled") filled += 1;
      else if (r === "failed") failed += 1;
      else skipped += 1;
    }
  }

  return {
    scanned,
    missing: missing.length,
    filled,
    failed,
    skipped,
  };
}
