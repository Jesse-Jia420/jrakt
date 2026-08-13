import { getOrFetchMediaItem, type MediaSource, type MediaKind } from "@/lib/cache/media-item-cache";
import { persistMovieCredits, persistTvCredits } from "@/lib/person-cache";
import { ensureImdbIdForMediaItem } from "@/lib/imdb-metadata";
import { prisma } from "@/lib/db";

/**
 * Next.js exposes `unstable_after` on globalThis in 14.1+ (we register it
 * via `next.config.js`). Fall back to `setImmediate` when running outside
 * a Next request lifecycle (CLI scripts, tests).
 */
function getAfter(): ((cb: () => Promise<unknown> | unknown) => void) | null {
  const g = globalThis as { unstable_after?: unknown };
  const candidate = g.unstable_after;
  return typeof candidate === "function"
    ? (candidate as (cb: () => Promise<unknown> | unknown) => void)
    : null;
}

/**
 * Fire-and-forget cache warming for the local-first media cache.
 *
 * Used by list pages (Library / Search / History / Lists) so that
 * *browsing* a row of trending/popular items actually populates
 * `MediaItem` + `Credit` + `Person` rows — instead of just rendering
 * upstream poster URLs and discarding the IDs.
 *
 * Why this exists:
 *
 *   - Phase-1 detail pages (`/movies/[id]`, `/shows/[id]`, …) read via
 *     `getOrFetchMediaItem` and only fall back to the upstream API on a
 *     cache miss.
 *   - Without prewarming, the first visit to every trending item costs
 *     an upstream call. With prewarming, the visit is free.
 *
 * Contract:
 *
 *   - All callers are best-effort. We `try/catch` around every unit and
 *     swallow errors — a failed prewarm should never surface to the user.
 *   - Concurrency is bounded via a small semaphore so a Library row of
 *     50 trending movies doesn't fan out into 50 simultaneous TMDB calls.
 *   - Movies and TV also persist the credits (Director / Writer /
 *     Screenplay / Story / Novel + top-10 cast) so the detail page's
 *     "Authors" strip renders instantly from the local cache.
 *   - The function is safe to call from RSC, route handlers, and
 *     `unstable_after`. We never throw, never block the caller.
 */

export interface PrewarmItem {
  source: MediaSource;
  sourceId: string;
  kind: MediaKind;
}

export interface PrewarmOptions {
  /** Maximum concurrent upstream calls. Defaults to 4. */
  concurrency?: number;
  /**
   * For movie/tv items, controls which crew roles get persisted:
   *   - "completion" (default): Director/Writer/Screenplay/Story/Novel + top-10 cast
   *   - "all": all crew jobs (heavier)
   */
  scope?: "completion" | "all";
}

// ---- Single-item worker -----------------------------------------------------

/**
 * Cache one MediaItem (+ its credits, if applicable). Errors are
 * swallowed — prewarming is best-effort by contract.
 *
 * For TMDB movie items we **only** call `persistMovieCredits` when the
 * local cache has zero credits for that MediaItem — otherwise every
 * browse would re-hit the TMDB credits endpoint (slow + rate-limit risk).
 */
export async function prewarmMediaItem(
  item: PrewarmItem,
  options: { scope?: "completion" | "all" } = {}
): Promise<void> {
  try {
    if (!item.sourceId) return;
    const result = await getOrFetchMediaItem(item.source, item.sourceId, item.kind);
    if (!result.item) return;

    // Only movies and TV have TMDB credits. Anime/manga/books/games have
    // their own staff caches that get populated on detail-page load.
    if (item.source === "tmdb" && (item.kind === "movie" || item.kind === "tv")) {
      const tmdbId = Number(item.sourceId);
      if (!Number.isFinite(tmdbId) || tmdbId <= 0) return;
      // getOrFetch already schedules imdb self-heal; await once here so
      // browse prewarm leaves metadata.imdb_id populated for the next hit.
      await ensureImdbIdForMediaItem({
        id: result.item.id,
        tmdbId,
        mediaType: item.kind,
        metadata: result.item.metadata,
      }).catch(() => null);

      const have = await prisma.credit.count({
        where: { mediaItemId: result.item.id },
      });
      if (have === 0) {
        if (item.kind === "movie") {
          await persistMovieCredits(result.item.id, tmdbId, {
            scope: options.scope ?? "completion",
          });
        } else {
          // TV uses aggregate_credits (TMDB collapses recurring roles).
          // No completion scope parameter — persistTvCredits already
          // filters to the roles we want (Director/Creator/Showrunner/
          // Writer/Screenplay/Story/Novel + top-10 cast).
          await persistTvCredits(result.item.id, tmdbId);
        }
      }
    }
  } catch {
    /* swallowed: best-effort */
  }
}

// ---- Bounded concurrency ----------------------------------------------------

/**
 * Tiny semaphore. We could use `p-limit` but it's a single 30-line
 * module — adding a dep just for this is overkill. Each permit slot
 * runs one `prewarmMediaItem` at a time.
 */
