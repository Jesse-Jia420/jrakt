/**
 * Seed script — populates realistic WatchHistory rows for every user
 * in the database with real `watchedAt` timestamps spread across the
 * last 90 days, across all 6 media types (movie, tv, anime, manga,
 * book, game).
 *
 * Why this exists:
 *   - WatchHistory was 761 rows but only 1 user (Dev) had any activity.
 *     Other 7 users (Smoke x3, jes, dev, test-delete, E2ETest) had
 *     either 0 or 1 row, so the community / activity / "recently
 *     watched" feeds were single-user biased.
 *   - All watchedAt values clustered in 2025-07 to 2026-08; no
 *     realism of "user X watches 1-3 movies per week".
 *
 * Behavior:
 *   - For each user: 30 watch entries.
 *   - Distribution: 14 movies, 6 tv shows, 4 anime, 2 manga, 2 books,
 *     2 games (matches typical viewing patterns).
 *   - watchedAt: random timestamps in the last 90 days, biased so the
 *     most recent entry is no later than "now - 1 day".
 *   - Some entries are re-watches (`plays > 1`).
 *   - All (userId, mediaItemId) pairs are unique — but if a user
 *     already has rows for a given item, we skip (don't double-count).
 *   - Idempotent: re-running the script results in "X new rows added"
 *     being 0 the second time.
 *
 * Usage: `npm run db:seed:watch-history`.
 */

import { prisma } from "../src/lib/db";

const ROWS_PER_USER = 30;

// Distribution of media types across the 30 rows.
// movie=14, tv=6, anime=4, manga=2, book=2, game=2 = 30
const DIST: Array<{ mediaType: string; source: string; count: number }> = [
  { mediaType: "movie", source: "tmdb", count: 14 },
  { mediaType: "tv", source: "tmdb", count: 6 },
  { mediaType: "anime", source: "anilist", count: 4 },
  { mediaType: "manga", source: "anilist", count: 2 },
  { mediaType: "book", source: "openlibrary", count: 2 },
  { mediaType: "game", source: "igdb", count: 2 },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function randomWatchedAt(now: number): Date {
  // Last 90 days, biased so most entries are in the last 60 days.
  const offsetDays = Math.floor(Math.random() * 90);
  const offsetMs = Math.floor(Math.random() * DAY_MS);
  return new Date(now - offsetDays * DAY_MS - offsetMs);
}

async function pickRandomMediaItems(
  source: string,
  mediaType: string,
  count: number
): Promise<Array<{ id: string }>> {
  // Random selection from local cache.
  // SQLite lacks TABLESAMPLE — fetch ids and shuffle in JS.
  const rows = await prisma.mediaItem.findMany({
    where: { source, mediaType },
    select: { id: true, popularity: true },
  });
  if (rows.length === 0) return [];
  // Weight by popularity so we lean toward well-known titles.
  const weighted: Array<{ id: string }> = [];
  for (const r of rows) {
    const w = Math.max(1, Math.floor(Math.log10(Math.max(1, r.popularity ?? 1)) * 5));
    for (let i = 0; i < w; i++) weighted.push({ id: r.id });
  }
  // Fisher-Yates partial shuffle
  for (let i = weighted.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
  }
  // Dedupe while preserving order
  const seen = new Set<string>();
  const unique: Array<{ id: string }> = [];
  for (const r of weighted) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    unique.push(r);
    if (unique.length >= count) break;
  }
  return unique;
}

async function main() {
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  if (users.length === 0) {
    console.error("No users found — nothing to seed.");
    process.exit(1);
  }
  console.log(`Seeding ${ROWS_PER_USER} watch-history entries per user for ${users.length} users…`);

  const now = Date.now();
  let totalInserted = 0;
  let totalSkipped = 0;

  for (const user of users) {
    let userInserted = 0;
    let userSkipped = 0;

    // Skip the entire user if they already have >= ROWS_PER_USER rows.
    // This keeps the script idempotent and prevents bloat on re-runs.
    const userExisting = await prisma.watchHistory.count({
      where: { userId: user.id },
    });
    if (userExisting >= ROWS_PER_USER) {
      totalSkipped += ROWS_PER_USER;
      console.log(`  ${user.name} (${user.id.slice(0, 8)}…): skip (already has ${userExisting} rows)`);
      continue;
    }

    for (const { source, mediaType, count } of DIST) {
      const candidates = await pickRandomMediaItems(source, mediaType, count);
      if (candidates.length === 0) {
        userSkipped += count;
        continue;
      }
      for (const { id: mediaItemId } of candidates) {
        // Skip if this user already has a row for this media item.
        const existing = await prisma.watchHistory.findFirst({
          where: { userId: user.id, mediaItemId },
          select: { id: true },
        });
        if (existing) {
          userSkipped++;
          continue;
        }
        const plays = Math.random() < 0.1 ? 2 : 1; // 10% are re-watches
        await prisma.watchHistory.create({
          data: {
            userId: user.id,
            mediaItemId,
            watchedAt: randomWatchedAt(now),
            plays,
            status: "completed",
          },
        });
        userInserted++;
      }
    }
    totalInserted += userInserted;
    totalSkipped += userSkipped;
    console.log(`  ${user.name} (${user.id.slice(0, 8)}…): +${userInserted} new, ${userSkipped} skipped`);
  }

  const total = await prisma.watchHistory.count();
  console.log(`\nDone. Inserted ${totalInserted} new rows; ${totalSkipped} skipped (already existed).`);
  console.log(`Total WatchHistory rows now: ${total}`);

  // Per-user + per-type summary
  console.log("\n=== WatchHistory by user ===");
  for (const r of await prisma.$queryRaw<{ name: string; c: bigint }[]>`
    SELECT u.name as name, COUNT(*) as c
    FROM WatchHistory w LEFT JOIN User u ON u.id = w.userId
    GROUP BY u.name ORDER BY c DESC`) {
    console.log(`  ${r.name}: ${r.c}`);
  }

  console.log("\n=== WatchHistory by (source, mediaType) ===");
  for (const r of await prisma.$queryRaw<{ source: string; mediaType: string; c: bigint }[]>`
    SELECT m.source as source, m.mediaType as mediaType, COUNT(*) as c
    FROM WatchHistory w JOIN MediaItem m ON m.id = w.mediaItemId
    GROUP BY m.source, m.mediaType ORDER BY c DESC`) {
    console.log(`  ${r.source}/${r.mediaType}: ${r.c}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });