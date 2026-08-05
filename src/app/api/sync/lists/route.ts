import { NextResponse } from "next/server";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

/**
 * GET /api/sync/lists
 *
 * Returns the current user's custom lists (id, name, itemCount,
 * updatedAt). Uses the same SyncToken auth as the other sync endpoints so
 * MCP clients can list the user's collections without needing a session.
 *
 * Auth: Bearer SyncToken (see src/lib/sync-auth).
 */
export async function GET() {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const rows = await prisma.customList.findMany({
    where: { userId: ctx.user.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { entries: true } } },
  });

  const items = rows.map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description ?? undefined,
    isPublic: l.isPublic,
    itemCount: l._count.entries,
    updatedAt: l.createdAt.toISOString(),
  }));

  return NextResponse.json({ items, count: items.length });
}