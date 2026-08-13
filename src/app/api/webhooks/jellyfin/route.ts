import { NextResponse } from "next/server";
import { handleWebhookEvent } from "@/lib/webhook-handler";
import { verifyWebhookSignature } from "@/lib/webhooks";
import {
  indexFromWebhookItemAdded,
  indexFromWebhookItemDeleted,
  resolveJellyfinConnectionForWebhook,
} from "@/lib/jellyfin/library-index";

/**
 * Jellyfin webhook receiver.
 *
 * Jellyfin (via the Webhook plugin) POSTs JSON with:
 *   - NotificationType — PlaybackStart/Pause/Stop, ItemAdded, ItemDeleted, …
 *   - Item / ItemId / Provider_* fields
 *   - ServerUrl, etc.
 *
 * The HMAC signature is sent in `X-Emby-Token` (Jellyfin keeps Emby's header
 * naming for backward compat). Playback events scrobble; ItemAdded/Deleted
 * maintain the local Jellyfin library index used by Anticipated badges.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const userId = url.searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "missing_userId" }, { status: 400 });
  }

  const raw = await req.text();
  const sig = req.headers.get("x-emby-token");
  const ok = await verifyWebhookSignature({
    userId,
    service: "jellyfin",
    rawBody: raw,
    signature: sig,
  });
  if (!ok) {
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const nt = String(body.NotificationType ?? "");

  // --- Library index: ItemAdded / ItemDeleted --------------------------------
  if (nt === "ItemAdded" || nt === "ItemDeleted") {
    try {
      const serverUrlHint =
        typeof body.ServerUrl === "string"
          ? body.ServerUrl
          : typeof body.ServerURL === "string"
            ? body.ServerURL
            : null;
      const conn = await resolveJellyfinConnectionForWebhook({
        userId,
        serverUrlHint,
      });
      if (!conn) {
        return NextResponse.json({
          ok: true,
          skipped: "no_jellyfin_connection",
        });
      }

      if (nt === "ItemAdded") {
        const result = await indexFromWebhookItemAdded({
          userId,
          connectionId: conn.id,
          serverUrl: conn.serverUrl,
          apiKey: conn.apiKey,
          body,
        });
        return NextResponse.json({ ok: true, ...result });
      }

      const result = await indexFromWebhookItemDeleted({
        connectionId: conn.id,
        body,
      });
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      console.error("[jellyfin-webhook] library", err);
      return NextResponse.json({ error: String(err) }, { status: 500 });
    }
  }

  // --- Playback scrobble -----------------------------------------------------
  let action: "start" | "pause" | "stop" | null = null;
  if (nt === "PlaybackStart") action = "start";
  else if (nt === "PlaybackPause") action = "pause";
  else if (nt === "PlaybackStop") action = "stop";
  if (!action) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const tmdbId = Number(
    url.searchParams.get("tmdbId") ??
      body.tmdbId ??
      (body.ProviderIds as { Tmdb?: string } | undefined)?.Tmdb ??
      body.Provider_tmdb ??
      0
  );
  const mediaTypeRaw = String(url.searchParams.get("mediaType") ?? body.mediaType ?? "movie");
  const mediaType: "movie" | "tv" = mediaTypeRaw === "tv" ? "tv" : "movie";
  const seasonNumber = url.searchParams.get("seasonNumber")
    ? Number(url.searchParams.get("seasonNumber"))
    : Number(body.seasonNumber ?? 0) || undefined;
  const episodeNumber = url.searchParams.get("episodeNumber")
    ? Number(url.searchParams.get("episodeNumber"))
    : Number(body.episodeNumber ?? 0) || undefined;

  // Prefer an explicit progress fraction/percent; otherwise derive from ticks.
  let progress = Number(body.progress ?? body.PlaybackPositionPercentage ?? NaN);
  if (!Number.isFinite(progress)) {
    const pos = Number(body.PlaybackPositionTicks ?? body.PositionTicks ?? NaN);
    const runtime = Number(body.RunTimeTicks ?? NaN);
    progress =
      Number.isFinite(pos) && Number.isFinite(runtime) && runtime > 0
        ? pos / runtime
        : 0;
  } else if (progress > 1) {
    progress = progress / 100;
  }

  if (!tmdbId) {
    return NextResponse.json({ error: "missing_tmdbId" }, { status: 400 });
  }

  try {
    const result = await handleWebhookEvent({
      userId,
      tmdbId,
      mediaType,
      seasonNumber,
      episodeNumber,
      action,
      progress,
      source: "jellyfin",
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("[jellyfin-webhook]", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
