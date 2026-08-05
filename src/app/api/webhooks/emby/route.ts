import { NextResponse } from "next/server";
import { handleWebhookEvent } from "@/lib/webhook-handler";
import { verifyWebhookSignature } from "@/lib/webhooks";

/**
 * Emby webhook receiver. Emby uses the same payload shape as Jellyfin for
 * most fields — the NotificationType field is the same — but it has its own
 * header convention: `X-Emby-Token` (legacy) or `Authorization`.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const userId = url.searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "missing_userId" }, { status: 400 });
  }

  const raw = await req.text();
  const sig =
    req.headers.get("x-emby-token") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    null;
  const ok = await verifyWebhookSignature({
    userId,
    service: "emby",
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

  const nt = String(body.NotificationType ?? body.event ?? "");
  let action: "start" | "pause" | "stop" | null = null;
  if (nt === "PlaybackStart" || nt === "media.play") action = "start";
  else if (nt === "PlaybackPause" || nt === "media.pause") action = "pause";
  else if (nt === "PlaybackStop" || nt === "media.stop") action = "stop";
  if (!action) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const tmdbId = Number(url.searchParams.get("tmdbId") ?? body.tmdbId ?? 0);
  const mediaTypeRaw = String(url.searchParams.get("mediaType") ?? body.mediaType ?? "movie");
  const mediaType: "movie" | "tv" = mediaTypeRaw === "tv" ? "tv" : "movie";
  const seasonNumber = url.searchParams.get("seasonNumber") ? Number(url.searchParams.get("seasonNumber")) : Number(body.seasonNumber ?? 0) || undefined;
  const episodeNumber = url.searchParams.get("episodeNumber") ? Number(url.searchParams.get("episodeNumber")) : Number(body.episodeNumber ?? 0) || undefined;
  const progress = Number(body.progress ?? 0) || 0;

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
      source: "emby",
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("[emby-webhook]", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}