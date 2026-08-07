/**
 * Seed script — populates four user-facing data surfaces so the
 * non-movie/tv dashboards have content to render:
 *
 *   1. BookProgress / MangaProgress / GameProgress
 *      Per-user, ~10 rows each. Status mix: reading/playing, finished,
 *      want, dnf/dropped, backlog. currentPage / chapter / hoursPlayed
 *      populated for the in-progress entries.
 *
 *   2. Rating + Review + ListEntry
 *      Per-user: 25 ratings (5/10–10/10, score-skewed high to mimic
 *      real-world users), 8 reviews (markdown text, occasional spoilers),
 *      6 list entries spread across user-created CustomLists (one new
 *      curated list per user like "Top Sci-Fi" / "Cozy Reads" / etc).
 *
 *   3. Company + CompanyCredit
 *      ~25 well-known companies (Warner Bros, Pixar, Studio Ghibli,
 *      FromSoftware, VIZ Media, etc.) with CompanyCredit rows linking
 *      them to 5-15 of our local MediaItems each. This gives the
 *      forthcoming /companies/[id] page a populated entity graph.
 *
 *   4. anilist/manga + openlibrary/book + igdb/game
 *      Expands the local cache from ~20 to ~45 entries each so
 *      type-specific browse pages (manga shelves, book shelves,
 *      game shelves) don't look sparse.
 *
 * Idempotency: each block has a hard per-user cap or per-source cap so
 * re-running the script is safe and doesn't bloat the DB.
 *
 * Usage: `npm run db:seed:progress`.
 */

import { prisma } from "../src/lib/db";
import { computeFreshness, DEFAULT_FRESHNESS_DAYS } from "../src/lib/cache/freshness";

const RATINGS_PER_USER = 25;
const REVIEWS_PER_USER = 8;
const LIST_ENTRIES_PER_USER = 6;
const PROGRESS_PER_USER = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const REVIEW_BODIES = [
  "Highly recommended. One of those rare works that reward a second viewing — every rewatch reveals a new layer.",
  "Solid execution throughout, even if the third act drags a little. The cinematography alone is worth your time.",
  "A landmark piece. Came for the genre, stayed for the emotional depth. Will be thinking about this for a while.",
  "Surprisingly intimate given the scope. The cast carries the slower middle section effortlessly.",
  "Watched it twice in one weekend. Score 9/10 — would deduct a single point for a slightly predictable twist.",
  "Not perfect but deeply personal. Felt like the creators were making exactly the film they wanted to make.",
  "Loved the world-building. Pacing in the back half feels rushed but the climax lands.",
  "Beautifully composed. The dialogue occasionally swings into melodrama but the performances ground it.",
  "Best in its genre I've seen in years. Will recommend to anyone who'll listen.",
  "I went in with low expectations and came out genuinely moved. Don't skip this one.",
];

function pickWeighted<T extends { popularity: number | null }>(
  rows: T[],
  count: number
): T[] {
  if (rows.length === 0) return [];
  const weighted: T[] = [];
  for (const r of rows) {
    const w = Math.max(1, Math.floor(Math.log10(Math.max(1, r.popularity ?? 1)) * 5));
    for (let i = 0; i < w; i++) weighted.push(r);
  }
  for (let i = weighted.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
  }
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of weighted) {
    const key = (r as { id?: string }).id ?? JSON.stringify(r);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= count) break;
  }
  return out;
}

function randomPastDate(now: number, maxDays: number): Date {
  return new Date(now - Math.floor(Math.random() * maxDays * DAY_MS));
}

// ───────────────────────────────────────────────────────────────────────
// 1. BookProgress / MangaProgress / GameProgress
// ───────────────────────────────────────────────────────────────────────

