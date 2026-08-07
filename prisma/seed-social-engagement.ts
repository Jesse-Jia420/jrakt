/**
 * Seed script — populates five remaining user-engagement surfaces:
 *
 *   1. EpisodeProgress
 *      Per-user, ~5 TV shows each. For each show, 3-15 episodes watched
 *      across 1-3 seasons, with watchedAt in the last 90 days.
 *      Before: only Dev user had any rows (1420 of 1420).
 *
 *   2. EpisodeRating
 *      Per-user, ~8 episode-level ratings (1-10). Optional but commonly
 *      used by TV shows where individual episodes stand out.
 *
 *   3. MediaItemNote
 *      Per-user, 5 personal notes on favorite items.
 *
 *   4. Airing
 *      Adds 30 upcoming/past airing events (movie releases, TV
 *      premieres/finales/episode releases) tied to local MediaItems.
 *      Airing covers dates in the last 30 days + next 60 days, so the
 *      calendar surface always has near-future entries.
 *
 *   5. ScrobbleSession
 *      Adds 6 in-flight scrobble sessions — partial progress on TV
 *      episodes / movies. Used by the "Continue watching" UI when
 *      Jellyfin / Netflix sync isn't actually running.
 *
 * Notes:
 *   - Friend/Follow tables do not exist in the schema, so social
 *     connections are NOT seeded here. If you want a Friendship
 *     model, add it to schema.prisma first.
 *   - Each block has an idempotency cap (per-user count) so re-runs
 *     are safe no-ops.
 *
 * Usage: `npm run db:seed:social`.
 */

import { prisma } from "../src/lib/db";

const EPISODES_PER_SHOW = 12; // max
const SHOWS_PER_USER = 5;
const RATINGS_PER_USER = 8;
const NOTES_PER_USER = 5;
const SCROBBLES_PER_USER = 1; // active session
const DAY_MS = 24 * 60 * 60 * 1000;

function randomPastDate(now: number, maxDays: number): Date {
  return new Date(now - Math.floor(Math.random() * maxDays * DAY_MS));
}

async function getTvShows(): Promise<Array<{ id: string; sourceId: string }>> {
  const rows = await prisma.mediaItem.findMany({
    where: { source: "tmdb", mediaType: "tv", title: { not: { contains: "MCPW fuzzy test" } } },
    select: { id: true, sourceId: true, popularity: true },
  });
  // Weight by popularity to lean toward known shows.
  const weighted: Array<{ id: string; sourceId: string }> = [];
  for (const r of rows) {
    const w = Math.max(1, Math.floor(Math.log10(Math.max(1, r.popularity ?? 1)) * 5));
    for (let i = 0; i < w; i++) weighted.push({ id: r.id, sourceId: r.sourceId ?? "" });
  }
  for (let i = weighted.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
  }
  const seen = new Set<string>();
  const out: Array<{ id: string; sourceId: string }> = [];
  for (const r of weighted) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    if (out.length >= 30) break; // cap so we have enough for everyone
  }
  return out;
}

async function getMovies(): Promise<Array<{ id: string; sourceId: string }>> {
  const rows = await prisma.mediaItem.findMany({
    where: { source: "tmdb", mediaType: "movie" },
    select: { id: true, sourceId: true, popularity: true },
  });
  const weighted: Array<{ id: string; sourceId: string }> = [];
  for (const r of rows) {
    const w = Math.max(1, Math.floor(Math.log10(Math.max(1, r.popularity ?? 1)) * 5));
    for (let i = 0; i < w; i++) weighted.push({ id: r.id, sourceId: r.sourceId ?? "" });
  }
  for (let i = weighted.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
  }
  const seen = new Set<string>();
  const out: Array<{ id: string; sourceId: string }> = [];
  for (const r of weighted) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    if (out.length >= 30) break;
  }
  return out;
}

// ───────────────────────────────────────────────────────────────────────
// 1. EpisodeProgress + 2. EpisodeRating
// ───────────────────────────────────────────────────────────────────────

