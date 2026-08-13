/**
 * Per-user Jellyfin pull-sync orchestrator.
 *
 * Invoked by:
 *  - the standalone worker process (`worker/jellyfin-sync.ts`) on a timer
 *  - the "Sync now" server action in /settings/jellyfin
 *  - the internal POST /api/internal/sync/jellyfin route
 *
 * For each connection we:
 *   1. Resolve the Jellyfin user id (from `connection.username` if set,
 *      otherwise fall back to whichever user owns the most sessions).
 *   2. Fetch `/Sessions` and process actively-playing ones → watching.
 *   3. Fetch `/Users/{userId}/Items/Resume` (paused / mid-watch stops).
 *   4. Fetch recent `DatePlayed` items so finished titles (Played=true,
 *      dropped from Resume) still become jrakt `completed` / 「最近」.
 *   5. For each item, ensure a jrakt `MediaItem` row exists (TMDB lookup),
 *      then write `EpisodeProgress` (TV) or `WatchHistory` (movie).
 *   6. Persist lastSyncedAt / status / counts on the connection row.
 *
 * Dedup: `EpisodeProgress` has a unique (userId, mediaItemId, season, episode)
 * so TV rows are naturally upsert-safe. For movies we key on
 * (userId, mediaItemId, watchedAt ± 60s) since `WatchHistory` has no unique
 * constraint — copy the same pattern as `import-trakt.ts`.
 */

import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import {
  getActiveSessions,
  getResumeItems,
  getRecentlyPlayedItems,
  findUserIdByName,
  isSessionPlaying,
  jellyfinTypeToMediaType,
  tmdbIdFromItem,
  JellyfinError,
  type JellyfinResumeItem,
  type JellyfinSession,
} from "./client";
import { triageJellyfinPlayback } from "./playback-triage";
import { refreshLibraryIndexForConnection } from "./library-index";

export {
  triageJellyfinPlayback,
  MIN_PROGRESS_TO_RECORD,
  MIN_PROGRESS_TO_MARK_WATCHED,
} from "./playback-triage";
export type { JellyfinPlaybackBucket } from "./playback-triage";

/**
 * Pull-sync uses the shared e55ba51 triage in `playback-triage.ts`:
 *
 *   while actively playing → watching (≥5%), never completed mid-play
 *   after stop / resume / DatePlayed → discard / watching / completed
 */

/** How far back DatePlayed rows are considered on each tick. */
const RECENT_PLAYED_LOOKBACK_MS = 48 * 60 * 60 * 1000;

export type JellyfinSyncStatus =
  | "ok"
  | "no_sessions"
  | "not_deployed"
  | "no_connection"
  | "auth_failed"
  | "not_found"
  | "unreachable"
  | "partial"
  | "no_user";

export interface JellyfinSyncResult {
  ok: boolean;
  status: JellyfinSyncStatus;
  sessions: number;
  resumes: number;
  /** Completed rows imported from DatePlayed / Played=true. */
  played: number;
  errors: string[];
  message?: string;
  startedAt: Date;
  finishedAt: Date;
}

function assertSelfHosted(): void {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    throw new Error(
      "Jellyfin pull sync is self-hosted only. Set DEPLOYMENT_TARGET=self-hosted in .env to enable it."
    );
  }
}

function classifyError(err: unknown): JellyfinSyncStatus {
  if (err instanceof JellyfinError) {
    if (err.status === 401 || err.status === 403) return "auth_failed";
    if (err.status === 404) return "not_found";
    if (err.status === 0) return "unreachable"; // network / timeout
    return "unreachable";
  }
  return "unreachable";
}

/** Resolve which Jellyfin user we should pull resume data for. */
async function resolveJellyfinUserId(
  baseUrl: string,
  apiKey: string,
  connUsername: string | null,
  fallbackFromSession: string | null
): Promise<{ userId: string; via: "explicit" | "session" | "first" } | null> {
  if (connUsername) {
    const id = await findUserIdByName(baseUrl, apiKey, connUsername);
    if (id) return { userId: id, via: "explicit" };
  }
  if (fallbackFromSession) {
    return { userId: fallbackFromSession, via: "session" };
  }
  return null;
}