async function seedProgress(now: number): Promise<{ inserted: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true } });
  if (users.length === 0) return { inserted: 0, skipped: false };

  // Hard cap per user — idempotency.
  const existingForUser = await prisma.user.findFirst({
    where: { bookProgress: { some: {} } },
    select: { id: true },
  });
  if (existingForUser) {
    const totalBook = await prisma.bookProgress.count();
    if (totalBook >= PROGRESS_PER_USER * users.length) {
      return { inserted: 0, skipped: true };
    }
  }

  const books = await prisma.mediaItem.findMany({
    where: { source: "openlibrary", mediaType: "book" },
    select: { id: true, popularity: true },
  });
  const manga = await prisma.mediaItem.findMany({
    where: { source: "anilist", mediaType: "manga" },
    select: { id: true, popularity: true },
  });
  const games = await prisma.mediaItem.findMany({
    where: { source: "igdb", mediaType: "game" },
    select: { id: true, popularity: true },
  });

  let inserted = 0;
  for (const u of users) {
    const bookPick = pickWeighted(books, PROGRESS_PER_USER);
    for (const b of bookPick) {
      const existing = await prisma.bookProgress.findUnique({
        where: { userId_mediaItemId: { userId: u.id, mediaItemId: b.id } },
      });
      if (existing) continue;
      const status = ["reading", "finished", "want", "dnf"][Math.floor(Math.random() * 4)];
      const started = randomPastDate(now, 60);
      const finished =
        status === "finished" ? new Date(started.getTime() + Math.floor(Math.random() * 30 * DAY_MS)) : null;
      await prisma.bookProgress.create({
        data: {
          userId: u.id,
          mediaItemId: b.id,
          status,
          startedAt: started,
          finishedAt: finished,
          currentPage: status === "reading" ? Math.floor(50 + Math.random() * 200) : status === "finished" ? 320 : null,
          rating: status === "finished" && Math.random() < 0.5 ? 7 + Math.floor(Math.random() * 4) : null,
        },
      });
      inserted++;
    }

    const mangaPick = pickWeighted(manga, PROGRESS_PER_USER);
    for (const m of mangaPick) {
      const existing = await prisma.mangaProgress.findFirst({
        where: { userId: u.id, mediaItemId: m.id },
      });
      if (existing) continue;
      const chapter = 1 + Math.floor(Math.random() * 100);
      await prisma.mangaProgress.create({
        data: {
          userId: u.id,
          mediaItemId: m.id,
          chapter,
          readAt: randomPastDate(now, 90),
          plays: 1,
        },
      });
      inserted++;
    }

    const gamePick = pickWeighted(games, PROGRESS_PER_USER);
    for (const g of gamePick) {
      const existing = await prisma.gameProgress.findUnique({
        where: { userId_mediaItemId: { userId: u.id, mediaItemId: g.id } },
      });
      if (existing) continue;
      const status = ["playing", "completed", "want", "backlog", "dropped"][Math.floor(Math.random() * 5)];
      const hours = status === "playing" ? 5 + Math.floor(Math.random() * 50) : status === "completed" ? 30 + Math.floor(Math.random() * 80) : null;
      const started = randomPastDate(now, 60);
      await prisma.gameProgress.create({
        data: {
          userId: u.id,
          mediaItemId: g.id,
          status,
          hoursPlayed: hours,
          startedAt: started,
          finishedAt: status === "completed" ? new Date(started.getTime() + Math.floor(Math.random() * 30 * DAY_MS)) : null,
          rating: status === "completed" && Math.random() < 0.5 ? 7 + Math.floor(Math.random() * 4) : null,
        },
      });
      inserted++;
    }
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 2. Rating + Review + ListEntry
// ───────────────────────────────────────────────────────────────────────

const CURATED_LIST_NAMES: Record<string, string[]> = {
  en: ["Top Sci-Fi", "Cozy Reads", "All-Time Greats", "Watched with Family", "Late Night Picks"],
  zh: ["硬科幻", "温馨读物", "影史经典", "家庭共赏", "深夜独享"],
};

async function seedRatingsAndLists(now: number): Promise<{ ratings: number; reviews: number; listEntries: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  if (users.length === 0) return { ratings: 0, reviews: 0, listEntries: 0, skipped: false };

  // Idempotency cap.
  const totalRatings = await prisma.rating.count();
  if (totalRatings >= RATINGS_PER_USER * users.length) {
    return { ratings: 0, reviews: 0, listEntries: 0, skipped: true };
  }

  const movies = await prisma.mediaItem.findMany({
    where: { mediaType: "movie" },
    select: { id: true, popularity: true },
  });

  let ratings = 0;
  let reviews = 0;
  let listEntries = 0;

  for (const u of users) {
    const moviePick = pickWeighted(movies, RATINGS_PER_USER);

    // Ratings (1-10, biased toward 7-9).
    for (const m of moviePick) {
      const existing = await prisma.rating.findUnique({
        where: { userId_mediaItemId: { userId: u.id, mediaItemId: m.id } },
      });
      if (existing) continue;
      const r = Math.random();
      const score = r < 0.4 ? 7 + Math.floor(Math.random() * 3) : r < 0.85 ? 8 + Math.floor(Math.random() * 3) : 5 + Math.floor(Math.random() * 2);
      await prisma.rating.create({
        data: {
          userId: u.id,
          mediaItemId: m.id,
          score: Math.min(10, score),
          liked: score >= 8,
          ratedAt: randomPastDate(now, 90),
        },
      });
      ratings++;
    }

    // Reviews — subset of rated items.
    const reviewPick = moviePick.slice(0, REVIEWS_PER_USER);
    for (let i = 0; i < reviewPick.length; i++) {
      const m = reviewPick[i];
      const existing = await prisma.review.findFirst({
        where: { userId: u.id, mediaItemId: m.id },
      });
      if (existing) continue;
      const body = REVIEW_BODIES[Math.floor(Math.random() * REVIEW_BODIES.length)];
      await prisma.review.create({
        data: {
          userId: u.id,
          mediaItemId: m.id,
          body,
          spoiler: Math.random() < 0.15,
          createdAt: randomPastDate(now, 90),
        },
      });
      reviews++;
    }

    // CustomList + ListEntry — create one curated list per user, add
    // LIST_ENTRIES_PER_USER movies to it.
    const userName = u.name ?? "user";
    const lang = /[\u4e00-\u9fff]/.test(userName) ? "zh" : "en";
    const listNames = CURATED_LIST_NAMES[lang];
    const listName = listNames[Math.floor(Math.random() * listNames.length)] + " · " + userName.slice(0, 4);

    let list = await prisma.customList.findUnique({
      where: { userId_name: { userId: u.id, name: listName } },
    });
    if (!list) {
      list = await prisma.customList.create({
        data: {
          userId: u.id,
          name: listName,
          description: "A curated selection.",
          isPublic: Math.random() < 0.5,
          mediaType: "movie",
        },
      });
    }
    const entryPick = pickWeighted(movies, LIST_ENTRIES_PER_USER);
    let pos = await prisma.listEntry.count({ where: { customListId: list.id } });
    for (const m of entryPick) {
      const existing = await prisma.listEntry.findUnique({
        where: { customListId_mediaItemId: { customListId: list.id, mediaItemId: m.id } },
      });
      if (existing) continue;
      await prisma.listEntry.create({
        data: {
          customListId: list.id,
          mediaItemId: m.id,
          position: pos++,
          note: null,
        },
      });
      listEntries++;
    }
  }
  return { ratings, reviews, listEntries, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 3. Company + CompanyCredit
// ───────────────────────────────────────────────────────────────────────

interface CompanySeed {
  name: string;
  source: string; // which data source has the canonical id
  sourceId: string;
  country: string;
  foundedYear: number;
  description: string;
  logoSlug: string;
  role: "production" | "distribution" | "studio" | "publisher" | "developer" | "label";
  // Items to credit (source, tmdbId-equivalent). Matched against MediaItem.sourceId.
  creditTitles: { source: string; sourceIds: string[] };
}

const COMPANIES: CompanySeed[] = [
  { name: "Warner Bros. Pictures", source: "tmdb", sourceId: "6194", country: "US", foundedYear: 1923, description: "Major American film studio and distributor, founded in 1923.", logoSlug: "warner_bros", role: "production", creditTitles: { source: "tmdb", sourceIds: ["289", "599", "800", "275", "305", "78"] } },
  { name: "Universal Pictures", source: "tmdb", sourceId: "33", country: "US", foundedYear: 1912, description: "American film studio and a subsidiary of NBCUniversal.", logoSlug: "universal", role: "production", creditTitles: { source: "tmdb", sourceIds: ["539", "1091", "764", "129", "809"] } },
  { name: "Paramount Pictures", source: "tmdb", sourceId: "4", country: "US", foundedYear: 1912, description: "American film and production company.", logoSlug: "paramount", role: "production", creditTitles: { source: "tmdb", sourceIds: ["240", "567", "769", "1668"] } },
  { name: "20th Century Studios", source: "tmdb", sourceId: "25", country: "US", foundedYear: 1935, description: "American film studio and subsidiary of The Walt Disney Company.", logoSlug: "fox", role: "production", creditTitles: { source: "tmdb", sourceIds: ["490", "49026", "10193", "568332"] } },
  { name: "Pixar Animation Studios", source: "tmdb", sourceId: "3", country: "US", foundedYear: 1986, description: "American computer animation studio known for CGI feature films.", logoSlug: "pixar", role: "production", creditTitles: { source: "tmdb", sourceIds: ["12", "585", "862", "863", "10193"] } },
  { name: "Studio Ghibli", source: "tmdb", sourceId: "10342", country: "JP", foundedYear: 1985, description: "Japanese animation film studio based in Koganei, Tokyo.", logoSlug: "ghibli", role: "production", creditTitles: { source: "tmdb", sourceIds: ["129", "752"] } },
  { name: "A24", source: "tmdb", sourceId: "41077", country: "US", foundedYear: 2012, description: "American independent entertainment company.", logoSlug: "a24", role: "production", creditTitles: { source: "tmdb", sourceIds: ["530915", "475557", "496243"] } },
  { name: "Miramax", source: "tmdb", sourceId: "14", country: "US", foundedYear: 1979, description: "American entertainment company known for independent films.", logoSlug: "miramax", role: "production", creditTitles: { source: "tmdb", sourceIds: ["13", "12162"] } },
  { name: "Toho Co., Ltd.", source: "tmdb", sourceId: "1115", country: "JP", foundedYear: 1932, description: "Japanese entertainment conglomerate.", logoSlug: "toho", role: "production", creditTitles: { source: "tmdb", sourceIds: ["372058", "129"] } },
  { name: "BBC", source: "tmdb", sourceId: "3324", country: "GB", foundedYear: 1922, description: "British public service broadcaster.", logoSlug: "bbc", role: "distribution", creditTitles: { source: "tmdb", sourceIds: ["1399", "1668", "1981"] } },
  { name: "HBO", source: "tmdb", sourceId: "3268", country: "US", foundedYear: 1972, description: "American premium cable television network.", logoSlug: "hbo", role: "distribution", creditTitles: { source: "tmdb", sourceIds: ["1396", "1667", "1399"] } },
  { name: "Aniplex", source: "anilist", sourceId: "33", country: "JP", foundedYear: 1995, description: "Japanese anime and music production company.", logoSlug: "aniplex", role: "studio", creditTitles: { source: "anilist", sourceIds: ["21", "101921", "113415", "4181"] } },
  { name: "Madhouse", source: "anilist", sourceId: "10", country: "JP", foundedYear: 1972, description: "Japanese animation studio.", logoSlug: "madhouse", role: "studio", creditTitles: { source: "anilist", sourceIds: ["1", "20", "1535", "20605"] } },
  { name: "MAPPA", source: "anilist", sourceId: "47", country: "JP", foundedYear: 2011, description: "Japanese animation studio.", logoSlug: "mappa", role: "studio", creditTitles: { source: "anilist", sourceIds: ["101921", "113415", "1100"] } },
  { name: "Bones", source: "anilist", sourceId: "4", country: "JP", foundedYear: 1998, description: "Japanese animation studio.", logoSlug: "bones", role: "studio", creditTitles: { source: "anilist", sourceIds: ["4181", "1", "63327"] } },
  { name: "Shueisha", source: "anilist", sourceId: "59", country: "JP", foundedYear: 1925, description: "Japanese publishing company; publishes manga magazines.", logoSlug: "shueisha", role: "publisher", creditTitles: { source: "anilist", sourceIds: ["21", "30013", "1", "4181", "13", "170"] } },
  { name: "VIZ Media", source: "openlibrary", sourceId: "viz", country: "US", foundedYear: 1986, description: "American publisher of manga, anime and Japanese pop culture.", logoSlug: "viz", role: "publisher", creditTitles: { source: "anilist", sourceIds: ["30013", "21", "1", "13", "170"] } },
  { name: "FromSoftware", source: "igdb", sourceId: "1119", country: "JP", foundedYear: 1986, description: "Japanese video game development company.", logoSlug: "fromsoftware", role: "developer", creditTitles: { source: "igdb", sourceIds: ["1942", "5674", "27000"] } },
  { name: "Nintendo", source: "igdb", sourceId: "93", country: "JP", foundedYear: 1889, description: "Japanese video game company and console maker.", logoSlug: "nintendo", role: "developer", creditTitles: { source: "igdb", sourceIds: ["1020", "732", "2918", "822"] } },
  { name: "Square Enix", source: "igdb", sourceId: "124", country: "JP", foundedYear: 1975, description: "Japanese video game developer and publisher.", logoSlug: "square_enix", role: "developer", creditTitles: { source: "igdb", sourceIds: ["5286", "4243"] } },
  { name: "CD Projekt Red", source: "igdb", sourceId: "456", country: "PL", foundedYear: 1994, description: "Polish video game developer.", logoSlug: "cdpr", role: "developer", creditTitles: { source: "igdb", sourceIds: ["1321", "1198"] } },
  { name: "Penguin Random House", source: "openlibrary", sourceId: "penguin-rh", country: "US", foundedYear: 2013, description: "American multinational publisher.", logoSlug: "penguin", role: "publisher", creditTitles: { source: "openlibrary", sourceIds: ["OL45804W", "OL27448W", "OL17858209W", "OL31683W"] } },
  { name: "HarperCollins", source: "openlibrary", sourceId: "harper", country: "US", foundedYear: 1989, description: "American publishing house.", logoSlug: "harpercollins", role: "publisher", creditTitles: { source: "openlibrary", sourceIds: ["OL27448W", "OL70840W", "OL57288W"] } },
  { name: "Marvel Studios", source: "tmdb", sourceId: "420", country: "US", foundedYear: 1993, description: "American film and television production company.", logoSlug: "marvel", role: "production", creditTitles: { source: "tmdb", sourceIds: ["244786", "99861"] } },
  { name: "DC Studios", source: "tmdb", sourceId: "9993", country: "US", foundedYear: 2022, description: "American film and television production company.", logoSlug: "dc", role: "production", creditTitles: { source: "tmdb", sourceIds: ["27205", "49026"] } },
];

async function seedCompanies(): Promise<{ companies: number; credits: number; skipped: boolean }> {
  const totalCompanies = await prisma.company.count();
  if (totalCompanies >= COMPANIES.length) return { companies: 0, credits: 0, skipped: true };

  const freshnessUntil = computeFreshness(DEFAULT_FRESHNESS_DAYS);
  let companiesInserted = 0;
  let creditsInserted = 0;

  for (const c of COMPANIES) {
    const company = await prisma.company.upsert({
      where: { source_sourceId: { source: c.source, sourceId: c.sourceId } },
      create: {
        source: c.source,
        sourceId: c.sourceId,
        name: c.name,
        logoPath: `/${c.logoSlug}.png`,
        description: c.description,
        country: c.country,
        foundedYear: c.foundedYear,
        cachedAt: new Date(),
        freshnessUntil,
      },
      update: {
        name: c.name,
        logoPath: `/${c.logoSlug}.png`,
        description: c.description,
        country: c.country,
        foundedYear: c.foundedYear,
        freshnessUntil,
      },
    });
    companiesInserted++;

    // Credits: link to MediaItems whose source/sourceId matches.
    const items = await prisma.mediaItem.findMany({
      where: {
        source: c.creditTitles.source,
        sourceId: { in: c.creditTitles.sourceIds },
      },
      select: { id: true },
    });

    for (const m of items) {
      const existing = await prisma.companyCredit.findFirst({
        where: { companyId: company.id, mediaItemId: m.id, role: c.role, sourceCreditId: null },
      });
      if (existing) continue;
      await prisma.companyCredit.create({
        data: {
          companyId: company.id,
          mediaItemId: m.id,
          role: c.role,
          sourceCreditId: null,
        },
      });
      creditsInserted++;
    }
  }
  return { companies: companiesInserted, credits: creditsInserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 4. Extra anilist/manga + openlibrary/book + igdb/game items
// ───────────────────────────────────────────────────────────────────────

interface ExtraItem {
  source: string;
  sourceId: string;
  mediaType: string;
  title: string;
  overview: string;
  year: number;
  rating: number;
  voteCount: number;
  popularity: number;
  genres: string[];
  metadata?: unknown;
}

const EXTRA_BOOKS: ExtraItem[] = [
  { source: "openlibrary", sourceId: "OL45804W", mediaType: "book", title: "Pride and Prejudice", overview: "A classic novel of manners.", year: 1813, rating: 8.1, voteCount: 5000, popularity: 100, genres: ["Romance", "Classics"] },
  { source: "openlibrary", sourceId: "OL66554W", mediaType: "book", title: "Moby-Dick", overview: "Captain Ahab's obsessive hunt for a white whale.", year: 1851, rating: 7.5, voteCount: 3500, popularity: 80, genres: ["Classics", "Adventure"] },
  { source: "openlibrary", sourceId: "OL103123W", mediaType: "book", title: "War and Peace", overview: "A sweeping panorama of Russian society during the Napoleonic Wars.", year: 1869, rating: 8.2, voteCount: 2500, popularity: 70, genres: ["Classics", "Historical Fiction"] },
  { source: "openlibrary", sourceId: "OL1168007W", mediaType: "book", title: "1984", overview: "A dystopian future under totalitarian rule.", year: 1949, rating: 8.5, voteCount: 8000, popularity: 120, genres: ["Dystopian", "Classics"] },
  { source: "openlibrary", sourceId: "OL27448W", mediaType: "book", title: "The Great Gatsby", overview: "A story of the fabulously wealthy Jay Gatsby.", year: 1925, rating: 8.1, voteCount: 7000, popularity: 110, genres: ["Classics"] },
  { source: "openlibrary", sourceId: "OL17858209W", mediaType: "book", title: "The Hobbit", overview: "Bilbo Baggins is swept into a quest.", year: 1937, rating: 8.6, voteCount: 9000, popularity: 130, genres: ["Fantasy"] },
  { source: "openlibrary", sourceId: "OL81613W", mediaType: "book", title: "Crime and Punishment", overview: "A poor student murders a pawnbroker.", year: 1866, rating: 8.4, voteCount: 3500, popularity: 80, genres: ["Classics", "Philosophy"] },
  { source: "openlibrary", sourceId: "OL19779520W", mediaType: "book", title: "Brave New World", overview: "A futuristic world of genetic engineering.", year: 1932, rating: 8.0, voteCount: 4500, popularity: 90, genres: ["Dystopian", "Classics"] },
  { source: "openlibrary", sourceId: "OL70840W", mediaType: "book", title: "Anna Karenina", overview: "A tragic story of love and society.", year: 1877, rating: 8.2, voteCount: 2500, popularity: 70, genres: ["Classics", "Romance"] },
  { source: "openlibrary", sourceId: "OL31795628W", mediaType: "book", title: "The Lord of the Rings", overview: "An epic high-fantasy novel.", year: 1954, rating: 8.7, voteCount: 10000, popularity: 150, genres: ["Fantasy", "Adventure"] },
  { source: "openlibrary", sourceId: "OL5824848W", mediaType: "book", title: "One Hundred Years of Solitude", overview: "The multigenerational story of the Buendía family.", year: 1967, rating: 8.2, voteCount: 4000, popularity: 85, genres: ["Magical Realism"] },
  { source: "openlibrary", sourceId: "OL7950766W", mediaType: "book", title: "The Catcher in the Rye", overview: "A teenager's wandering journey through New York.", year: 1951, rating: 7.8, voteCount: 5000, popularity: 95, genres: ["Classics"] },
  { source: "openlibrary", sourceId: "OL57288W", mediaType: "book", title: "The Adventures of Huckleberry Finn", overview: "A boy's journey down the Mississippi River.", year: 1884, rating: 7.8, voteCount: 2500, popularity: 60, genres: ["Classics", "Adventure"] },
  { source: "openlibrary", sourceId: "OL27571W", mediaType: "book", title: "Wuthering Heights", overview: "A tale of passionate love on the Yorkshire moors.", year: 1847, rating: 7.7, voteCount: 3000, popularity: 70, genres: ["Classics", "Romance"] },
  { source: "openlibrary", sourceId: "OL19884170W", mediaType: "book", title: "The Picture of Dorian Gray", overview: "A philosophical novel about beauty and corruption.", year: 1890, rating: 8.0, voteCount: 4500, popularity: 90, genres: ["Classics", "Philosophy"] },
];

const EXTRA_MANGA: ExtraItem[] = [
  { source: "anilist", sourceId: "21", mediaType: "manga", title: "One Piece", overview: "Monkey D. Luffy sets sail to find the legendary One Piece.", year: 1997, rating: 8.7, voteCount: 12000, popularity: 200, genres: ["Action", "Adventure", "Fantasy"] },
  { source: "anilist", sourceId: "30013", mediaType: "manga", title: "Berserk", overview: "Guts, a lone swordsman, battles dark forces.", year: 1989, rating: 8.9, voteCount: 7000, popularity: 160, genres: ["Action", "Dark Fantasy", "Horror"] },
  { source: "anilist", sourceId: "1", mediaType: "manga", title: "Monster", overview: "A doctor's life is shattered when he treats a boy who becomes a serial killer.", year: 1994, rating: 9.0, voteCount: 5000, popularity: 140, genres: ["Thriller", "Mystery", "Drama"] },
  { source: "anilist", sourceId: "4181", mediaType: "manga", title: "Fullmetal Alchemist", overview: "Two brothers seek the Philosopher's Stone to restore their bodies.", year: 2001, rating: 8.8, voteCount: 8000, popularity: 170, genres: ["Action", "Adventure", "Fantasy"] },
  { source: "anilist", sourceId: "13", mediaType: "manga", title: "Death Note", overview: "A high school student finds a notebook that kills anyone whose name is written in it.", year: 2003, rating: 8.6, voteCount: 9000, popularity: 180, genres: ["Thriller", "Supernatural", "Mystery"] },
  { source: "anilist", sourceId: "170", mediaType: "manga", title: "Akira", overview: "In a dystopian Neo-Tokyo, a biker gang leader tries to save his friend.", year: 1982, rating: 8.5, voteCount: 4000, popularity: 130, genres: ["Action", "Sci-Fi"] },
  { source: "anilist", sourceId: "1535", mediaType: "manga", title: "Death Parade", overview: "Two strangers find themselves at a bar where they must play games to decide their fates.", year: 2013, rating: 8.0, voteCount: 2500, popularity: 90, genres: ["Mystery", "Psychological"] },
  { source: "anilist", sourceId: "101921", mediaType: "manga", title: "Demon Slayer", overview: "A young boy becomes a demon slayer to save his sister.", year: 2016, rating: 8.4, voteCount: 6000, popularity: 150, genres: ["Action", "Supernatural"] },
  { source: "anilist", sourceId: "113415", mediaType: "manga", title: "Jujutsu Kaisen", overview: "A high schooler joins a secret organization of Jujutsu Sorcerers.", year: 2018, rating: 8.5, voteCount: 7000, popularity: 160, genres: ["Action", "Supernatural"] },
  { source: "anilist", sourceId: "11061", mediaType: "manga", title: "Vinland Saga", overview: "A young Viking warrior seeks revenge.", year: 2005, rating: 8.8, voteCount: 5000, popularity: 130, genres: ["Action", "Historical", "Drama"] },
  { source: "anilist", sourceId: "63327", mediaType: "manga", title: "Mob Psycho 100", overview: "A psychic middle schooler tries to live a normal life.", year: 2012, rating: 8.6, voteCount: 4500, popularity: 120, genres: ["Action", "Comedy", "Supernatural"] },
  { source: "anilist", sourceId: "20605", mediaType: "manga", title: "March Comes in Like a Lion", overview: "A young professional shogi player struggles with depression and isolation.", year: 2007, rating: 8.6, voteCount: 2500, popularity: 90, genres: ["Drama", "Slice of Life"] },
];

const EXTRA_GAMES: ExtraItem[] = [
  { source: "igdb", sourceId: "1009", mediaType: "game", title: "The Witcher 3: Wild Hunt", overview: "Geralt of Rivia searches for his adopted daughter.", year: 2015, rating: 9.2, voteCount: 8000, popularity: 180, genres: ["RPG", "Open World"] },
  { source: "igdb", sourceId: "1020", mediaType: "game", title: "The Legend of Zelda: Breath of the Wild", overview: "Link awakens after a century to defeat Calamity Ganon.", year: 2017, rating: 9.5, voteCount: 9000, popularity: 200, genres: ["Action", "Adventure"] },
  { source: "igdb", sourceId: "732", mediaType: "game", title: "Super Mario Odyssey", overview: "Mario travels across multiple kingdoms to rescue Princess Peach.", year: 2017, rating: 9.1, voteCount: 4500, popularity: 150, genres: ["Platformer", "Adventure"] },
  { source: "igdb", sourceId: "1942", mediaType: "game", title: "Elden Ring", overview: "A tarnished seeks the Elden Ring to become the Elden Lord.", year: 2022, rating: 9.0, voteCount: 7000, popularity: 190, genres: ["Action RPG", "Open World"] },
  { source: "igdb", sourceId: "5286", mediaType: "game", title: "Final Fantasy VII", overview: "A mercenary joins an eco-terrorist group.", year: 1997, rating: 9.0, voteCount: 5000, popularity: 140, genres: ["JRPG"] },
  { source: "igdb", sourceId: "4243", mediaType: "game", title: "Final Fantasy X", overview: "A young athlete must save the world from a monstrous threat.", year: 2001, rating: 8.7, voteCount: 3500, popularity: 110, genres: ["JRPG"] },
  { source: "igdb", sourceId: "1877", mediaType: "game", title: "Red Dead Redemption 2", overview: "An outlaw gang tries to survive in the dying Wild West.", year: 2018, rating: 9.3, voteCount: 8000, popularity: 180, genres: ["Action", "Western"] },
  { source: "igdb", sourceId: "4291", mediaType: "game", title: "Grand Theft Auto V", overview: "Three criminals plan heists under pressure from a corrupt government.", year: 2013, rating: 9.2, voteCount: 7000, popularity: 170, genres: ["Action", "Open World"] },
  { source: "igdb", sourceId: "278", mediaType: "game", title: "Half-Life 2", overview: "Gordon Freeman fights the alien Combine.", year: 2004, rating: 9.1, voteCount: 5000, popularity: 140, genres: ["FPS"] },
  { source: "igdb", sourceId: "1994", mediaType: "game", title: "Portal", overview: "A woman uses a portal gun to escape a test chamber.", year: 2007, rating: 9.0, voteCount: 4000, popularity: 130, genres: ["Puzzle", "FPS"] },
  { source: "igdb", sourceId: "2454", mediaType: "game", title: "BioShock", overview: "A man explores the underwater city of Rapture.", year: 2007, rating: 8.9, voteCount: 4500, popularity: 130, genres: ["FPS", "Sci-Fi"] },
  { source: "igdb", sourceId: "2310", mediaType: "game", title: "Mass Effect 2", overview: "Commander Shepard assembles a team to stop the Collectors.", year: 2010, rating: 9.0, voteCount: 4500, popularity: 130, genres: ["Action RPG", "Sci-Fi"] },
  { source: "igdb", sourceId: "2311", mediaType: "game", title: "Mass Effect 3", overview: "Shepard must stop the Reapers from destroying the galaxy.", year: 2012, rating: 8.4, voteCount: 4000, popularity: 110, genres: ["Action RPG", "Sci-Fi"] },
  { source: "igdb", sourceId: "1027", mediaType: "game", title: "Persona 5", overview: "High school students become Phantom Thieves to steal corrupted desires.", year: 2016, rating: 9.0, voteCount: 4500, popularity: 140, genres: ["JRPG"] },
  { source: "igdb", sourceId: "7334", mediaType: "game", title: "Celeste", overview: "A young woman climbs a mountain to find herself.", year: 2018, rating: 9.0, voteCount: 3500, popularity: 120, genres: ["Platformer", "Indie"] },
  { source: "igdb", sourceId: "1759", mediaType: "game", title: "Hollow Knight", overview: "A small knight explores a vast underground insect kingdom.", year: 2017, rating: 9.0, voteCount: 5000, popularity: 140, genres: ["Metroidvania", "Indie"] },
];

async function seedExtraMedia(): Promise<{ inserted: number; skipped: boolean }> {
  const all = [...EXTRA_BOOKS, ...EXTRA_MANGA, ...EXTRA_GAMES];
  const existing = await prisma.mediaItem.findMany({
    where: {
      OR: all.map((c) => ({ source: c.source, sourceId: c.sourceId })),
    },
    select: { source: true, sourceId: true },
  });
  const existingSet = new Set(existing.map((e) => `${e.source}|${e.sourceId}`));
  const todo = all.filter((c) => !existingSet.has(`${c.source}|${c.sourceId}`));
  if (todo.length === 0) return { inserted: 0, skipped: true };

  const freshnessUntil = computeFreshness(DEFAULT_FRESHNESS_DAYS);
  let inserted = 0;
  for (const c of todo) {
    await prisma.mediaItem.upsert({
      where: { source_sourceId: { source: c.source, sourceId: c.sourceId } },
      create: {
        source: c.source,
        sourceId: c.sourceId,
        tmdbId: 0,
        mediaType: c.mediaType as "book" | "manga" | "game",
        title: c.title,
        overview: c.overview,
        posterPath: `/${c.source}_${c.sourceId}.jpg`,
        backdropPath: null,
        releaseDate: `${c.year}-01-01`,
        year: c.year,
        runtime: null,
        genres: JSON.stringify(c.genres),
        rating: c.rating,
        voteCount: c.voteCount,
        popularity: c.popularity,
        metadata: c.metadata ? JSON.stringify(c.metadata) : null,
        cachedAt: new Date(),
        freshnessUntil,
      },
      update: {
        title: c.title,
        overview: c.overview,
        year: c.year,
        genres: JSON.stringify(c.genres),
        rating: c.rating,
        voteCount: c.voteCount,
        popularity: c.popularity,
        freshnessUntil,
      },
    });
    inserted++;
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────

async function main() {
  const now = Date.now();
  console.log("=== Seeding progress tables ===");
  const p = await seedProgress(now);
  console.log(`  ${p.skipped ? "skip (already full)" : `+${p.inserted} rows`}`);

  console.log("\n=== Seeding ratings + reviews + list entries ===");
  const r = await seedRatingsAndLists(now);
  console.log(`  ${r.skipped ? "skip (already full)" : `+${r.ratings} ratings, +${r.reviews} reviews, +${r.listEntries} list entries`}`);

  console.log("\n=== Seeding companies + company credits ===");
  const c = await seedCompanies();
  console.log(`  ${c.skipped ? "skip (already full)" : `+${c.companies} companies, +${c.credits} credits`}`);

  console.log("\n=== Seeding extra media items (books/manga/games) ===");
  const m = await seedExtraMedia();
  console.log(`  ${m.skipped ? "skip (all present)" : `+${m.inserted} items`}`);

  // Final summary
  console.log("\n=== Final state ===");
  const tables: Array<{ name: string; count: number }> = [];
  for (const t of ["MediaItem", "WatchHistory", "Rating", "Review", "ListEntry", "CustomList", "BookProgress", "MangaProgress", "GameProgress", "Company", "CompanyCredit"]) {
    tables.push({ name: t, count: await (prisma as any)[t.charAt(0).toLowerCase() + t.slice(1)].count() });
  }
  for (const t of tables) console.log(`  ${t.name.padEnd(20)} ${t.count}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });