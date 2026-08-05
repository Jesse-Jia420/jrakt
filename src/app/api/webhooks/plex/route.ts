import { NextResponse } from "next/server";
import { handleWebhookEvent } from "@/lib/webhook-handler";
import { verifyWebhookSignature } from "@/lib/webhooks";

/**
 * Plex webhook receiver.
 *
 * Plex sends POST with multipart/form-data containing:
 *   - "event" (e.g. "media.play", "media.pause", "media.stop")
 *   - "Metadata" (JSON, optional)
 *
 * The HMAC signature is sent in the `X-Plex-Signature` header (lowercase hex
 * HMAC-SHA256 of the raw request body, secret = user's webhook secret).
 *
 * jrakt-specific identifiers (tmdbId / mediaType / userId) can be supplied
 * via query string: `?userId=...&tmdbId=...&mediaType=...&token=<jwt>` OR
 * via JSON body fields if the sender prefers.
 *
 * Returns 200 on receipt (Plex ignores the body but logs HTTP status).
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const userId = url.searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "missing_userId" }, { status: 400 });
  }

  const raw = await req.text();
  const sig = req.headers.get("x-plex-signature");
  const ok = await verifyWebhookSignature({
    userId,
    service: "plex",
    rawBody: raw,
    signature: sig,
  });
  if (!ok) {
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  }

  // Plex's default webhook format is multipart/form-data with a `payload`
  // field containing JSON. Try to parse as form data first, then JSON.
  let body: Record<string, unknown> = {};
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
    const params = new URLSearchParams(raw);
    for (const [k, v] of params) body[k] = v;
    if (typeof body.payload === "string") {
      try {
        const parsed = JSON.parse(body.payload);
        Object.assign(body, parsed);
      } catch {
        // payload wasn't JSON — keep as-is
      }
    }
  } else {
    try {
      body = JSON.parse(raw);
    } catch {
      // ignore
    }
  }

  const event = String(body.event ?? "");
  let action: "start" | "pause" | "stop" | null = null;
  if (event === "media.play") action = "start";
  else if (event === "media.pause") action = "pause";
  else if (event === "media.stop" || event === "media.scrobble") action = "stop";
  if (!action) {
    // Unknown event — accept silently so Plex doesn't keep retrying.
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
      source: "plex",
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("[plex-webhook]", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}