/** Write a single watched/paused item. Returns true on success. */
async function writeItem(opts: {
  userId: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  watchedAt: Date;
  status: "completed" | "paused" | "watching";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  progressPct?: number | null;
}): Promise<boolean> {
  try {
    const { item: media } = await getOrFetchMediaItem(
      "tmdb",
      String(opts.tmdbId),
      opts.mediaType
    );
    if (!media) return false;

    const isEpisode =
      opts.mediaType === "tv" &&
      opts.seasonNumber != null &&
      opts.episodeNumber != null;

    if (isEpisode) {
      // Upsert: increment plays if the same episode is reported again later.
      await prisma.episodeProgress.upsert({
        where: {
          userId_mediaItemId_seasonNumber_episodeNumber: {
            userId: opts.userId,
            mediaItemId: media.id,
            seasonNumber: opts.seasonNumber!,
            episodeNumber: opts.episodeNumber!,
          },
        },
        create: {
          userId: opts.userId,
          mediaItemId: media.id,
          seasonNumber: opts.seasonNumber!,
          episodeNumber: opts.episodeNumber!,
          watchedAt: opts.watchedAt,
          plays: 1,
          status: opts.status,
          progress:
            opts.status === "watching" && opts.progressPct != null
              ? Math.max(0, Math.min(1, opts.progressPct / 100))
              : null,
        },
        update: {
          // Don't clobber status to "completed" if it was already completed
          // unless this signal is also completed; mid-watch refreshes watching.
          status: opts.status,
          watchedAt: opts.watchedAt,
          plays: { increment: 1 },
          progress:
            opts.status === "watching" && opts.progressPct != null
              ? Math.max(0, Math.min(1, opts.progressPct / 100))
              : opts.status === "completed"
                ? null
                : undefined,
        },
      });
    } else if (opts.mediaType === "movie") {
      if (opts.status === "watching" || opts.status === "paused") {
        // One in-progress row per movie: refresh the latest watching/paused
        // row instead of appending a new history entry every sync tick.
        const existing = await prisma.watchHistory.findFirst({
          where: {
            userId: opts.userId,
            mediaItemId: media.id,
            status: { in: ["watching", "paused"] },
          },
          orderBy: { watchedAt: "desc" },
          select: { id: true },
        });
        if (existing) {
          await prisma.watchHistory.update({
            where: { id: existing.id },
            data: { status: "watching", watchedAt: opts.watchedAt },
          });
        } else {
          await prisma.watchHistory.create({
            data: {
              userId: opts.userId,
              mediaItemId: media.id,
              watchedAt: opts.watchedAt,
              status: "watching",
              plays: 1,
            },
          });
        }
      } else {
        // Completed: drop any leftover in-progress row, then dedup ±60s.
        await prisma.watchHistory.deleteMany({
          where: {
            userId: opts.userId,
            mediaItemId: media.id,
            status: { in: ["watching", "paused"] },
          },
        });
        const lower = new Date(opts.watchedAt.getTime() - 60_000);
        const upper = new Date(opts.watchedAt.getTime() + 60_000);
        const dup = await prisma.watchHistory.findFirst({
          where: {
            userId: opts.userId,
            mediaItemId: media.id,
            watchedAt: { gte: lower, lte: upper },
          },
          select: { id: true },
        });
        if (!dup) {
          await prisma.watchHistory.create({
            data: {
              userId: opts.userId,
              mediaItemId: media.id,
              watchedAt: opts.watchedAt,
              status: "completed",
              plays: 1,
            },
          });
        }
      }
    } else {
      // No mediaType-specific path — write a parent WatchHistory row.
      await prisma.watchHistory.create({
        data: {
          userId: opts.userId,
          mediaItemId: media.id,
          watchedAt: opts.watchedAt,
          status: opts.status,
          plays: 1,
        },
      });
    }
    return true;
  } catch (err) {
    console.error("[jellyfin-sync] writeItem failed", err);
    return false;
  }
}

