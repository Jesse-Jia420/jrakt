import { NextResponse } from "next/server";
import { backfillMissingImdbIds } from "@/lib/imdb-metadata";

/**
 * Nightly (or on-demand) backfill of missing `MediaItem.metadata.imdb_id`.
 *
 * Protected by CRON_SECRET. The dedicated cron worker
 * (`worker/cron-runner.ts`) calls this every 24h alongside completion /
 * airing / reminders. Manual smoke test:
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" \
 *        -X POST 'http://localhost:3000/api/cron/backfill-imdb?limit=50'
 *
 * Optional query params:
 *   - limit (default 200, max 1000)
 *   - concurrency (default 4, max 8)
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

  const limitRaw = Number(url.searchParams.get("limit") ?? 200);
  const concurrencyRaw = Number(url.searchParams.get("concurrency") ?? 4);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 200;
  const concurrency = Number.isFinite(concurrencyRaw) ? concurrencyRaw : 4;

  try {
    const result = await backfillMissingImdbIds({ limit, concurrency });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { error: "backfill_failed", details: String(e) },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return POST(req);
}
