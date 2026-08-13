import { NextResponse } from "next/server";
import { consumeVerificationToken } from "@/lib/email";
import { prisma } from "@/lib/db";

/**
 * Public origin for post-verify redirects. Prefer AUTH_URL / JRAKT_URL so we
 * never bounce users to the container bind address (HOSTNAME=0.0.0.0:3000).
 */
function publicOrigin(req: Request): string {
  const fromEnv =
    process.env.JRAKT_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    process.env.NEXTAUTH_URL?.trim() ||
    "";
  if (fromEnv) return fromEnv.replace(/\/$/, "");

  const proto = req.headers.get("x-forwarded-proto");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host && !host.startsWith("0.0.0.0") && !host.startsWith("127.0.0.1")) {
    return `${proto ?? "https"}://${host}`.replace(/\/$/, "");
  }
  return "http://localhost:3000";
}

function redirectToSignIn(req: Request, query: string) {
  return NextResponse.redirect(new URL(`/sign-in?${query}`, `${publicOrigin(req)}/`));
}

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
    return redirectToSignIn(req, "verifyError=missing");
  }
  const identifier = await consumeVerificationToken(token);
  if (!identifier) {
    return redirectToSignIn(req, "verifyError=expired");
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
  return redirectToSignIn(req, "verified=1");
}
