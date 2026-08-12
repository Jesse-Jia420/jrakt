/**
 * Jellyfin / Emby playback triage (e55ba51 state machine).
 *
 * Kept free of Prisma / Next imports so unit tests can load it alone.
 *
 *   while actively playing:
 *     < 5%     → discard (do not create a watching card yet)
 *     ≥ 5%     → watching  (including ≥90% — completed only after stop)
 *   after stop / resume / recent-played:
 *     Played=true OR ≥ 90% → completed
 *     < 5%                 → discard (clear any prior watching row)
 *     5–90%                → watching
 */

export const MIN_PROGRESS_TO_RECORD = 5;
export const MIN_PROGRESS_TO_MARK_WATCHED = 90;

export type JellyfinPlaybackBucket = "discarded" | "watching" | "completed";

export function triageJellyfinPlayback(opts: {
  progressPct: number | null;
  played?: boolean | null;
  /** True for `/Sessions` NowPlaying — never emit completed while still open. */
  activelyPlaying?: boolean;
}): JellyfinPlaybackBucket {
  const pct = opts.progressPct;
  if (opts.activelyPlaying) {
    if (pct == null || pct < MIN_PROGRESS_TO_RECORD) return "discarded";
    return "watching";
  }
  if (opts.played) return "completed";
  if (pct == null || pct < MIN_PROGRESS_TO_RECORD) return "discarded";
  if (pct < MIN_PROGRESS_TO_MARK_WATCHED) return "watching";
  return "completed";
}
