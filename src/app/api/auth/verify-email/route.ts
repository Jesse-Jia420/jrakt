import { NextResponse } from "next/server";
import { consumeVerificationToken } from "@/lib/email";
import { prisma } from "@/lib/db";

/**
 * GET /api/auth/verify-email?token=...
 *
 * Consumes a 24h verification token. On success, marks the user's email
 * as verified (idempotent: a second visit with an already-consumed token
 * is treated as success and redirects to /sign-in). On failure, redirects
 * to /sign-in?verifyError=expired.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  if (!token) {
    return NextResponse.redirect(new URL("/sign-in?verifyError=missing", req.url));
  }
  const identifier = await consumeVerificationToken(token);
  if (!identifier) {
    return NextResponse.redirect(new URL("/sign-in?verifyError=expired", req.url));
  }
  // Mark verified if not already (covers re-click after success).
  await prisma.user
    .update({
      where: { email: identifier },
      data: { emailVerified: new Date() },
    })
    .catch(() => {
      // User might not exist if someone forged a token for a real email but
      // we never created a User row. consumeVerificationToken validates the
      // token, so this is just a safety net.
    });
  return NextResponse.redirect(new URL("/sign-in?verified=1", req.url));
}
