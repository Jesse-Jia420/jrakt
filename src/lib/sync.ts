import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateToken(): { raw: string; hash: string; prefix: string } {
  const raw = "jkt_" + randomBytes(24).toString("base64url");
  const hash = hashToken(raw);
  const prefix = raw.slice(0, 8);
  return { raw, hash, prefix };
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

// --- Tiny in-memory rate limiter ----------------------------------------------
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(userId: string, limit = 60, windowMs = 60_000): boolean {
  const now = Date.now();
  const b = buckets.get(userId);
  if (!b || b.resetAt < now) {
    buckets.set(userId, { count: 1, resetAt: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}