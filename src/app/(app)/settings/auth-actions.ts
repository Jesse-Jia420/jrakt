"use server";

import { z } from "zod";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { issueVerificationToken, sendVerificationEmail } from "@/lib/email";

export type AuthActionResult =
  | { ok: true }
  | { ok: false; error: string };

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("not_signed_in");
  return session.user.id;
}

// --- change password -----------------------------------------------------------

const changePasswordSchema = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(8).max(200),
  confirm: z.string().min(8).max(200),
});

export async function changePassword(input: {
  current: string;
  next: string;
  confirm: string;
}): Promise<AuthActionResult> {
  const userId = await requireUserId();
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid_input" };
  }
  if (parsed.data.next !== parsed.data.confirm) {
    return { ok: false, error: "password_mismatch" };
  }
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { ok: false, error: "user_not_found" };
  if (!user.passwordHash) {
    // No password set yet (OAuth-only user). Allow setting one without
    // verifying the "current" password.
  } else {
    const ok = await bcrypt.compare(parsed.data.current, user.passwordHash);
    if (!ok) return { ok: false, error: "invalid_current_password" };
  }
  const passwordHash = await bcrypt.hash(parsed.data.next, 12);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });
  revalidatePath("/settings");
  return { ok: true };
}

// --- unlink provider -----------------------------------------------------------

export async function unlinkProvider(provider: string): Promise<AuthActionResult> {
  const userId = await requireUserId();
  if (!provider || provider === "credentials") {
    return { ok: false, error: "cannot_unlink_credentials" };
  }
  // Refuse to leave the user with no way to sign in.
  const accounts = await prisma.account.findMany({
    where: { userId },
    select: { provider: true },
  });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  const otherProviders = accounts.filter((a) => a.provider !== provider);
  if (otherProviders.length === 0 && !user?.passwordHash) {
    return { ok: false, error: "last_signin_method" };
  }
  await prisma.account.deleteMany({
    where: { userId, provider },
  });
  revalidatePath("/settings");
  return { ok: true };
}

// --- resend verification email (for signed-in unverified user) ----------------

export async function resendVerificationEmail(): Promise<
  AuthActionResult & { previewUrl?: string }
> {
  const userId = await requireUserId();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true },
  });
  if (!user?.email) return { ok: false, error: "no_email" };
  if (user.emailVerified) return { ok: true };
  const { token } = await issueVerificationToken(user.email);
  const sent = await sendVerificationEmail({ to: user.email, token });
  if (!sent.ok) return { ok: false, error: "email_send_failed" };
  return {
    ok: true,
    previewUrl: sent.ok && sent.previewUrl ? sent.previewUrl : undefined,
  };
}
