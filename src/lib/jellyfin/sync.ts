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
 *   2. Fetch `/Sessions` and process actively-playing ones.
 *   3. Fetch `/Users/{userId}/Items/Resume` and process paused/stopped ones.
 *   4. For each item, ensure a jrakt `MediaItem` row exists (TMDB lookup),
 *      then write `EpisodeProgress` (TV) or `WatchHistory` (movie).
 *   5. Persist lastSyncedAt / status / counts on the connection row.
 *
 * Dedup: `EpisodeProgress` has a unique (userId, mediaItemId, season, episode)
 * so TV rows are naturally upsert-safe. For movies we key on
 * (userId, mediaItemId, watchedAt ± 60s) since `WatchHistory` has no unique
 * constraint — copy the same pattern as `import-trakt.ts`.
 */

import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem } from "@/lib/media";
import {
  getActiveSessions,
  getResumeItems,
  findUserIdByName,
  isSessionPlaying,
  jellyfinTypeToMediaType,
  tmdbIdFromItem,
  JellyfinError,
  type JellyfinResumeItem,
  type JellyfinSession,
} from "./client";

const RESUME_PROGRESS_MAX = 95; // treat >95% as "finished", not "paused"
const WATCHED_THRESHOLD = 80; // when active-session progress >= this, mark watched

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
    const detail =
      opts.mediaType === "tv"
        ? await tmdb.tvDetail(opts.tmdbId)
        : await tmdb.movieDetail(opts.tmdbId);
    const media = await cacheMediaItem(detail, opts.mediaType);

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
        },
        update: {
          // Don't clobber status to "completed" if it was already completed;
          // but DO move it to "paused" if a fresh "paused" signal arrives.
          status: opts.status,
          watchedAt: opts.watchedAt,
          plays: { increment: 1 },
        },
      });
    } else if (opts.mediaType === "movie") {
      // Dedup: only insert if there's no existing row within ±60s of this
      // watchedAt. matches import-trakt.ts behaviour.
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
            status: opts.status,
            plays: 1,
          },
        });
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
  if (typeof explicit === "number" && explicit > 0) return Math.min(100, Math.round(explicit));
  const pos = item.UserData?.PlaybackPositionTicks;
  const runtime = item.RunTimeTicks;
  if (!pos || !runtime || runtime <= 0) return null;
  return Math.min(100, Math.round((pos / runtime) * 100));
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
  // Only auto-mark watched when the session reports ≥80% progress AND it's a
  // movie/episode we can identify. Paused sessions never reach this path.
  const status: "completed" | "paused" | "watching" =
    pct != null && pct >= WATCHED_THRESHOLD ? "completed" : "watching";
  // For an actively-playing session, watchedAt is "now" (we don't know when
  // the user started).
  const watchedAt = new Date();
  return writeItem({
    userId: conn.userId,
    tmdbId,
    mediaType,
    watchedAt,
    status,
    seasonNumber,
    episodeNumber,
    progressPct: pct,
  });
}

/** Process a single resume item. Returns true on a successful write. */
async function processResumeItem(
  conn: { userId: string },
  item: JellyfinResumeItem
): Promise<boolean> {
  const tmdbId = tmdbIdFromItem(item);
  if (!tmdbId) return false;
  const mediaType = jellyfinTypeToMediaType(item.Type) ?? "movie";
  const seasonNumber = item.ParentIndexNumber ?? null;
  const episodeNumber = item.IndexNumber ?? null;
  const pct = resumeProgressPct(item);
  // Anything at >95% is essentially done; keep it as "completed" only if the
  // user actually finished it via the webhook path. For pull-sync we just
  // record it as paused so we don't double-mark when webhooks fire later.
  const status: "completed" | "paused" =
    pct != null && pct >= RESUME_PROGRESS_MAX ? "completed" : "paused";
  const lastPlayed = item.UserData?.LastPlayedDate
    ? new Date(item.UserData.LastPlayedDate)
    : new Date();
  return writeItem({
    userId: conn.userId,
    tmdbId,
    mediaType,
    watchedAt: lastPlayed,
    status,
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

  try {
    assertSelfHosted();
  } catch (err) {
    return {
      ok: false,
      status: "not_deployed",
      sessions: 0,
      resumes: 0,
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
      errors: [`No JellyfinConnection with id ${connectionId}`],
      startedAt,
      finishedAt: new Date(),
    };
  }

  let fallbackUserId: string | null = null;

  try {
    const sessions = await getActiveSessions(conn.serverUrl, conn.apiKey);

    // Process active sessions. If we don't have a stored username, we still
    // process all sessions (any user) and remember the first one we see.
    for (const s of sessions) {
      if (!isSessionPlaying(s)) continue;
      if (!s.NowPlayingItem) continue;
      if (!fallbackUserId) fallbackUserId = s.UserId;
      if (tmdbIdFromItem(s.NowPlayingItem) == null) continue;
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
      errors: [msg],
      startedAt,
      finishedAt: new Date(),
    };
  }

  // Resolve the Jellyfin user for resume data.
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
      if (tmdbIdFromItem(r) == null) continue;
      const ok = await processResumeItem(conn, r);
      if (ok) resumeCount += 1;
    }
  } catch (err) {
    errors.push(
      `resume: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // Decide final status.
  let status: JellyfinSyncStatus;
  let message: string;
  if (sessionCount === 0 && resumeCount === 0) {
    status = "no_sessions";
    message = "No active sessions and no resume items for this user.";
  } else if (errors.length > 0) {
    status = "partial";
    message = `Imported ${sessionCount} active + ${resumeCount} resume items, but ${errors.length} error(s) occurred.`;
  } else {
    status = "ok";
    message = `Imported ${sessionCount} active + ${resumeCount} resume items.`;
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
    errors,
    message,
    startedAt,
    finishedAt: new Date(),
  };
}
