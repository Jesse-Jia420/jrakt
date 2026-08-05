import { NextResponse } from "next/server";
import { refreshAiringCache } from "@/lib/calendar";

/**
 * Protected by CRON_SECRET header (or query). Schedule every 6h on Vercel/cron.
 * Authorization: Bearer <CRON_SECRET>  OR  ?secret=<CRON_SECRET>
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
    const result = await refreshAiringCache();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ error: "refresh_failed", details: String(e) }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return POST(req);
}
