import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getActiveSessions, JellyfinError } from "@/lib/jellyfin/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/jellyfin/sessions
 *
 * Returns the union of currently-active Jellyfin playback sessions across
 * every enabled connection for the signed-in user. The header status pill
 * polls this every 8 seconds while a session is playing or paused (and
 * throttles back to 30s when nothing is happening).
 *
 * Per-connection timeout is 5 seconds: a single slow / unreachable server
 * MUST NOT slow down the whole response. We also normalize any error from
 * one connection into "no sessions from that connection" rather than 5xx-ing
 * the route — the pill just won't show that server until it recovers.
 *
 * Shape:
 *   {
 *     sessions: [
 *       {
 *         id, connectionId, serverUrl, username, client, deviceName,
 *         mediaTitle, mediaType,
 *         seriesName, seasonNumber, episodeNumber,
 *         positionTicks, runtimeTicks, isPaused,
 *         lastActivityDate,
 *       },
 *     ],
 *   }
 *
 * Sessions without a NowPlayingItem (idle / backgrounded clients) are
 * filtered out — the pill only shows sessions that are actually playing
 * or paused on something.
 */
const PER_CONNECTION_TIMEOUT_MS = 5_000;

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { sessions: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const connections = await prisma.jellyfinConnection.findMany({
    where: { userId: session.user.id, enabled: true },
    select: {
      id: true,
      serverUrl: true,
      apiKey: true,
      username: true,
    },
  });

  if (connections.length === 0) {
    return NextResponse.json(
      { sessions: [] },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const settled = await Promise.allSettled(
    connections.map(async (conn) => {
      const sessions = await withTimeout(
        getActiveSessions(conn.serverUrl, conn.apiKey),
        PER_CONNECTION_TIMEOUT_MS,
        `Jellyfin sessions for ${conn.serverUrl}`
      );
      return { conn, sessions };
    })
  );

  const out: Array<Record<string, unknown>> = [];
  for (const result of settled) {
    if (result.status === "rejected") {
      const reason = result.reason;
      // A single bad connection must not poison the whole endpoint; just
      // skip it. Surface the error in the dev console for diagnosis.
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.warn(
          "[jellyfin/sessions] skipping connection due to error:",
          reason instanceof Error ? reason.message : reason
        );
      }
      continue;
    }
    const { conn, sessions } = result.value;
    for (const s of sessions) {
      const np = s.NowPlayingItem;
      if (!np) continue; // idle / no media → not interesting for the pill

      const seasonNumber =
        typeof np.ParentIndexNumber === "number" ? np.ParentIndexNumber : null;
      const episodeNumber =
        typeof np.IndexNumber === "number" ? np.IndexNumber : null;
      const positionTicks =
        typeof s.PlayState?.PositionTicks === "number"
          ? s.PlayState.PositionTicks
          : 0;
      const runtimeTicks =
        typeof np.RunTimeTicks === "number" ? np.RunTimeTicks : 0;
      const isPaused = !!s.PlayState?.IsPaused;

      out.push({
        id: s.Id,
        connectionId: conn.id,
        serverUrl: conn.serverUrl,
        username: s.UserName ?? conn.username ?? null,
        client: s.Client ?? null,
        deviceName: s.DeviceName ?? null,
        mediaTitle: np.Name,
        mediaType: np.Type ?? "Unknown",
        seriesName: np.SeriesName ?? null,
        seasonNumber,
        episodeNumber,
        positionTicks,
        runtimeTicks,
        isPaused,
        lastActivityDate: s.LastActivityDate ?? null,
      });
    }
  }

  return NextResponse.json(
    { sessions: out },
    { headers: { "Cache-Control": "no-store" } }
  );
}
