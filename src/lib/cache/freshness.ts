/**
 * Freshness-window contract for the local-first media cache.
 *
 * Read paths check `MediaItem.freshnessUntil` (or `Person.freshnessUntil`,
 * etc.) against `now` to decide whether to trust the cached row or to
 * refresh in the background. Writers call `computeFreshness(FRESHNESS_WINDOWS.<tier>)`
 * after fetching fresh data so the next read knows the row is hot.
 *
 * Tiers (days):
 *   identity   — title / originalTitle / year / releaseDate
 *   summary    — overview / runtime / genres / rating / voteCount
 *   popularity — popularity / voteCount (refreshes fastest)
 *   bio        — long-form text fields that rarely change
 *   imagePath  — the upstream image URL/path (CDN can move it)
 *
 * Defaults: identity/summary use 30d, popularity 7d, bio 365d, imagePath 30d.
 */
export const FRESHNESS_WINDOWS = {
  identity: 30,
  summary: 30,
  popularity: 7,
  bio: 365,
  imagePath: 30,
} as const;

export type FreshnessTier = keyof typeof FRESHNESS_WINDOWS;

/** Default cache TTL in days for the main MediaItem metadata window. */
export const DEFAULT_FRESHNESS_DAYS = FRESHNESS_WINDOWS.identity;

/**
 * Returns the Date a row cached "now" should be considered stale after.
 *   computeFreshness(30) === now + 30 days
 */
export function computeFreshness(days: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

/**
 * True iff `until` is a real Date strictly in the future. Null / undefined /
 * any non-Date value counts as stale — this is the conservative default so
 * legacy rows (never written by Phase-2 writers) trigger a refresh.
 */
export function isFresh(
  until: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!(until) || !(until instanceof Date)) return false;
  if (Number.isNaN(until.getTime())) return false;
  return until.getTime() > now.getTime();
}