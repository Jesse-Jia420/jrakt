/* eslint-disable no-console */
/**
 * Smoke test for src/lib/feed.ts. Runs against a real SQLite DB
 * (`prisma/dev.db`) so we exercise the production prisma client. We
 * create a throwaway user + media items + progress rows, call
 * `getUnifiedFeed` + `getUnifiedStats` + `getUnifiedUpNext`, then
 * clean up.
 *
 * Run with `pnpm tsx scripts/feed-smoke.ts`.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const fakeUserId = `smoke-${Date.now()}`;
  await prisma.user.create({
    data: {
      id: fakeUserId,
      email: `${fakeUserId}@example.com`,
      name: "smoke",
    },
  });

  const items = await Promise.all([
    prisma.mediaItem.create({
      data: {
        tmdbId: 0,
        source: "tmdb",
        sourceId: "550",
        mediaType: "movie",
        title: "Fight Club",
        genres: JSON.stringify(["Drama", "Thriller"]),
        runtime: 139,
      },
    }),
    prisma.mediaItem.create({
      data: {
        tmdbId: 0,
        source: "tmdb",
        sourceId: "1399",
        mediaType: "tv",
        title: "Severance",
        genres: JSON.stringify(["Drama", "Sci-Fi"]),
        runtime: 45,
      },
    }),
    prisma.mediaItem.create({
      data: {
        tmdbId: 0,
        source: "anilist",
        sourceId: "21",
        mediaType: "anime",
        title: "Frieren",
        genres: JSON.stringify(["Adventure", "Drama"]),
        runtime: 24,
      },
    }),
    prisma.mediaItem.create({
      data: {
        tmdbId: 0,
        source: "anilist",
        sourceId: "30002",
        mediaType: "manga",
        title: "Berserk",
        genres: JSON.stringify(["Action", "Horror"]),
      },
    }),
    prisma.mediaItem.create({
      data: {
        tmdbId: 0,
        source: "openlibrary",
        sourceId: "OL45804W",
        mediaType: "book",
        title: "The Three-Body Problem",
        genres: JSON.stringify(["Sci-Fi"]),
        runtime: 400,
      },
    }),
    prisma.mediaItem.create({
      data: {
        tmdbId: 0,
        source: "igdb",
        sourceId: "1234",
        mediaType: "game",
        title: "Hades II",
        genres: JSON.stringify(["Action", "Roguelite"]),
      },
    }),
  ]);

  const now = Date.now();
  await Promise.all([
    prisma.watchHistory.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[0].id,
        watchedAt: new Date(now - 1000 * 60 * 60 * 24),
      },
    }),
    prisma.episodeProgress.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[1].id,
        seasonNumber: 2,
        episodeNumber: 5,
        watchedAt: new Date(now - 1000 * 60 * 60 * 48),
      },
    }),
    prisma.episodeProgress.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[2].id,
        seasonNumber: 0,
        episodeNumber: 12,
        watchedAt: new Date(now - 1000 * 60 * 60 * 72),
      },
    }),
    prisma.mangaProgress.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[3].id,
        chapter: 24,
        readAt: new Date(now - 1000 * 60 * 60 * 96),
      },
    }),
    prisma.bookProgress.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[4].id,
        status: "reading",
        currentPage: 142,
        startedAt: new Date(now - 1000 * 60 * 60 * 120),
      },
    }),
    prisma.gameProgress.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[5].id,
        status: "playing",
        hoursPlayed: 14,
        startedAt: new Date(now - 1000 * 60 * 60 * 144),
      },
    }),
    prisma.rating.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[0].id,
        score: 9,
      },
    }),
    prisma.rating.create({
      data: {
        userId: fakeUserId,
        mediaItemId: items[4].id,
        score: 8,
      },
    }),
  ]);

  const { getUnifiedFeed, getUnifiedStats, getUnifiedUpNext } = await import("../src/lib/feed");

  const feed = await getUnifiedFeed(fakeUserId, { limit: 50 });
  console.log("=== getUnifiedFeed ===");
  console.log(`got ${feed.length} items`);
  for (const f of feed) {
    console.log(
      `  [${f.kind}] ${f.title} (${f.mediaType}) — ${f.at.toISOString()}${f.rating ? " · " + f.rating + "/10" : ""}`,
    );
  }

  const stats = await getUnifiedStats(fakeUserId, "all");
  console.log("=== getUnifiedStats ===");
  console.log("totalItems:", stats.totalItems);
  console.log("totalMinutes:", stats.totalMinutes);
  console.log("averageRating.overall:", stats.averageRating.overall.toFixed(2));
  console.log("averageRating.byType:", stats.averageRating.byType);
  console.log("byMonth:", stats.byMonth);
  console.log("topGenres:", stats.topGenres.slice(0, 5));
  console.log("topRated:", stats.topRated);

  const upNext = await getUnifiedUpNext(fakeUserId);
  console.log("=== getUnifiedUpNext ===");
  for (const e of upNext) {
    console.log(`  [${e.mediaType}] ${e.title} — ${e.where}`);
  }

  // Filtered feed test.
  const movieOnly = await getUnifiedFeed(fakeUserId, { mediaType: "movie", limit: 50 });
  console.log(`=== movie-only feed: ${movieOnly.length} ===`);
  for (const f of movieOnly) {
    console.log(`  ${f.kind}: ${f.title}`);
  }

  // Cleanup.
  await prisma.rating.deleteMany({ where: { userId: fakeUserId } });
  await prisma.gameProgress.deleteMany({ where: { userId: fakeUserId } });
  await prisma.bookProgress.deleteMany({ where: { userId: fakeUserId } });
  await prisma.mangaProgress.deleteMany({ where: { userId: fakeUserId } });
  await prisma.episodeProgress.deleteMany({ where: { userId: fakeUserId } });
  await prisma.watchHistory.deleteMany({ where: { userId: fakeUserId } });
  await prisma.mediaItem.deleteMany({
    where: { id: { in: items.map((i) => i.id) } },
  });
  await prisma.user.delete({ where: { id: fakeUserId } });

  console.log("OK");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });