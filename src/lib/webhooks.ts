import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";

export type WebhookService = "plex" | "jellyfin" | "emby";

export function generateWebhookSecret(service: WebhookService): { raw: string; prefix: string } {
  const raw = `whsec_${service}_` + randomBytes(24).toString("base64url");
  const prefix = raw.slice(0, 14);
  return { raw, prefix };
}

export function hmacHex(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function safeHexEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * Find a valid webhook secret for a user/service:
 *   1. Per-user WebhookSecret (preferred)
 *   2. Global WEBHOOK_SECRET env (fallback)
 */
export async function resolveSecret(userId: string, service: WebhookService): Promise<string | null> {
  const row = await prisma.webhookSecret.findUnique({
    where: { userId_service: { userId, service } },
  });
  if (row?.secret) return row.secret;
  const global = process.env.WEBHOOK_SECRET;
  return global ?? null;
}

/**
 * Verify an inbound webhook against either the per-user secret OR the env.
 * Returns true if signature matches. Fails closed on missing inputs.
 */
export async function verifyWebhookSignature(opts: {
  userId: string | null;
  service: WebhookService;
  rawBody: string;
  signature: string | null;
}): Promise<boolean> {
  const secret = await resolveSecret(opts.userId ?? "__none__", opts.service);
  if (!secret || !opts.signature) return false;
  const expected = hmacHex(opts.rawBody, secret);
  return safeHexEqual(expected, opts.signature.toLowerCase());
}