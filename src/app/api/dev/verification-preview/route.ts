import { NextResponse } from "next/server";
import { latestPreviewFor } from "@/lib/email";

/**
 * Dev-only: returns the most recent verification URL for the given email.
 * The route only resolves when SMTP is not configured (i.e. the dev
 * fallback path is active). In production, sendVerificationEmail always
 * returns ok without a previewUrl and this returns 404.
 *
 * Security: returning the URL here means anyone who can hit the dev
 * server with a guessed email can read that email's verification link.
 * This is acceptable for local dev (the URL is brand-new and within
 * 24h of expiry anyway) and the route is gated by `NODE_ENV !== "production"`.
 */
export async function GET(req: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const url = new URL(req.url);
  const email = (url.searchParams.get("email") ?? "").toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "missing_email" }, { status: 400 });
  }
  const link = await latestPreviewFor(email);
  if (!link) {
    return NextResponse.json({ error: "no_preview" }, { status: 404 });
  }
  return NextResponse.json({ url: link });
}
