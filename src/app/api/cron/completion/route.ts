import { NextResponse } from "next/server";
import { refreshAllCompletions } from "@/lib/completion";

/**
 * Nightly completion refresh.
 *
 * Protected by CRON_SECRET header (or query). The dedicated cron worker
 * (worker/cron-runner.ts) calls this every 24h; it can also be invoked
 * manually via curl for smoke tests:
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" \
 *        -X POST http://localhost:3000/api/cron/completion
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "cron_not_configured" }, { status: 503 });
  }
  const url = new URL(req.url);
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  const querySecret = url.searchParams.get("secret");
  if (bearer !== secret && querySecret !== secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await refreshAllCompletions();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { error: "refresh_failed", details: String(e) },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return POST(req);
}