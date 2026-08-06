import { NextResponse } from "next/server";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { hashToken, rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { getWidgetLatest } from "@/lib/widget";

export const dynamic = "force-dynamic";

/**
 * GET /api/widget/latest
 *
 * Auth: Bearer SyncToken OR `?token=jkt_…` query string. The widget caller
 * (Apple's Scriptable) can't always add headers, so we accept the token
 * from the query string when present. The token itself is still hashed
 * with SHA-256 before lookup, identical to the Authorization path.
 *
 * Rate limit: 60 req/min per user (matches the other sync endpoints).
 *
 * Future: once SyncToken exposes a `scope` field, gate this endpoint to
 * tokens with `scope: "read"`.
 */
export async function GET(req: Request) {
  // Prefer the Authorization header — it's never logged in URLs.
  let ctx: { user: { id: string }; token: { id: string } } | null =
    (await authenticateSyncRequest()) as never;

  // Fallback to ?token=… so the widget can be configured without
  // custom-header support.
  if (!ctx) {
    const reqUrl = new URL(req.url);
    const queryToken = reqUrl.searchParams.get("token")?.trim() ?? "";
    if (queryToken) {
      const hash = hashToken(queryToken);
      const token = await prisma.syncToken.findUnique({
        where: { tokenHash: hash },
        include: { user: true },
      });
      if (token) {
        ctx = { user: token.user, token };
        prisma.syncToken
          .update({ where: { id: token.id }, data: { lastUsedAt: new Date() } })
          .catch(() => {});
      }
    }
  }

  if (!ctx) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const payload = await getWidgetLatest(ctx.user.id);
  return NextResponse.json(payload, {
    headers: {
      // Widget refreshes every ~5 min on iOS; allow lightweight caching.
      "Cache-Control": "private, max-age=60",
    },
  });
}
