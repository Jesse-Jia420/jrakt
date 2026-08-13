import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { isEmailSignupEnabled } from "@/lib/auth";
import { issueVerificationToken, sendVerificationEmail } from "@/lib/email";

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
});

export type RegisterResponse = {
  ok: boolean;
  error?: string;
  previewUrl?: string;
  alreadyVerified?: boolean;
};

/**
 * POST /api/auth/register — create a new email/password account and email
 * a verification link. Idempotent against existing verified users (returns
 * ok=false / alreadyVerified). Idempotent against existing unverified users
 * (re-issues token + re-sends mail). Caller is responsible for redirecting
 * the browser to /check-email after a successful response.
 */
export async function POST(req: Request) {
  if (!isEmailSignupEnabled()) {
    return json({ ok: false, error: "signup_disabled" }, 403);
  }
  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return json({ ok: false, error: "invalid_input" }, 400);
  }
  const { name, email, password } = parsed.data;
  const lower = email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: lower } });
  if (existing && existing.emailVerified) {
    return json({ ok: false, error: "email_taken", alreadyVerified: true }, 409);
  }
  const passwordHash = await bcrypt.hash(password, 12);
  if (!existing) {
    const baseUsername = lower.split("@")[0].replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || "user";
    await prisma.user.create({
      data: {
        email: lower,
        name,
        username: await uniqueUsername(baseUsername),
        passwordHash,
      },
    });
  } else {
    await prisma.user.update({
      where: { id: existing.id },
      data: { name, passwordHash },
    });
  }
  const { token } = await issueVerificationToken(lower);
  const sent = await sendVerificationEmail({ to: lower, token });
  if (!sent.ok) {
    console.error(`[register] email_send_failed for ${lower}: ${sent.reason}`);
    return json({ ok: false, error: "email_send_failed" }, 502);
  }
  return json({
    ok: true,
    previewUrl: sent.ok && sent.previewUrl ? sent.previewUrl : undefined,
  });
}

function json(payload: RegisterResponse, status = 200) {
  return NextResponse.json(payload, { status });
}

async function uniqueUsername(base: string): Promise<string> {
  // Try base, base-2, base-3, ... until we find a free one. Bounded loop.
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const taken = await prisma.user.findUnique({ where: { username: candidate } });
    if (!taken) return candidate;
  }
  return `${base}-${Date.now()}`;
}