async function seedEpisodes(now: number): Promise<{ progress: number; ratings: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true } });
  if (users.length === 0) return { progress: 0, ratings: 0, skipped: false };

  // Skip if every user already has at least 5 episode rows.
  // (Before this seed, the Dev user had 1420 rows but the other 7
  //  users had 0 — we want to balance them up.)
  const userCounts = await prisma.episodeProgress.groupBy({
    by: ["userId"],
    _count: true,
  });
  const userMap = new Map(userCounts.map((r) => [r.userId, r._count]));
  const allUsersFull = users.every((u) => (userMap.get(u.id) ?? 0) >= 5);
  if (allUsersFull) return { progress: 0, ratings: 0, skipped: true };

  const shows = await getTvShows();
  if (shows.length === 0) return { progress: 0, ratings: 0, skipped: false };

  let progressInserted = 0;
  let ratingsInserted = 0;

  for (const u of users) {
    // Pick a slice of shows for this user.
    const userShows = shows.slice(Math.floor(Math.random() * 5), Math.floor(Math.random() * 5) + SHOWS_PER_USER);

    for (const show of userShows) {
      const totalEps = 5 + Math.floor(Math.random() * (EPISODES_PER_SHOW - 5));
      // Distribute across 1-3 seasons.
      const seasonCount = 1 + Math.floor(Math.random() * 3);
      const epsPerSeason = Math.max(1, Math.floor(totalEps / seasonCount));

      let epIdx = 0;
      for (let s = 1; s <= seasonCount && epIdx < totalEps; s++) {
        for (let e = 1; e <= epsPerSeason && epIdx < totalEps; e++) {
          // Skip if already exists.
          const existing = await prisma.episodeProgress.findUnique({
            where: {
              userId_mediaItemId_seasonNumber_episodeNumber: {
                userId: u.id,
                mediaItemId: show.id,
                seasonNumber: s,
                episodeNumber: e,
              },
            },
          });
          if (!existing) {
            await prisma.episodeProgress.create({
              data: {
                userId: u.id,
                mediaItemId: show.id,
                seasonNumber: s,
                episodeNumber: e,
                watchedAt: randomPastDate(now, 90),
                plays: Math.random() < 0.05 ? 2 : 1,
                status: "completed",
              },
            });
            progressInserted++;
          }
          epIdx++;
        }
      }

      // EpisodeRating: ~RATINGS_PER_USER / SHOWS_PER_USER per show.
      const ratingCount = Math.max(1, Math.floor(RATINGS_PER_USER / SHOWS_PER_USER));
      for (let i = 0; i < ratingCount; i++) {
        const s = 1 + Math.floor(Math.random() * seasonCount);
        const e = 1 + Math.floor(Math.random() * epsPerSeason);
        const existing = await prisma.episodeRating.findUnique({
          where: {
            userId_mediaItemId_seasonNumber_episodeNumber: {
              userId: u.id,
              mediaItemId: show.id,
              seasonNumber: s,
              episodeNumber: e,
            },
          },
        });
        if (existing) continue;
        const score = 7 + Math.floor(Math.random() * 4); // 7-10
        await prisma.episodeRating.create({
          data: {
            userId: u.id,
            mediaItemId: show.id,
            seasonNumber: s,
            episodeNumber: e,
            score,
            ratedAt: randomPastDate(now, 90),
          },
        });
        ratingsInserted++;
      }
    }
  }

  return { progress: progressInserted, ratings: ratingsInserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 3. MediaItemNote
// ───────────────────────────────────────────────────────────────────────

const NOTE_BODIES = [
  "Rewatch value: high. The score for the second half hits differently.",
  "Paused at the climax — coming back to this one. Costume design is unmatched.",
  "Recommended by a friend last month. Took me a while to start. Glad I did.",
  "Watched this with the family. Lighter than my usual picks but well-crafted.",
  "Better than the rating suggests. The runtime flew by.",
  "Reading the source material next. The adaptation stays faithful to the spirit.",
  "Not sure I'll rewatch. The ending earned a long think, but the middle sagged.",
  "Came for the genre, stayed for the emotional arc. Author at peak.",
  "Saving the sequel for next weekend.",
  "Bought the artbook after finishing. World-building is exceptional.",
];

async function seedNotes(now: number): Promise<{ inserted: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true } });
  if (users.length === 0) return { inserted: 0, skipped: false };

  const totalNotes = await prisma.mediaItemNote.count();
  if (totalNotes >= NOTES_PER_USER * users.length) return { inserted: 0, skipped: true };

  const movies = await prisma.mediaItem.findMany({
    where: { mediaType: "movie" },
    select: { id: true, popularity: true },
  });
  const weighted: typeof movies = [];
  for (const r of movies) {
    const w = Math.max(1, Math.floor(Math.log10(Math.max(1, r.popularity ?? 1)) * 5));
    for (let i = 0; i < w; i++) weighted.push(r);
  }
  for (let i = weighted.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
  }
  const seen = new Set<string>();
  const picked: typeof movies = [];
  for (const r of weighted) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    picked.push(r);
    if (picked.length >= NOTES_PER_USER * users.length) break;
  }

  let inserted = 0;
  let pi = 0;
  for (const u of users) {
    for (let i = 0; i < NOTES_PER_USER && pi < picked.length; i++, pi++) {
      const existing = await prisma.mediaItemNote.findUnique({
        where: { userId_mediaItemId: { userId: u.id, mediaItemId: picked[pi].id } },
      });
      if (existing) continue;
      await prisma.mediaItemNote.create({
        data: {
          userId: u.id,
          mediaItemId: picked[pi].id,
          body: NOTE_BODIES[Math.floor(Math.random() * NOTE_BODIES.length)],
          createdAt: randomPastDate(now, 90),
        },
      });
      inserted++;
    }
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 4. Airing — upcoming + recent calendar entries
// ───────────────────────────────────────────────────────────────────────

interface AiringSeed {
  tmdbId: number;
  mediaType: "movie" | "tv";
  date: Date;
  kind: "premiere" | "finale" | "release" | "episode";
  title: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
}

async function seedAirings(now: number): Promise<{ inserted: number; skipped: boolean }> {
  const total = await prisma.airing.count();
  if (total >= 60) return { inserted: 0, skipped: true };

  const shows = await prisma.mediaItem.findMany({
    where: { source: "tmdb", mediaType: "tv", title: { not: { contains: "MCPW fuzzy test" } } },
    select: { tmdbId: true, title: true, popularity: true },
    orderBy: { popularity: "desc" },
    take: 25,
  });
  const movies = await prisma.mediaItem.findMany({
    where: { source: "tmdb", mediaType: "movie" },
    select: { tmdbId: true, title: true, popularity: true },
    orderBy: { popularity: "desc" },
    take: 25,
  });

  const seeds: AiringSeed[] = [];

  // 20 TV episode airings (mix of past + future).
  for (let i = 0; i < 20; i++) {
    const s = shows[Math.floor(Math.random() * shows.length)];
    const offsetDays = -15 + Math.floor(Math.random() * 60); // -15 to +45
    seeds.push({
      tmdbId: s.tmdbId,
      mediaType: "tv",
      date: new Date(now + offsetDays * DAY_MS),
      kind: "episode",
      title: s.title,
      seasonNumber: 1 + Math.floor(Math.random() * 3),
      episodeNumber: 1 + Math.floor(Math.random() * 12),
      episodeTitle: "Episode " + (1 + Math.floor(Math.random() * 12)),
    });
  }

  // 5 TV premieres.
  for (let i = 0; i < 5; i++) {
    const s = shows[Math.floor(Math.random() * shows.length)];
    seeds.push({
      tmdbId: s.tmdbId,
      mediaType: "tv",
      date: new Date(now + (5 + Math.floor(Math.random() * 50)) * DAY_MS),
      kind: "premiere",
      title: s.title,
      seasonNumber: 2 + Math.floor(Math.random() * 3),
      episodeNumber: 1,
      episodeTitle: "Season Premiere",
    });
  }

  // 5 movie releases.
  for (let i = 0; i < 5; i++) {
    const m = movies[Math.floor(Math.random() * movies.length)];
    seeds.push({
      tmdbId: m.tmdbId,
      mediaType: "movie",
      date: new Date(now + (-10 + Math.floor(Math.random() * 60)) * DAY_MS),
      kind: "release",
      title: m.title,
    });
  }

  // 2 finales.
  for (let i = 0; i < 2; i++) {
    const s = shows[Math.floor(Math.random() * shows.length)];
    seeds.push({
      tmdbId: s.tmdbId,
      mediaType: "tv",
      date: new Date(now + (-30 + Math.floor(Math.random() * 30)) * DAY_MS),
      kind: "finale",
      title: s.title,
      seasonNumber: 1,
      episodeNumber: 10,
      episodeTitle: "Season Finale",
    });
  }

  let inserted = 0;
  for (const a of seeds) {
    try {
      await prisma.airing.create({
        data: {
          tmdbId: a.tmdbId,
          mediaType: a.mediaType,
          date: a.date,
          kind: a.kind,
          title: a.title,
          seasonNumber: a.seasonNumber ?? 0,
          episodeNumber: a.episodeNumber ?? 0,
          episodeTitle: a.episodeTitle ?? null,
        },
      });
      inserted++;
    } catch {
      // skip duplicates (the @@unique constraint covers them)
    }
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 5. ScrobbleSession — in-flight watching
// ───────────────────────────────────────────────────────────────────────

async function seedScrobbles(now: number): Promise<{ inserted: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true } });
  if (users.length === 0) return { inserted: 0, skipped: false };

  const total = await prisma.scrobbleSession.count();
  // Allow up to one active scrobble per user (skip if at cap).
  const liveCount = await prisma.scrobbleSession.count({ where: { endedAt: null } });
  if (liveCount >= users.length) return { inserted: 0, skipped: true };

  const movies = await getMovies();
  const shows = await getTvShows();
  if (movies.length === 0 && shows.length === 0) return { inserted: 0, skipped: false };

  let inserted = 0;
  for (const u of users) {
    // Skip if user already has a live scrobble.
    const existing = await prisma.scrobbleSession.findFirst({
      where: { userId: u.id, endedAt: null },
    });
    if (existing) continue;

    // Pick a random movie or TV episode.
    const useMovie = Math.random() < 0.4;
    const item = useMovie
      ? movies[Math.floor(Math.random() * movies.length)]
      : shows[Math.floor(Math.random() * shows.length)];

    if (!item) continue;

    const tmdbId = parseInt(item.sourceId, 10);
    if (!Number.isFinite(tmdbId)) continue;

    const progress = 10 + Math.floor(Math.random() * 80); // 10..90%
    const startedAt = new Date(now - Math.floor(Math.random() * 3 * 60 * 60 * 1000)); // within last 3 hours
    await prisma.scrobbleSession.create({
      data: {
        userId: u.id,
        tmdbId,
        mediaType: useMovie ? "movie" : "tv",
        seasonNumber: useMovie ? null : 1 + Math.floor(Math.random() * 3),
        episodeNumber: useMovie ? null : 1 + Math.floor(Math.random() * 10),
        progress,
        startedAt,
        updatedAt: startedAt,
        endedAt: null,
        markedWatched: false,
      },
    });
    inserted++;
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────

async function main() {
  const now = Date.now();
  console.log("=== Seeding episode progress + ratings ===");
  const e = await seedEpisodes(now);
  console.log(`  ${e.skipped ? "skip (already full)" : `+${e.progress} progress, +${e.ratings} ratings`}`);

  console.log("\n=== Seeding media item notes ===");
  const n = await seedNotes(now);
  console.log(`  ${n.skipped ? "skip (already full)" : `+${n.inserted} notes`}`);

  console.log("\n=== Seeding airing calendar ===");
  const a = await seedAirings(now);
  console.log(`  ${a.skipped ? "skip (already full)" : `+${a.inserted} entries`}`);

  console.log("\n=== Seeding active scrobble sessions ===");
  const s = await seedScrobbles(now);
  console.log(`  ${s.skipped ? "skip (already full)" : `+${s.inserted} sessions`}`);

  console.log("\n=== Final state ===");
  const tables = ["MediaItem", "WatchHistory", "Rating", "Review", "ListEntry", "CustomList",
                  "BookProgress", "MangaProgress", "GameProgress", "Company", "CompanyCredit",
                  "EpisodeProgress", "EpisodeRating", "MediaItemNote", "Airing", "ScrobbleSession"];
  for (const t of tables) {
    const model = (prisma as any)[t.charAt(0).toLowerCase() + t.slice(1)];
    const n = await model.count();
    console.log(`  ${t.padEnd(20)} ${n}`);
  }
  console.log("\nNote: friend/follow tables are not in the schema; not seeded.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });