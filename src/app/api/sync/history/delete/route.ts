import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

const BodySchema = z.object({
  id: z.string().min(1, "id is required"),
});

/**
 * POST /api/sync/history/delete
 *
 * Body: `{ id: string }` — a WatchHistory row id.
 *
 * Deletes a single history entry that belongs to the authenticated user.
 * 404 if the row doesn't exist or doesn't belong to the user (we don't
 * distinguish — leaking "this id exists for someone else" is a privacy
 * concern).
 *
 * Auth: Bearer SyncToken (see src/lib/sync-auth).
 */
export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  const existing = await prisma.watchHistory.findUnique({
    where: { id: body.id },
    select: { userId: true },
  });
  if (!existing || existing.userId !== ctx.user.id) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  await prisma.watchHistory.delete({ where: { id: body.id } });

  return NextResponse.json({ ok: true, deleted: 1, id: body.id });
}