function sessionProgressPct(s: JellyfinSession): number | null {
  const pos = s.PlayState?.PositionTicks;
  const runtime = s.NowPlayingItem?.RunTimeTicks;
  if (!pos || !runtime || runtime <= 0) return null;
  return Math.min(100, Math.round((pos / runtime) * 100));
}

function resumeProgressPct(item: JellyfinResumeItem): number | null {
  const explicit = item.UserData?.PlayedPercentage;
  if (typeof explicit === "number" && explicit > 0) {
    return Math.min(100, Math.round(explicit));
  }
  const pos = item.UserData?.PlaybackPositionTicks;
  const runtime = item.RunTimeTicks;
  if (!pos || !runtime || runtime <= 0) return null;
  return Math.min(100, Math.round((pos / runtime) * 100));
}

/** Drop in-progress movie/episode rows when progress falls below 5%. */
async function clearInProgress(opts: {
  userId: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}): Promise<boolean> {
  try {
    const { item: media } = await getOrFetchMediaItem(
      "tmdb",
      String(opts.tmdbId),
      opts.mediaType
    );
    if (!media) return false;
    const isEpisode =
      opts.mediaType === "tv" &&
      opts.seasonNumber != null &&
      opts.episodeNumber != null;
    if (isEpisode) {
      await prisma.episodeProgress.deleteMany({
        where: {
          userId: opts.userId,
          mediaItemId: media.id,
          seasonNumber: opts.seasonNumber!,
          episodeNumber: opts.episodeNumber!,
          status: { in: ["watching", "paused"] },
        },
      });
    } else {
      await prisma.watchHistory.deleteMany({
        where: {
          userId: opts.userId,
          mediaItemId: media.id,
          status: { in: ["watching", "paused"] },
        },
      });
    }
    return true;
  } catch (err) {
    console.error("[jellyfin-sync] clearInProgress failed", err);
    return false;
  }
}

function itemKey(opts: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}): string {
  if (
    opts.mediaType === "tv" &&
    opts.seasonNumber != null &&
    opts.episodeNumber != null
  ) {
    return `tv:${opts.tmdbId}:S${opts.seasonNumber}E${opts.episodeNumber}`;
  }
  return `${opts.mediaType}:${opts.tmdbId}`;
}

/** Process a single Jellyfin session. Returns true on a successful write. */
async function processSession(
  conn: { userId: string },
  session: JellyfinSession
): Promise<boolean> {
  if (!isSessionPlaying(session) || !session.NowPlayingItem) return false;
  const tmdbId = tmdbIdFromItem(session.NowPlayingItem);
  if (!tmdbId) return false;
  const mediaType =
    jellyfinTypeToMediaType(session.NowPlayingItem.Type) ?? "movie";
  const seasonNumber = session.NowPlayingItem.ParentIndexNumber ?? null;
  const episodeNumber = session.NowPlayingItem.IndexNumber ?? null;
  const pct = sessionProgressPct(session);
  const bucket = triageJellyfinPlayback({
    progressPct: pct,
    activelyPlaying: true,
  });
  if (bucket === "discarded") {
    // Actively playing under 5%: do not create a watching card yet.
    return false;
  }
  const watchedAt = new Date();
  return writeItem({
    userId: conn.userId,
    tmdbId,
    mediaType,
    watchedAt,
    status: "watching",
    seasonNumber,
    episodeNumber,
    progressPct: pct,
  });
}

/** Process a resume / recent-played item with the stop-side state machine. */
async function processStoppedItem(
  conn: { userId: string },
  item: JellyfinResumeItem
): Promise<boolean> {
  const tmdbId = tmdbIdFromItem(item);
  if (!tmdbId) return false;
  const mediaType = jellyfinTypeToMediaType(item.Type) ?? "movie";
  const seasonNumber = item.ParentIndexNumber ?? null;
  const episodeNumber = item.IndexNumber ?? null;
  const pct = resumeProgressPct(item);
  const played = item.UserData?.Played === true;
  const bucket = triageJellyfinPlayback({ progressPct: pct, played });
  const lastPlayed = item.UserData?.LastPlayedDate
    ? new Date(item.UserData.LastPlayedDate)
    : new Date();
  if (bucket === "discarded") {
    // Below 5% — remove any prior in-progress row so Home stays clean.
    return clearInProgress({
      userId: conn.userId,
      tmdbId,
      mediaType,
      seasonNumber,
      episodeNumber,
    });
  }
  return writeItem({
    userId: conn.userId,
    tmdbId,
    mediaType,
    watchedAt: lastPlayed,
    status: bucket,
    seasonNumber,
    episodeNumber,
    progressPct: pct,
  });
}