class Semaphore {
  private available: number;
  private readonly waiters: Array<() => void> = [];

  constructor(permits: number) {
    this.available = Math.max(1, permits);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.available <= 0) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.available -= 1;
    try {
      return await fn();
    } finally {
      this.available += 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }
}

// ---- Bulk + scheduled API ---------------------------------------------------

/**
 * Prewarm a batch of items with bounded concurrency. Returns a single
 * promise that resolves when every item has finished (or failed). Safe
 * to await from a server action; from an RSC, prefer `schedulePrewarm`
 * so the response isn't blocked on cache writes.
 */
export async function prewarmMediaItems(
  items: PrewarmItem[],
  options: PrewarmOptions = {}
): Promise<void> {
  if (!items.length) return;
  const sem = new Semaphore(options.concurrency ?? 4);
  await Promise.all(
    items.map((it) =>
      sem.run(() => prewarmMediaItem(it, { scope: options.scope }))
    )
  );
}

/**
 * De-duplicate by (source, sourceId) so a page rendering the same item
 * twice doesn't double-fire upstream calls.
 */
export function dedupePrewarm(items: PrewarmItem[]): PrewarmItem[] {
  const seen = new Set<string>();
  const out: PrewarmItem[] = [];
  for (const it of items) {
    if (!it.sourceId) continue;
    const key = `${it.source}:${it.sourceId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

/**
 * Fire-and-forget wrapper that does NOT block the caller. Use from
 * RSCs and API handlers so the response is sent immediately and the
 * cache writes happen in the background.
 *
 * Implementation note: we use Next's `unstable_after` (registered on
 * globalThis in 14.1+) so the work survives the response and any
 * errors are caught by Next's "after" lifecycle. We fall back to
 * `setImmediate` (Node-only) so test scripts / CLI tools also work.
 */
export function schedulePrewarm(
  items: PrewarmItem[],
  options: PrewarmOptions = {}
): void {
  const deduped = dedupePrewarm(items);
  if (!deduped.length) return;

  const task = () => {
    prewarmMediaItems(deduped, options).catch(() => {
      /* swallowed */
    });
  };

  const after = getAfter();
  if (after) {
    try {
      after(task);
      return;
    } catch {
      /* fall through to setImmediate */
    }
  }

  // Fallback: fire-and-forget on next tick. We never `await`, never throw.
  try {
    setImmediate(task);
  } catch {
    /* give up silently */
  }
}

// ---- Convenience: collect from MediaItem-like rows --------------------------

/**
 * Pull (source, sourceId, kind) tuples from a list of MediaItem rows.
 * Useful when a page already has MediaItem rows in scope and wants to
 * ensure credits are populated for movies/tv that haven't been visited
 * recently (e.g. /history).
 */
export function collectPrewarmFromMediaItems(
  rows: Array<{ source: string; sourceId: string | null; mediaType: string }>
): PrewarmItem[] {
  const out: PrewarmItem[] = [];
  for (const r of rows) {
    if (!r.sourceId) continue;
    const source = r.source as MediaSource;
    const kind = r.mediaType as MediaKind;
    if (
      source !== "tmdb" &&
      source !== "anilist" &&
      source !== "openlibrary" &&
      source !== "igdb"
    ) {
      continue;
    }
    if (
      kind !== "movie" &&
      kind !== "tv" &&
      kind !== "anime" &&
      kind !== "manga" &&
      kind !== "book" &&
      kind !== "game"
    ) {
      continue;
    }
    out.push({ source, sourceId: r.sourceId, kind });
  }
  return out;
}

// ---- One-shot prewarm for "rows I already have locally" --------------------

/**
 * Given a list of MediaItem ids, ensure each one's credits (movie)
 * are persisted. Used by `/history` to opportunistically backfill
 * credits for watched items the user hasn't opened yet — so the
 * Completion section on `/completion` lights up without waiting for a
 * detail-page visit.
 *
 * Idempotent (skips rows that already have credits). Errors are
 * swallowed. Bounded concurrency via `prewarmMediaItems`.
 */
export async function prewarmCreditsForMediaItemIds(
  ids: string[],
  options: PrewarmOptions = {}
): Promise<void> {
  if (!ids.length) return;
  try {
    const rows = await prisma.mediaItem.findMany({
      where: {
        id: { in: ids },
        source: "tmdb",
        mediaType: { in: ["movie", "tv"] },
      },
      select: { sourceId: true, mediaType: true },
    });
    const items: PrewarmItem[] = rows
      .filter((r): r is { sourceId: string; mediaType: "movie" | "tv" } => {
        if (!r.sourceId) return false;
        return r.mediaType === "movie" || r.mediaType === "tv";
      })
      .map((r) => ({
        source: "tmdb" as const,
        sourceId: r.sourceId,
        kind: r.mediaType,
      }));
    await prewarmMediaItems(items, options);
  } catch {
    /* swallowed */
  }
}