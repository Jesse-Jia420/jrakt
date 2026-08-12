import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { syncJellyfinForConnection } from "@/lib/jellyfin/sync";

/**
 * POST /api/internal/sync/jellyfin
 *
 * Auth: session-based (logged-in user). Runs a one-shot sync of the
 * given connection and returns counts. Used by the "Sync now" button on
 * /settings/jellyfin as a fallback path if the server action is unavailable
 * (e.g. when called from a route handler in a test or from a webhook).
 */
const Body = z.object({
  connectionId: z.string().min(1),
});

export async function POST(req: Request) {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    return NextResponse.json(
      { error: "Jellyfin pull sync is self-hosted only." },
      { status: 403 }
    );
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  const conn = await prisma.jellyfinConnection.findUnique({
    where: { id: body.connectionId },
    select: { userId: true },
  });
  if (!conn) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (conn.userId !== session.user.id) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  try {
    const result = await syncJellyfinForConnection(body.connectionId);
    return NextResponse.json({
      ok: result.ok,
      status: result.status,
      sessions: result.sessions,
      resumes: result.resumes,
      played: result.played,
      message: result.message,
      errors: result.errors,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
