import { prisma } from "@/lib/db";
import { markScrobbleWatched } from "@/lib/scrobble";
import { dispatchToUser } from "@/lib/notifications/dispatcher";

/**
 * Handle a translated webhook event from Plex / Jellyfin / Emby.
 *
 * The webhook is already normalized to:
 *   { userId, tmdbId, mediaType, seasonNumber?, episodeNumber?, action }
 * where action is "start" | "pause" | "stop".
 *
 * "start" creates a ScrobbleSession; "pause" updates progress; "stop" closes
 * the session and auto-marks watched if progress >= 80%.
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
}): Promise<{ ok: boolean; sessionId?: string; markedWatched?: boolean }> {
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
  const WATCHED_THRESHOLD = 80;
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
  const shouldMark = progress >= WATCHED_THRESHOLD;

  if (shouldMark) {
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
        markedWatched: shouldMark,
      },
    });
    return { ok: true, sessionId: existing.id, markedWatched: shouldMark };
  }
  return { ok: true, markedWatched: shouldMark };
}