export async function syncJellyfinForConnection(
  connectionId: string
): Promise<JellyfinSyncResult> {
  const startedAt = new Date();
  const errors: string[] = [];
  let sessionCount = 0;
  let resumeCount = 0;
  let playedCount = 0;

  try {
    assertSelfHosted();
  } catch (err) {
    return {
      ok: false,
      status: "not_deployed",
      sessions: 0,
      resumes: 0,
      played: 0,
      errors: [err instanceof Error ? err.message : String(err)],
      startedAt,
      finishedAt: new Date(),
    };
  }

  const conn = await prisma.jellyfinConnection.findUnique({
    where: { id: connectionId },
  });
  if (!conn) {
    return {
      ok: false,
      status: "no_connection",
      sessions: 0,
      resumes: 0,
      played: 0,
      errors: [`No JellyfinConnection with id ${connectionId}`],
      startedAt,
      finishedAt: new Date(),
    };
  }

  let fallbackUserId: string | null = null;
  /** Keys already handled this tick (session / resume) — skip duplicate recent. */
  const seenKeys = new Set<string>();

  try {
    const sessions = await getActiveSessions(conn.serverUrl, conn.apiKey);

    // Process active sessions. If we don't have a stored username, we still
    // process all sessions (any user) and remember the first one we see.
    for (const s of sessions) {
      if (!isSessionPlaying(s)) continue;
      if (!s.NowPlayingItem) continue;
      if (!fallbackUserId) fallbackUserId = s.UserId;
      const tmdbId = tmdbIdFromItem(s.NowPlayingItem);
      if (tmdbId == null) continue;
      const mediaType =
        jellyfinTypeToMediaType(s.NowPlayingItem.Type) ?? "movie";
      seenKeys.add(
        itemKey({
          tmdbId,
          mediaType,
          seasonNumber: s.NowPlayingItem.ParentIndexNumber ?? null,
          episodeNumber: s.NowPlayingItem.IndexNumber ?? null,
        })
      );
      const ok = await processSession(conn, s);
      if (ok) sessionCount += 1;
    }
  } catch (err) {
    const status = classifyError(err);
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.jellyfinConnection.update({
      where: { id: conn.id },
      data: {
        lastSyncedAt: new Date(),
        lastSyncStatus: status,
        lastSyncMessage: msg,
        lastSyncSessions: 0,
        lastSyncResumes: 0,
      },
    });
    return {
      ok: false,
      status,
      sessions: 0,
      resumes: 0,
      played: 0,
      errors: [msg],
      startedAt,
      finishedAt: new Date(),
    };
  }

  // Resolve the Jellyfin user for resume + recent-played data.
  const userResolution = await resolveJellyfinUserId(
    conn.serverUrl,
    conn.apiKey,
    conn.username,
    fallbackUserId
  ).catch((err) => {
    errors.push(`resolveUser: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  });

  if (!userResolution) {
    const status: JellyfinSyncStatus =
      sessionCount > 0 ? "partial" : "no_user";
    const message =
      sessionCount > 0
        ? `Recorded ${sessionCount} active session(s) but could not determine which Jellyfin user to read resume data for.`
        : "No active Jellyfin session observed and no username configured.";
    await prisma.jellyfinConnection.update({
      where: { id: conn.id },
      data: {
        lastSyncedAt: new Date(),
        lastSyncStatus: status,
        lastSyncMessage: message,
        lastSyncSessions: sessionCount,
        lastSyncResumes: 0,
      },
    });
    return {
      ok: sessionCount > 0,
      status,
      sessions: sessionCount,
      resumes: 0,
      played: 0,
      errors,
      message,
      startedAt,
      finishedAt: new Date(),
    };
  }

  try {
    const resumes = await getResumeItems(
      conn.serverUrl,
      conn.apiKey,
      userResolution.userId,
      50
    );
    for (const r of resumes) {
      const tmdbId = tmdbIdFromItem(r);
      if (tmdbId == null) continue;
      const mediaType = jellyfinTypeToMediaType(r.Type) ?? "movie";
      const key = itemKey({
        tmdbId,
        mediaType,
        seasonNumber: r.ParentIndexNumber ?? null,
        episodeNumber: r.IndexNumber ?? null,
      });
      seenKeys.add(key);
      const ok = await processStoppedItem(conn, r);
      if (ok) resumeCount += 1;
    }
  } catch (err) {
    errors.push(
      `resume: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // Finished titles leave Resume (Played=true, position 0). Import them from
  // DatePlayed so 「最近」 / completed history stays in sync with Emby.
  const lookbackStart = new Date(
    Math.min(
      Date.now() - RECENT_PLAYED_LOOKBACK_MS,
      (conn.lastSyncedAt?.getTime() ?? Date.now()) - 60 * 60 * 1000
    )
  );

  try {
    const recent = await getRecentlyPlayedItems(
      conn.serverUrl,
      conn.apiKey,
      userResolution.userId,
      50
    );
    for (const r of recent) {
      const tmdbId = tmdbIdFromItem(r);
      if (tmdbId == null) continue;
      const mediaType = jellyfinTypeToMediaType(r.Type) ?? "movie";
      const key = itemKey({
        tmdbId,
        mediaType,
        seasonNumber: r.ParentIndexNumber ?? null,
        episodeNumber: r.IndexNumber ?? null,
      });
      if (seenKeys.has(key)) continue;

      const lastPlayedRaw = r.UserData?.LastPlayedDate;
      if (!lastPlayedRaw) continue;
      const lastPlayed = new Date(lastPlayedRaw);
      if (Number.isNaN(lastPlayed.getTime()) || lastPlayed < lookbackStart) {
        continue;
      }

      const played = r.UserData?.Played === true;
      const pct = resumeProgressPct(r);
      const bucket = triageJellyfinPlayback({ progressPct: pct, played });
      // Recent-played pass is for completions (and clearing discarded). Mid
      // progress without Resume is unusual; Resume pass already covers those.
      if (bucket === "watching") continue;

      const ok = await processStoppedItem(conn, r);
      if (ok) playedCount += 1;
      seenKeys.add(key);
    }
  } catch (err) {
    errors.push(
      `recentPlayed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // Seed / refresh the Movie+Series library index used by Anticipated badges.
  // Failures here must not fail the playback sync.
  try {
    const lib = await refreshLibraryIndexForConnection({
      userId: conn.userId,
      connectionId: conn.id,
      serverUrl: conn.serverUrl,
      apiKey: conn.apiKey,
      jellyfinUserId: userResolution.userId,
    });
    if (lib.errors.length > 0) {
      errors.push(...lib.errors.slice(0, 3));
    }
  } catch (err) {
    errors.push(
      `libraryIndex: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // Decide final status.
  let status: JellyfinSyncStatus;
  let message: string;
  if (sessionCount === 0 && resumeCount === 0 && playedCount === 0) {
    status = "no_sessions";
    message =
      "No active sessions, resume items, or recent completions for this user.";
  } else if (errors.length > 0) {
    status = "partial";
    message = `Imported ${sessionCount} active + ${resumeCount} resume + ${playedCount} completed, but ${errors.length} error(s) occurred.`;
  } else {
    status = "ok";
    message = `Imported ${sessionCount} active + ${resumeCount} resume + ${playedCount} completed.`;
  }

  await prisma.jellyfinConnection.update({
    where: { id: conn.id },
    data: {
      lastSyncedAt: new Date(),
      lastSyncStatus: status,
      lastSyncMessage: message,
      lastSyncSessions: sessionCount,
      lastSyncResumes: resumeCount,
    },
  });

  return {
    ok: errors.length === 0,
    status,
    sessions: sessionCount,
    resumes: resumeCount,
    played: playedCount,
    errors,
    message,
    startedAt,
    finishedAt: new Date(),
  };
}
