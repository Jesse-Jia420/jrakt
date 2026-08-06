import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

const BodySchema = z.object({
  dryRun: z.boolean().optional().default(false),
  // When > 0, treat two rows as duplicates if their watchedAt is within
  // ±fuzzyWindowMinutes. Default 0 = exact match only.
  fuzzyWindowMinutes: z.number().int().nonnegative().optional().default(0),
});

/**
 * POST /api/sync/history/dedupe
 *
 * Body: `{ dryRun?: boolean, fuzzyWindowMinutes?: number }`.
 *
 * Deduplicates the user's WatchHistory rows.
 *
 * Default mode (fuzzyWindowMinutes=0) groups rows by (mediaItemId,
 * watchedAt) — same media, same exact timestamp — and keeps the row
 * with the smallest id (i.e. the oldest one inserted, since id is a
 * cuid with monotonic prefix). Deletes the rest.
 *
 * Fuzzy mode (fuzzyWindowMinutes>0) handles Trakt-style imports where
 * the same rewatch may show up with timestamps that differ by a few
 * seconds/minutes: rows for the same mediaItem are sorted by watchedAt
 * and any row within ±fuzzyWindowMinutes of a "kept" anchor is dropped.
 *
 * Auth: Bearer SyncToken.
 */
export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 30, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  const rows = await prisma.watchHistory.findMany({
    where: { userId: ctx.user.id },
    orderBy: [{ mediaItemId: "asc" }, { watchedAt: "asc" }, { id: "asc" }],
    select: { id: true, mediaItemId: true, watchedAt: true },
  });

  // Group by mediaItemId. Within each group, find rows whose watchedAt is
  // within fuzzyWindowMinutes of a kept anchor; the anchor is the earliest
  // watchedAt (tie-broken by id) for each "keep" cluster.
  const removedIds: string[] = [];
  const keptIds: string[] = [];

  // We walk in sorted order so the first row of each group is automatically
  // the earliest (kept).
  let currentGroup: string | null = null;
  let lastKeptAt: Date | null = null;

  const windowMs = (body.fuzzyWindowMinutes ?? 0) * 60_000;

  for (const row of rows) {
    if (row.mediaItemId !== currentGroup) {
      currentGroup = row.mediaItemId;
      lastKeptAt = null;
    }

    // Decide whether `row` is a duplicate of the previous kept anchor:
    //   - first row in a group → keep
    //   - exact-match mode (windowMs === 0) → duplicate iff watchedAt is equal
    //   - fuzzy mode (windowMs > 0) → duplicate iff within ±windowMs
    let isDuplicate: boolean;
    if (lastKeptAt === null) {
      isDuplicate = false;
    } else if (windowMs === 0) {
      isDuplicate = row.watchedAt.getTime() === lastKeptAt.getTime();
    } else {
      isDuplicate = Math.abs(row.watchedAt.getTime() - lastKeptAt.getTime()) <= windowMs;
    }

    if (isDuplicate) {
      removedIds.push(row.id);
    } else {
      keptIds.push(row.id);
      lastKeptAt = row.watchedAt;
    }
  }

  if (!body.dryRun && removedIds.length > 0) {
    await prisma.watchHistory.deleteMany({
      where: { id: { in: removedIds }, userId: ctx.user.id },
    });
  }

  return NextResponse.json({
    removed: removedIds.length,
    kept: keptIds.length,
    removedIds,
    keptSample: keptIds.slice(0, 25),
    dryRun: body.dryRun ?? false,
    fuzzyWindowMinutes: body.fuzzyWindowMinutes ?? 0,
  });
}
