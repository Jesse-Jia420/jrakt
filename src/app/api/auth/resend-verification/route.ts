import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { issueVerificationToken, sendVerificationEmail } from "@/lib/email";

const schema = z.object({ email: z.string().email().max(254) });

export type ResendResponse = {
  ok: boolean;
  previewUrl?: string;
  error?: string;
};

/**
 * POST /api/auth/resend-verification
 * Issues a fresh 24h verification token and emails it. Only succeeds if
 * the user exists and is not yet verified. Rate-limit friendly: a small
 * in-memory throttle prevents hammering (60s per email).
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid_input" } satisfies ResendResponse, { status: 400 });
  }
  const lower = parsed.data.email.toLowerCase();
  if (!canResend(lower)) {
    return NextResponse.json({ ok: false, error: "rate_limited" } satisfies ResendResponse, { status: 429 });
  }
  const user = await prisma.user.findUnique({ where: { email: lower } });
  if (!user) {
    // Don't leak which emails exist — but still return ok with no preview.
    return NextResponse.json({ ok: true } satisfies ResendResponse);
  }
  if (user.emailVerified) {
    return NextResponse.json({ ok: true } satisfies ResendResponse);
  }
  const { token } = await issueVerificationToken(lower);
  const sent = await sendVerificationEmail({ to: lower, token });
  if (!sent.ok) {
    return NextResponse.json({ ok: false, error: "email_send_failed" } satisfies ResendResponse, { status: 502 });
  }
  return NextResponse.json({
    ok: true,
    previewUrl: sent.ok && sent.previewUrl ? sent.previewUrl : undefined,
  } satisfies ResendResponse);
}

// --- simple in-memory throttle -------------------------------------------------
const lastSent = new Map<string, number>();
const WINDOW_MS = 60_000;

function canResend(email: string): boolean {
  const now = Date.now();
  const last = lastSent.get(email);
  if (last && now - last < WINDOW_MS) return false;
  lastSent.set(email, now);
  // Prune to avoid leaking memory in long-running dev sessions.
  if (lastSent.size > 500) {
    const cutoff = now - WINDOW_MS * 10;
    for (const [k, t] of lastSent.entries()) if (t < cutoff) lastSent.delete(k);
  }
  return true;
}
