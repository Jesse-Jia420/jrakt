import { prisma } from "@/lib/db";
import { markScrobbleInProgress, markScrobbleWatched } from "@/lib/scrobble";
import { dispatchToUser } from "@/lib/notifications/dispatcher";

/**
 * Recording thresholds for the scrobble state machine:
 *   - < MIN_PROGRESS_TO_RECORD (5%) → don't record anything.
 *   - ≥ MIN_PROGRESS_TO_RECORD and < MIN_PROGRESS_TO_MARK_WATCHED (90%) →
 *     mark as in-progress (status="watching" or EpisodeProgress).
 *   - ≥ MIN_PROGRESS_TO_MARK_WATCHED (90%) → mark watched.
 */
const MIN_PROGRESS_TO_RECORD = 0.05;
const MIN_PROGRESS_TO_MARK_WATCHED = 0.9;

/**
 * Handle a translated webhook event from Plex / Jellyfin / Emby.
 *
 * The webhook is already normalized to:
 *   { userId, tmdbId, mediaType, seasonNumber?, episodeNumber?, action }
 * where action is "start" | "pause" | "stop".
 *
 * "start" creates a ScrobbleSession; "pause" updates progress; "stop" closes
 * the session and triages the result by progress:
 *   - < 5%  → discard (no history/progress row)
 *   - 5–90% → mark in-progress
 *   - ≥ 90% → mark watched
 */
export async function handleWebhookEvent(evt: {
  userId: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  action: "start" | "pause" | "stop";
  progress?: number;
  source: "plex" | "jellyfin" | "emby";
}): Promise<{ ok: boolean; sessionId?: string; markedWatched?: boolean; status?: "watching" | "completed" | "discarded" }> {
  if (evt.action === "start") {
    const session = await prisma.scrobbleSession.create({
      data: {
        userId: evt.userId,
        tmdbId: evt.tmdbId,
        mediaType: evt.mediaType,
        seasonNumber: evt.seasonNumber ?? null,
        episodeNumber: evt.episodeNumber ?? null,
        progress: evt.progress ?? 0,
      },
    });
    // Fire-and-forget scrobble notification.
    dispatchToUser({
      userId: evt.userId,
      kind: "scrobble",
      title: `Now playing (${evt.source})`,
      body: evt.mediaType === "tv"
        ? `S${evt.seasonNumber}E${evt.episodeNumber}`
        : `Movie`,
    }).catch((err) => console.error("[webhook] notify failed", err));
    return { ok: true, sessionId: session.id };
  }

  if (evt.action === "pause") {
    const existing = await prisma.scrobbleSession.findFirst({
      where: {
        userId: evt.userId,
        tmdbId: evt.tmdbId,
        mediaType: evt.mediaType,
        seasonNumber: evt.seasonNumber ?? null,
        episodeNumber: evt.episodeNumber ?? null,
        endedAt: null,
      },
      orderBy: { startedAt: "desc" },
    });
    if (!existing) {
      // No active session — treat as start.
      const session = await prisma.scrobbleSession.create({
        data: {
          userId: evt.userId,
          tmdbId: evt.tmdbId,
          mediaType: evt.mediaType,
          seasonNumber: evt.seasonNumber ?? null,
          episodeNumber: evt.episodeNumber ?? null,
          progress: evt.progress ?? 0,
        },
      });
      return { ok: true, sessionId: session.id };
    }
    await prisma.scrobbleSession.update({
      where: { id: existing.id },
      data: { progress: evt.progress ?? existing.progress },
    });
    return { ok: true, sessionId: existing.id };
  }

  // stop
  const existing = await prisma.scrobbleSession.findFirst({
    where: {
      userId: evt.userId,
      tmdbId: evt.tmdbId,
      mediaType: evt.mediaType,
      seasonNumber: evt.seasonNumber ?? null,
      episodeNumber: evt.episodeNumber ?? null,
      endedAt: null,
    },
    orderBy: { startedAt: "desc" },
  });

  const progress = evt.progress ?? existing?.progress ?? 0;
  let status: "watching" | "completed" | "discarded" = "discarded";
  let markedWatched = false;

  if (progress < MIN_PROGRESS_TO_RECORD) {
    // Below floor — close the session and do NOT create any history row.
    status = "discarded";
  } else if (progress < MIN_PROGRESS_TO_MARK_WATCHED) {
    // Mid-watch — persist an in-progress row.
    status = "watching";
    try {
      await markScrobbleInProgress({
        userId: evt.userId,
        tmdbId: evt.tmdbId,
        mediaType: evt.mediaType,
        seasonNumber: evt.seasonNumber,
        episodeNumber: evt.episodeNumber,
        progress,
      });
    } catch (err) {
      console.error("[webhook] markScrobbleInProgress failed", err);
    }
  } else {
    // ≥ 90% — fully watched.
    status = "completed";
    markedWatched = true;
    try {
      await markScrobbleWatched({
        userId: evt.userId,
        tmdbId: evt.tmdbId,
        mediaType: evt.mediaType,
        seasonNumber: evt.seasonNumber,
        episodeNumber: evt.episodeNumber,
        watchedAt: new Date(),
      });
    } catch (err) {
      console.error("[webhook] markScrobbleWatched failed", err);
    }
  }

  if (existing) {
    await prisma.scrobbleSession.update({
      where: { id: existing.id },
      data: {
        progress,
        endedAt: new Date(),
        markedWatched,
      },
    });
    return { ok: true, sessionId: existing.id, markedWatched, status };
  }
  return { ok: true, markedWatched, status };
}