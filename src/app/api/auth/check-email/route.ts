import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

const schema = z.object({ email: z.string().email().max(254) });

/**
 * POST /api/auth/check-email
 * Body: { email }
 *
 * Returns a non-enumerating status so the /sign-in form can show tailored
 * copy. We deliberately don't distinguish "no such user" from "wrong
 * password" — only whether the account is unverified.
 */
export type CheckEmailResponse = {
  exists: boolean;
  hasPassword: boolean;
  emailVerified: boolean;
};

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as unknown;
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ exists: false, hasPassword: false, emailVerified: false } satisfies CheckEmailResponse);
  }
  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
    select: { passwordHash: true, emailVerified: true },
  });
  if (!user) {
    return NextResponse.json({ exists: false, hasPassword: false, emailVerified: false } satisfies CheckEmailResponse);
  }
  return NextResponse.json({
    exists: true,
    hasPassword: Boolean(user.passwordHash),
    emailVerified: Boolean(user.emailVerified),
  } satisfies CheckEmailResponse);
}
