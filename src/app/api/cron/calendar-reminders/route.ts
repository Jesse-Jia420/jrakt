import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { dispatchToUser } from "@/lib/notifications/dispatcher";

/**
 * Calendar reminders cron endpoint.
 *
 * Finds every Airing row in the next hour, maps each show/movie to the
 * users tracking it (via watchlist + episode progress), and dispatches a
 * "X airs in N minutes" notification to each user's enabled calendar
 * channels. Idempotent: if called twice in the same hour, the same airings
 * match — channels should be configured to dedupe downstream.
 *
 * Auth: same CRON_SECRET pattern as /api/cron/refresh-airing.
 * Schedule: every 30 minutes from the same cron that refreshes airing data.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "cron_not_configured" }, { status: 503 });
  }
  const url = new URL(req.url);
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  const querySecret = url.searchParams.get("secret");
  if (bearer !== secret && querySecret !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const inOneHour = new Date(now.getTime() + 60 * 60 * 1000);
  const inFiveMinutes = new Date(now.getTime() + 5 * 60 * 1000);

  const airings = await prisma.airing.findMany({
    where: { date: { gte: inFiveMinutes, lte: inOneHour } },
    take: 500,
  });

  let dispatched = 0;

  for (const a of airings) {
    const minutesAway = Math.max(1, Math.round((a.date.getTime() - now.getTime()) / 60_000));

    // Resolve via the local-first dispatcher. On a cache miss the
    // dispatcher synchronously fetches from TMDB — this is acceptable
    // here because the cron processes ~500 airings and the single-flight
    // map dedupes concurrent (source, sourceId) fetches. If the upstream
    // is unavailable the dispatcher returns null and we skip.
    const { item } = await getOrFetchMediaItem(
      "tmdb",
      String(a.tmdbId),
      a.mediaType as "movie" | "tv"
    );
    if (!item) continue;

    // Find users tracking this item: anyone with it in their default list
    // (the v2 replacement for `watchlistItem`), or anyone with any
    // EpisodeProgress against it.
    const [watchlistUsers, progressUsers] = await Promise.all([
      prisma.listEntry.findMany({
        where: {
          mediaItemId: item.id,
          customList: { isDefault: true },
        },
        select: { customList: { select: { userId: true } } },
      }),
      prisma.episodeProgress.findMany({
        where: { mediaItemId: item.id },
        select: { userId: true },
        distinct: ["userId"],
      }),
    ]);
    const userIds = new Set<string>();
    for (const w of watchlistUsers) userIds.add(w.customList.userId);
    for (const p of progressUsers) userIds.add(p.userId);

    const title =
      a.mediaType === "tv"
        ? `${a.title ?? "Episode"} — S${a.seasonNumber}E${a.episodeNumber} airs in ${minutesAway}m`
        : `${a.title ?? "Movie"} releases in ${minutesAway}m`;
    const body = a.episodeTitle ? `${a.episodeTitle}` : `Airs ${a.date.toISOString()}`;

    for (const userId of userIds) {
      try {
        await dispatchToUser({ userId, kind: "calendar", title, body });
        dispatched++;
      } catch (err) {
        console.error("[calendar-reminders] dispatch failed", err);
      }
    }
  }

  return NextResponse.json({ ok: true, airings: airings.length, dispatched });
}

export async function GET(req: Request) {
  return POST(req);
}