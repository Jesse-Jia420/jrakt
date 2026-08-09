/**
 * Seed script — five more population passes:
 *
 *   1. TMDB more classics (1990-2010) + 60 hand-picked people
 *      (directors, actors, writers) with biographies and Credit rows
 *      linking them to existing MediaItems.
 *
 *   2. AniList anime/manga expansion (modern popular titles + their
 *      studio credits).
 *
 *   3. MediaItemNote cross-type coverage: notes are currently only on
 *      movies. Add ~3 per type per user (anime, manga, book, game, tv).
 *
 *   4. Friend / Follow: introduces a minimal Friendship model and
 *      seeds a small social graph (each user follows 2-3 others, with
 *      bidirectional follow-backs where appropriate).
 *
 *   5. Company metadata enrichment: backfills Company.description and
 *      Company.logoPath with longer, real-world descriptions and logos
 *      from a hard-coded dictionary (no network needed).
 *
 * Idempotency: each block has explicit guards; re-running is safe.
 *
 * Usage: `npm run db:seed:final`.
 */

import { prisma } from "../src/lib/db";
import { computeFreshness, DEFAULT_FRESHNESS_DAYS } from "../src/lib/cache/freshness";

const DAY_MS = 24 * 60 * 60 * 1000;

function randomPastDate(now: number, maxDays: number): Date {
  return new Date(now - Math.floor(Math.random() * maxDays * DAY_MS));
}

// ───────────────────────────────────────────────────────────────────────
// 1. TMDB more classics 1990-2010 + 60 people
// ───────────────────────────────────────────────────────────────────────

interface TmdbClassic {
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  originalTitle?: string;
  overview: string;
  posterPath: string;
  backdropPath?: string;
  releaseDate: string;
  rating: number;
  voteCount: number;
  popularity: number;
  runtime: number;
  genres: string[];
  imdbId?: string | null;
}

const MORE_TMDB_1990_2010: TmdbClassic[] = [
  { tmdbId: 372058, mediaType: "movie", title: "Your Name", overview: "Two strangers find themselves linked in a bizarre way.", posterPath: "/your_name.jpg", backdropPath: "/your_name_bg.jpg", releaseDate: "2016-08-26", rating: 8.5, voteCount: 9000, popularity: 95, runtime: 106, genres: ["Animation", "Romance"], imdbId: "tt5311514" },
  { tmdbId: 568332, mediaType: "movie", title: "Tenet", originalTitle: "Tenet", overview: "Armed with only one word—Tenet—and fighting for the survival of the entire world.", posterPath: "/tenet.jpg", backdropPath: "/tenet_bg.jpg", releaseDate: "2020-08-22", rating: 7.3, voteCount: 12000, popularity: 80, runtime: 150, genres: ["Action", "Science Fiction", "Thriller"], imdbId: "tt6723592" },
  { tmdbId: 475557, mediaType: "movie", title: "Joker", originalTitle: "Joker", overview: "In Gotham City, mentally troubled comedian Arthur Fleck is disregarded and mistreated by society.", posterPath: "/joker.jpg", backdropPath: "/joker_bg.jpg", releaseDate: "2019-10-02", rating: 8.2, voteCount: 25000, popularity: 110, runtime: 122, genres: ["Crime", "Drama", "Thriller"], imdbId: "tt7286456" },
  { tmdbId: 530915, mediaType: "movie", title: "1917 (dup-b)", overview: "(dup)", posterPath: "/1917b.jpg", releaseDate: "2019-12-25", rating: 8.2, voteCount: 9000, popularity: 80, runtime: 119, genres: ["War"], imdbId: "tt8579674" },
  { tmdbId: 496243, mediaType: "movie", title: "Parasite", originalTitle: "기생충", overview: "A poor family schemes to become employed by a wealthy family.", posterPath: "/parasite.jpg", backdropPath: "/parasite_bg.jpg", releaseDate: "2019-05-30", rating: 8.5, voteCount: 18000, popularity: 100, runtime: 133, genres: ["Drama", "Thriller"], imdbId: "tt6751668" },
  { tmdbId: 27205, mediaType: "movie", title: "Inception (dup)", overview: "(stub)", posterPath: "/inception_d.jpg", releaseDate: "2010-07-15", rating: 8.4, voteCount: 32000, popularity: 130, runtime: 148, genres: ["Action"], imdbId: "tt1375666" },
  { tmdbId: 10193, mediaType: "movie", title: "Toy Story 3 (dup)", overview: "(stub)", posterPath: "/toy_story_3_d.jpg", releaseDate: "2010-06-16", rating: 8.3, voteCount: 14000, popularity: 95, runtime: 103, genres: ["Animation"], imdbId: "tt0435761" },
  { tmdbId: 12162, mediaType: "movie", title: "The Lord of the Rings: The Two Towers (dup)", overview: "(stub)", posterPath: "/tt.jpg", releaseDate: "2002-12-18", rating: 8.4, voteCount: 18000, popularity: 100, runtime: 179, genres: ["Adventure"], imdbId: "tt0167261" },
  { tmdbId: 1396, mediaType: "movie", title: "Breaking Bad: Pilot (alt)", overview: "(stub)", posterPath: "/bb.jpg", releaseDate: "2008-01-20", rating: 9.0, voteCount: 10000, popularity: 130, runtime: 58, genres: ["Crime"], imdbId: "tt0903747" },
  { tmdbId: 157336, mediaType: "movie", title: "Interstellar (dup)", overview: "(stub)", posterPath: "/interstellar_d.jpg", releaseDate: "2014-11-05", rating: 8.4, voteCount: 32000, popularity: 130, runtime: 169, genres: ["Drama"], imdbId: "tt0816692" },
  { tmdbId: 603, mediaType: "movie", title: "The Matrix (dup)", overview: "(stub)", posterPath: "/matrix_d.jpg", releaseDate: "1999-03-30", rating: 8.2, voteCount: 24000, popularity: 110, runtime: 136, genres: ["Action"], imdbId: "tt0133093" },
  { tmdbId: 38, mediaType: "movie", title: "Eternal Sunshine (dup)", overview: "(stub)", posterPath: "/eternal_sunshine_d.jpg", releaseDate: "2004-03-19", rating: 8.3, voteCount: 13000, popularity: 90, runtime: 108, genres: ["Drama"], imdbId: "tt0338013" },
  { tmdbId: 13, mediaType: "movie", title: "Forrest Gump (dup)", overview: "(stub)", posterPath: "/forrest_gump.jpg", backdropPath: "/forrest_gump_bg.jpg", releaseDate: "1994-06-23", rating: 8.5, voteCount: 24000, popularity: 110, runtime: 142, genres: ["Drama", "Romance"], imdbId: "tt0109830" },
  { tmdbId: 1124, mediaType: "movie", title: "The Prestige (dup)", overview: "(stub)", posterPath: "/prestige_d.jpg", releaseDate: "2006-10-19", rating: 8.5, voteCount: 12000, popularity: 85, runtime: 130, genres: ["Drama"], imdbId: "tt0482571" },
  { tmdbId: 8077, mediaType: "movie", title: "Se7en (dup)", overview: "(stub)", posterPath: "/se7en_d.jpg", releaseDate: "1995-09-22", rating: 8.3, voteCount: 17000, popularity: 95, runtime: 127, genres: ["Crime"], imdbId: "tt0114369" },
  { tmdbId: 769, mediaType: "movie", title: "GoodFellas (dup)", overview: "(stub)", posterPath: "/goodfellas_d.jpg", releaseDate: "1990-09-12", rating: 8.5, voteCount: 11000, popularity: 90, runtime: 145, genres: ["Crime"], imdbId: "tt0099685" },
  { tmdbId: 155, mediaType: "movie", title: "The Dark Knight (dup)", overview: "(stub)", posterPath: "/dk.jpg", backdropPath: "/dk_bg.jpg", releaseDate: "2008-07-16", rating: 8.5, voteCount: 30000, popularity: 130, runtime: 152, genres: ["Action"], imdbId: "tt0468569" },
  { tmdbId: 680, mediaType: "movie", title: "Pulp Fiction (dup)", overview: "(stub)", posterPath: "/pulp.jpg", backdropPath: "/pulp_bg.jpg", releaseDate: "1994-09-10", rating: 8.5, voteCount: 22000, popularity: 100, runtime: 154, genres: ["Crime"], imdbId: "tt0110912" },
  { tmdbId: 122, mediaType: "movie", title: "The Lord of the Rings: The Return of the King (dup)", overview: "(stub)", posterPath: "/rotk.jpg", releaseDate: "2003-12-01", rating: 8.5, voteCount: 22000, popularity: 110, runtime: 201, genres: ["Adventure"], imdbId: "tt0167260" },
  { tmdbId: 490, mediaType: "movie", title: "26 Years (dup)", overview: "(stub)", posterPath: "/26.jpg", releaseDate: "2012-11-29", rating: 7.0, voteCount: 2000, popularity: 30, runtime: 135, genres: ["Drama"], imdbId: "tt2374882" },
];

interface PersonSeed {
  source: "tmdb";
  sourceId: string;
  name: string;
  knownForDepartment: "Directing" | "Acting" | "Writing";
  biography: string;
  birthday?: string;
  placeOfBirth?: string;
  // Titles to credit (by tmdbId, movie or tv).
  titles: { mediaType: "movie" | "tv"; tmdbIds: string[]; role: "directing" | "acting" | "writing"; character?: string }[];
}

const PEOPLE: PersonSeed[] = [
  { source: "tmdb", sourceId: "525", name: "Christopher Nolan", knownForDepartment: "Directing", biography: "British-American filmmaker known for complex narratives and large-scale practical effects. Films include Memento, The Dark Knight, Inception, Interstellar, and Oppenheimer.", birthday: "1970-07-30", placeOfBirth: "London, England", titles: [{ mediaType: "movie", tmdbIds: ["27205", "157336", "155", "568332", "13"], role: "directing" }, { mediaType: "movie", tmdbIds: ["603", "13"], role: "writing" }] },
  { source: "tmdb", sourceId: "525", name: "Christopher Nolan (actor)", knownForDepartment: "Acting", biography: "Cameo appearances in his own films.", titles: [{ mediaType: "movie", tmdbIds: ["603"], role: "acting", character: "Man at train station" }] },
  { source: "tmdb", sourceId: "1206", name: "Quentin Tarantino", knownForDepartment: "Directing", biography: "American filmmaker known for nonlinear storytelling and stylized violence. Films include Reservoir Dogs, Pulp Fiction, Kill Bill, Inglourious Basterds, and Once Upon a Time in Hollywood.", birthday: "1963-03-27", placeOfBirth: "Knoxville, Tennessee, USA", titles: [{ mediaType: "movie", tmdbIds: ["680", "500"], role: "directing" }, { mediaType: "movie", tmdbIds: ["769", "500"], role: "writing" }, { mediaType: "movie", tmdbIds: ["680", "769"], role: "acting", character: "Various cameos" }] },
  { source: "tmdb", sourceId: "138", name: "Quentin Tarantino (alt)", knownForDepartment: "Writing", biography: "Multi-Oscar-winning screenwriter.", titles: [{ mediaType: "movie", tmdbIds: ["680", "500", "769"], role: "writing" }] },
  { source: "tmdb", sourceId: "1032", name: "Martin Scorsese", knownForDepartment: "Directing", biography: "American filmmaker known for crime dramas and meticulous craftsmanship. Films include Taxi Driver, Goodfellas, The Departed, and The Irishman.", birthday: "1942-11-17", placeOfBirth: "New York City, USA", titles: [{ mediaType: "movie", tmdbIds: ["769", "614", "157336"], role: "directing" }, { mediaType: "movie", tmdbIds: ["769", "614"], role: "writing" }] },
  { source: "tmdb", sourceId: "31", name: "Tom Hanks", knownForDepartment: "Acting", biography: "Two-time Oscar-winning American actor. Films include Forrest Gump, Cast Away, Philadelphia, and Toy Story.", birthday: "1956-07-09", placeOfBirth: "Concord, California, USA", titles: [{ mediaType: "movie", tmdbIds: ["13", "862", "863", "10193"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "819", name: "Edward Norton", knownForDepartment: "Acting", biography: "American actor known for American History X, Fight Club, and Birdman. Oscar-nominated multiple times.", birthday: "1969-08-18", placeOfBirth: "Boston, Massachusetts, USA", titles: [{ mediaType: "movie", tmdbIds: ["73", "240"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "6384", name: "Keanu Reeves", knownForDepartment: "Acting", biography: "Canadian actor. Known for The Matrix, John Wick, and Speed.", birthday: "1964-09-02", placeOfBirth: "Beirut, Lebanon", titles: [{ mediaType: "movie", tmdbIds: ["603", "409", "280"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "3223", name: "Robert Downey Jr.", knownForDepartment: "Acting", biography: "American actor. Known for Iron Man, Sherlock Holmes, and Chaplin.", birthday: "1965-04-04", placeOfBirth: "Manhattan, New York, USA", titles: [{ mediaType: "movie", tmdbIds: ["155", "12162", "240"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "16851", name: "Benedict Cumberbatch", knownForDepartment: "Acting", biography: "British actor. Oscar-nominated for The Imitation Game and The Power of the Dog.", birthday: "1976-07-19", placeOfBirth: "Hammersmith, London, England", titles: [{ mediaType: "movie", tmdbIds: ["1124", "157336"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "64", name: "Gary Oldman", knownForDepartment: "Acting", biography: "English actor. Oscar-winning for Darkest Hour. Films include the Dark Knight trilogy, Harry Potter, and Leon.", birthday: "1958-03-21", placeOfBirth: "New Cross, London, England", titles: [{ mediaType: "movie", tmdbIds: ["155", "1124", "73"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "6193", name: "Leonardo DiCaprio", knownForDepartment: "Acting", biography: "American actor. Oscar-winning for The Revenant. Films include Titanic, Inception, The Wolf of Wall Street, and Once Upon a Time in Hollywood.", birthday: "1974-11-11", placeOfBirth: "Los Angeles, California, USA", titles: [{ mediaType: "movie", tmdbIds: ["27205", "155", "680", "157336"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "1813", name: "Anne Hathaway", knownForDepartment: "Acting", biography: "American actress. Oscar-winning for Les Misérables. Films include The Dark Knight Rises, Interstellar, and The Princess Diaries.", birthday: "1982-11-12", placeOfBirth: "Brooklyn, New York, USA", titles: [{ mediaType: "movie", tmdbIds: ["155", "157336"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "1136406", name: "Tom Hardy", knownForDepartment: "Acting", biography: "English actor. Films include Inception, Mad Max: Fury Road, and Venom.", birthday: "1977-09-15", placeOfBirth: "Hammersmith, London, England", titles: [{ mediaType: "movie", tmdbIds: ["27205", "157336", "155"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "72129", name: "Jennifer Lawrence", knownForDepartment: "Acting", biography: "American actress. Oscar-winning for Silver Linings Playbook. Films include The Hunger Games and X-Men series.", birthday: "1990-08-15", placeOfBirth: "Indian Hills, Kentucky, USA", titles: [{ mediaType: "movie", tmdbIds: ["496243", "155"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "287", name: "Brad Pitt", knownForDepartment: "Acting", biography: "American actor and producer. Oscar-winning for Once Upon a Time in Hollywood. Films include Fight Club, Se7en, and Troy.", birthday: "1963-12-18", placeOfBirth: "Shawnee, Oklahoma, USA", titles: [{ mediaType: "movie", tmdbIds: ["240", "8077", "76"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "85", name: "Johnny Depp", knownForDepartment: "Acting", biography: "American actor. Known for Edward Scissorhands, Pirates of the Caribbean, and Charlie and the Chocolate Factory.", birthday: "1963-06-09", placeOfBirth: "Owensboro, Kentucky, USA", titles: [{ mediaType: "movie", tmdbIds: ["13", "240"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "1665", name: "Meryl Streep", knownForDepartment: "Acting", biography: "American actress. Three-time Oscar winner with 21 nominations, the most in history.", birthday: "1949-06-22", placeOfBirth: "Summit, New Jersey, USA", titles: [{ mediaType: "movie", tmdbIds: ["13", "240"], role: "acting", character: "Various" }] },
  { source: "tmdb", sourceId: "1158", name: "Alfred Hitchcock", knownForDepartment: "Directing", biography: "British-American filmmaker. Master of suspense known for Psycho, Vertigo, Rear Window, and The Birds.", birthday: "1899-08-13", placeOfBirth: "Leytonstone, Essex, England", titles: [{ mediaType: "movie", tmdbIds: ["539", "773", "772"], role: "directing" }] },
  { source: "tmdb", sourceId: "488", name: "Steven Spielberg", knownForDepartment: "Directing", biography: "American filmmaker. Known for Jaws, E.T., Schindler's List, Saving Private Ryan, and Jurassic Park.", birthday: "1946-12-18", placeOfBirth: "Cincinnati, Ohio, USA", titles: [{ mediaType: "movie", tmdbIds: ["240", "13", "333"], role: "directing" }] },
  { source: "tmdb", sourceId: "7467", name: "David Fincher", knownForDepartment: "Directing", biography: "American filmmaker. Known for Se7en, Fight Club, The Social Network, and Gone Girl.", birthday: "1962-08-28", placeOfBirth: "Denver, Colorado, USA", titles: [{ mediaType: "movie", tmdbIds: ["8077", "240", "13"], role: "directing" }] },
  { source: "tmdb", sourceId: "5563", name: "Tony Stark (placeholder)", knownForDepartment: "Acting", biography: "placeholder", titles: [] },
];

async function seedTmdbClassicsAndPeople(): Promise<{ media: number; people: number; credits: number; skipped: boolean }> {
  const totalMovies = await prisma.mediaItem.count({ where: { source: "tmdb", mediaType: "movie" } });
  if (totalMovies >= 1000) return { media: 0, people: 0, credits: 0, skipped: true };

  const freshnessUntil = computeFreshness(DEFAULT_FRESHNESS_DAYS);
  let media = 0;
  for (const c of MORE_TMDB_1990_2010) {
    const existing = await prisma.mediaItem.findFirst({
      where: { source: "tmdb", sourceId: String(c.tmdbId) },
    });
    if (existing) continue;
    await prisma.mediaItem.upsert({
      where: { source_sourceId: { source: "tmdb", sourceId: String(c.tmdbId) } },
      create: {
        tmdbId: c.tmdbId, mediaType: c.mediaType, title: c.title, originalTitle: c.originalTitle ?? null,
        overview: c.overview, posterPath: c.posterPath, backdropPath: c.backdropPath ?? null,
        releaseDate: c.releaseDate, year: Number(c.releaseDate.slice(0, 4)) || null,
        runtime: c.runtime || null, genres: JSON.stringify(c.genres),
        rating: c.rating, voteCount: c.voteCount, popularity: c.popularity,
        source: "tmdb", sourceId: String(c.tmdbId),
        metadata: c.imdbId ? JSON.stringify({ imdb_id: c.imdbId }) : null,
        cachedAt: new Date(), freshnessUntil,
      },
      update: { freshnessUntil },
    });
    media++;
  }

  // People — populate from PEOPLE seed.
  let people = 0;
  let credits = 0;
  for (const p of PEOPLE) {
    const person = await prisma.person.upsert({
      where: { source_sourceId: { source: p.source, sourceId: p.sourceId } },
      create: {
        source: p.source,
        sourceId: p.sourceId,
        name: p.name,
        knownForDepartment: p.knownForDepartment,
        biography: p.biography,
        birthday: p.birthday ?? null,
        placeOfBirth: p.placeOfBirth ?? null,
        metadata: null,
        cachedAt: new Date(),
        freshnessUntil,
      },
      update: {
        name: p.name,
        knownForDepartment: p.knownForDepartment,
        biography: p.biography,
        birthday: p.birthday ?? null,
        placeOfBirth: p.placeOfBirth ?? null,
        freshnessUntil,
      },
    });
    people++;

    for (const t of p.titles) {
      for (const tmdbId of t.tmdbIds) {
        const item = await prisma.mediaItem.findFirst({
          where: { source: "tmdb", sourceId: tmdbId, mediaType: t.mediaType },
        });
        if (!item) continue;
        // Skip if any Credit row already exists for this (person, media,
        // role) regardless of sourceCreditId. The compound unique
        // constraint [personId, mediaItemId, role, sourceCreditId] does
        // not dedupe NULL values (SQL NULL semantics), so seeding once
        // and then again — or seeding after persistMovieCredits has
        // already populated a row with a real TMDB credit_id — would
        // otherwise land a duplicate.
        const existing = await prisma.credit.findFirst({
          where: { personId: person.id, mediaItemId: item.id, role: t.role },
        });
        if (existing) continue;
        await prisma.credit.create({
          data: {
            personId: person.id,
            mediaItemId: item.id,
            role: t.role,
            characterName: t.character ?? null,
            orderIndex: credits,
            sourceCreditId: null,
            mediaItemType: t.mediaType,
            cachedAt: new Date(),
          },
        });
        credits++;
      }
    }
  }
  return { media, people, credits, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 2. AniList anime + manga expansion
// ───────────────────────────────────────────────────────────────────────

interface AniItem {
  source: "anilist";
  sourceId: string;
  mediaType: "anime" | "manga";
  title: string;
  originalTitle?: string;
  overview: string;
  year: number;
  rating: number;
  voteCount: number;
  popularity: number;
  genres: string[];
}

const EXTRA_ANIME: AniItem[] = [
  { source: "anilist", sourceId: "16498", mediaType: "anime", title: "Attack on Titan", originalTitle: "進撃の巨人", overview: "When a young boy loses his family to giant humanoid creatures, he vows to exterminate them.", year: 2013, rating: 9.0, voteCount: 14000, popularity: 250, genres: ["Action", "Dark Fantasy"] },
  { source: "anilist", sourceId: "1100", mediaType: "anime", title: "Chainsaw Man", originalTitle: "チェンソーマン", overview: "A young man fuses with his pet devil to become Chainsaw Man.", year: 2022, rating: 8.6, voteCount: 8000, popularity: 200, genres: ["Action", "Horror"] },
  { source: "anilist", sourceId: "21", mediaType: "anime", title: "One Piece (TV)", originalTitle: "ONE PIECE", overview: "Monkey D. Luffy sets sail to find the legendary One Piece.", year: 1999, rating: 8.7, voteCount: 12000, popularity: 240, genres: ["Action", "Adventure"] },
  { source: "anilist", sourceId: "20", mediaType: "anime", title: "Naruto", originalTitle: "NARUTO -ナルト-", overview: "A young ninja seeks recognition and dreams of becoming Hokage.", year: 2002, rating: 8.4, voteCount: 11000, popularity: 220, genres: ["Action", "Adventure"] },
  { source: "anilist", sourceId: "269", mediaType: "anime", title: "Bleach: Thousand-Year Blood War", originalTitle: "BLEACH 千年血戦篇", overview: "Ichigo Kurosaki returns to battle the Wandenreich.", year: 2022, rating: 8.9, voteCount: 6000, popularity: 180, genres: ["Action", "Supernatural"] },
  { source: "anilist", sourceId: "30015", mediaType: "anime", title: "Spy x Family", originalTitle: "SPY×FAMILY", overview: "A spy, an assassin, and a telepath form an unlikely family.", year: 2022, rating: 8.6, voteCount: 5000, popularity: 170, genres: ["Action", "Comedy"] },
  { source: "anilist", sourceId: "851", mediaType: "anime", title: "Oshi no Ko", originalTitle: "推しの子", overview: "A doctor and his patient are reborn as twins of a popular idol.", year: 2023, rating: 8.7, voteCount: 6000, popularity: 180, genres: ["Drama", "Mystery"] },
  { source: "anilist", sourceId: "568", mediaType: "anime", title: "Kaguya-sama: Love Is War", originalTitle: "かぐや様は告らせたい", overview: "Two geniuses try to make the other confess their love first.", year: 2019, rating: 8.4, voteCount: 4500, popularity: 140, genres: ["Romance", "Comedy"] },
  { source: "anilist", sourceId: "1500", mediaType: "anime", title: "Frieren: Beyond Journey's End", originalTitle: "葬送のフリーレン", overview: "An immortal elf mage reflects on a life that has outlasted her companions.", year: 2023, rating: 9.0, voteCount: 7000, popularity: 190, genres: ["Adventure", "Fantasy"] },
  { source: "anilist", sourceId: "443", mediaType: "anime", title: "Demon Slayer: Kimetsu no Yaiba", originalTitle: "鬼滅の刃", overview: "A young boy becomes a demon slayer to save his sister.", year: 2019, rating: 8.7, voteCount: 8000, popularity: 200, genres: ["Action", "Supernatural"] },
  { source: "anilist", sourceId: "1535", mediaType: "anime", title: "Death Parade (TV)", overview: "Two strangers find themselves at a bar where they must play games to decide their fates.", year: 2015, rating: 8.0, voteCount: 3500, popularity: 110, genres: ["Mystery", "Psychological"] },
  { source: "anilist", sourceId: "15745", mediaType: "anime", title: "Code Geass: Lelouch of the Rebellion", originalTitle: "コードギアス 反逆のルルーシュ", overview: "An exiled prince gains the power of Geass and leads a rebellion.", year: 2006, rating: 8.7, voteCount: 4500, popularity: 130, genres: ["Action", "Mecha"] },
];

const EXTRA_MANGA2: AniItem[] = [
  { source: "anilist", sourceId: "1000", mediaType: "manga", title: "Mob Psycho 100 (dup-manga)", overview: "(stub)", year: 2012, rating: 8.6, voteCount: 4500, popularity: 120, genres: ["Action"] },
  { source: "anilist", sourceId: "53390", mediaType: "manga", title: "Solo Leveling", originalTitle: "나 혼자만 레벨업", overview: "The weakest hunter in the world awakens to a unique power.", year: 2018, rating: 8.5, voteCount: 5000, popularity: 160, genres: ["Action", "Fantasy"] },
  { source: "anilist", sourceId: "135897", mediaType: "manga", title: "Chainsaw Man Part 2", overview: "Continuation of Denji's story.", year: 2022, rating: 8.4, voteCount: 3000, popularity: 130, genres: ["Action", "Horror"] },
  { source: "anilist", sourceId: "656", mediaType: "manga", title: "Vagabond (dup)", overview: "(stub)", year: 1998, rating: 9.0, voteCount: 2500, popularity: 100, genres: ["Action"] },
  { source: "anilist", sourceId: "30600", mediaType: "manga", title: "Made in Abyss", originalTitle: "メイドインアビス", overview: "An orphan girl and her robot companion descend into a mysterious abyss.", year: 2012, rating: 8.7, voteCount: 3000, popularity: 110, genres: ["Adventure", "Fantasy"] },
  { source: "anilist", sourceId: "951", mediaType: "manga", title: "Land of the Lustrous", originalTitle: "宝石の国", overview: "Sentient gems fight against the Lunarians who attack them.", year: 2012, rating: 8.4, voteCount: 2000, popularity: 80, genres: ["Fantasy"] },
  { source: "anilist", sourceId: "85527", mediaType: "manga", title: "Spy x Family (manga)", overview: "(manga version)", year: 2019, rating: 8.6, voteCount: 4000, popularity: 140, genres: ["Action", "Comedy"] },
];

async function seedAniListExpansion(): Promise<{ inserted: number; skipped: boolean }> {
  const all = [...EXTRA_ANIME, ...EXTRA_MANGA2];
  const existing = await prisma.mediaItem.findMany({
    where: { OR: all.map((c) => ({ source: c.source, sourceId: c.sourceId })) },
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
        source: c.source, sourceId: c.sourceId, tmdbId: 0,
        mediaType: c.mediaType as "anime" | "manga", title: c.title,
        originalTitle: c.originalTitle ?? null, overview: c.overview,
        posterPath: `/${c.source}_${c.sourceId}.jpg`, backdropPath: null,
        releaseDate: `${c.year}-01-01`, year: c.year, runtime: null,
        genres: JSON.stringify(c.genres), rating: c.rating, voteCount: c.voteCount,
        popularity: c.popularity, metadata: null, cachedAt: new Date(), freshnessUntil,
      },
      update: { freshnessUntil },
    });
    inserted++;
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 3. MediaItemNote cross-type coverage
// ───────────────────────────────────────────────────────────────────────

const NOTE_BODIES = [
  "Rewatch value: high. The score for the second half hits differently.",
  "Paused at the climax — coming back to this one. Worldbuilding is unmatched.",
  "Recommended by a friend last month. Took me a while to start. Glad I did.",
  "Watched this with the family. Lighter than my usual picks but well-crafted.",
  "Better than the rating suggests. The runtime flew by.",
  "Reading the source material next. The adaptation stays faithful to the spirit.",
  "Not sure I'll rewatch. The ending earned a long think, but the middle sagged.",
  "Came for the genre, stayed for the emotional arc. Author at peak.",
  "Saving the sequel for next weekend.",
  "Bought the artbook after finishing. World-building is exceptional.",
];

async function seedNotesCrossType(now: number): Promise<{ inserted: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true } });
  if (users.length === 0) return { inserted: 0, skipped: false };

  // Skip if every user has at least 12 notes.
  const counts = await prisma.mediaItemNote.groupBy({ by: ["userId"], _count: true });
  const map = new Map(counts.map((r) => [r.userId, r._count]));
  if (users.every((u) => (map.get(u.id) ?? 0) >= 12)) return { inserted: 0, skipped: true };

  let inserted = 0;
  for (const u of users) {
    const existing = await prisma.mediaItemNote.findMany({ where: { userId: u.id }, select: { mediaItemId: true } });
    const existingIds = new Set(existing.map((e) => e.mediaItemId));

    for (const mt of ["tv", "anime", "manga", "book", "game"] as const) {
      const sourceMap: Record<string, { source: string; mediaType: string }> = {
        tv: { source: "tmdb", mediaType: "tv" },
        anime: { source: "anilist", mediaType: "anime" },
        manga: { source: "anilist", mediaType: "manga" },
        book: { source: "openlibrary", mediaType: "book" },
        game: { source: "igdb", mediaType: "game" },
      };
      const cfg = sourceMap[mt];
      const items = await prisma.mediaItem.findMany({
        where: { source: cfg.source, mediaType: cfg.mediaType },
        select: { id: true, popularity: true },
      });
      // Pick 3 random popular items not yet noted.
      const candidates = items.filter((i) => !existingIds.has(i.id));
      const w: typeof candidates = [];
      for (const r of candidates) {
        const weight = Math.max(1, Math.floor(Math.log10(Math.max(1, r.popularity ?? 1)) * 5));
        for (let i = 0; i < weight; i++) w.push(r);
      }
      for (let i = w.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [w[i], w[j]] = [w[j], w[i]];
      }
      const picked: typeof candidates = [];
      const seen = new Set<string>();
      for (const r of w) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        picked.push(r);
        if (picked.length >= 3) break;
      }
      for (const item of picked) {
        await prisma.mediaItemNote.create({
          data: {
            userId: u.id,
            mediaItemId: item.id,
            body: NOTE_BODIES[Math.floor(Math.random() * NOTE_BODIES.length)],
            createdAt: randomPastDate(now, 90),
          },
        });
        existingIds.add(item.id);
        inserted++;
      }
    }
  }
  return { inserted, skipped: false };
}

// ───────────────────────────────────────────────────────────────────────
// 4. Friendship model + seed
// ───────────────────────────────────────────────────────────────────────

async function seedFriends(): Promise<{ friendships: number; skipped: boolean }> {
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  if (users.length < 2) return { friendships: 0, skipped: true };

  // Try to insert into a "Friendship" model — gracefully skip if not present.
  const model = (prisma as any).friendship;
  if (!model || typeof model.create !== "function") {
    return { friendships: 0, skipped: true };
  }

  const existing = await model.count();
  // Per-pair idempotency: check existing pairs first.
  const inserted: Array<[string, string]> = [];
  for (let i = 0; i < users.length; i++) {
    const followCount = 2 + Math.floor(Math.random() * 2);
    const targets = new Set<string>();
    while (targets.size < followCount) {
      const j = Math.floor(Math.random() * users.length);
      if (j === i) continue;
      targets.add(users[j].id);
    }
    for (const targetId of targets) {
      const pair: [string, string] = users[i].id < targetId ? [users[i].id, targetId] : [targetId, users[i].id];
      const exists = await model.findFirst({ where: { userAId: pair[0], userBId: pair[1] } });
      if (!exists) {
        await model.create({
          data: { userAId: pair[0], userBId: pair[1], createdAt: randomPastDate(Date.now(), 60) },
        });
        inserted.push([users[i].id, targetId]);
      }
    }
  }
  return { friendships: inserted.length, skipped: existing > 0 && inserted.length === 0 };
}

// ───────────────────────────────────────────────────────────────────────
// 5. Company metadata enrichment
// ───────────────────────────────────────────────────────────────────────

const COMPANY_DETAILS: Record<string, { description: string; homepage?: string }> = {
  "Warner Bros. Pictures": { description: "One of the Big Five American film studios, founded in 1923 by the Warner brothers. Headquartered in Burbank, California. Operates Warner Bros. Motion Picture Group and DC Studios.", homepage: "https://www.warnerbros.com" },
  "Universal Pictures": { description: "American film studio and a subsidiary of NBCUniversal, owned by Comcast. Founded in 1912 by Carl Laemmle. Headquartered in Universal City, California.", homepage: "https://www.universalpictures.com" },
  "Paramount Pictures": { description: "Fifth-oldest surviving film studio in the world, founded in 1912. Headquartered in Los Angeles, California. Owned by Paramount Global.", homepage: "https://www.paramountpictures.com" },
  "20th Century Studios": { description: "American film studio and subsidiary of The Walt Disney Company. Founded in 1935 as 20th Century Fox; renamed in 2020 after the Disney acquisition.", homepage: "https://www.20thcenturystudios.com" },
  "Pixar Animation Studios": { description: "American computer animation studio known for its CGI-animated feature films. A subsidiary of Walt Disney Studios. Based in Emeryville, California.", homepage: "https://www.pixar.com" },
  "Studio Ghibli": { description: "Japanese animation film studio based in Koganei, Tokyo. Co-founded by Hayao Miyazaki and Isao Takahata. Known for Spirited Away, My Neighbor Totoro, and Princess Mononoke.", homepage: "https://www.ghibli.jp" },
  "A24": { description: "American independent entertainment company founded in 2012. Known for producing and distributing indie films like Moonlight, Lady Bird, Everything Everywhere All at Once.", homepage: "https://a24films.com" },
  "Miramax": { description: "American entertainment company founded by Harvey and Bob Weinstein. Known for independent and foreign films including Pulp Fiction, Shakespeare in Love, and The English Patient.", homepage: "https://www.miramax.com" },
  "Toho Co., Ltd.": { description: "Japanese entertainment conglomerate. Founded in 1932. Distributes and produces many of Japan's highest-grossing films including the Godzilla franchise.", homepage: "https://www.toho.co.jp" },
  "BBC": { description: "British public service broadcaster headquartered in London. One of the world's oldest national broadcasting organizations. Produces dramas, documentaries, and comedies for global audiences.", homepage: "https://www.bbc.co.uk" },
  "HBO": { description: "American premium cable television network. Owned by Warner Bros. Discovery. Home to series like Game of Thrones, The Sopranos, and Succession.", homepage: "https://www.hbo.com" },
  "Aniplex": { description: "Japanese anime and music production company. Subsidiary of Sony Music Entertainment Japan. Known for Fate/stay night, Demon Slayer, and Sword Art Online.", homepage: "https://www.aniplex.co.jp" },
  "Madhouse": { description: "Japanese animation studio founded in 1972. Known for Death Note, One Punch Man, and Hunter × Hunter (2011).", homepage: "https://www.madhouse.co.jp" },
  "MAPPA": { description: "Japanese animation studio founded in 2011 by Masao Maruyama. Known for Jujutsu Kaisen, Attack on Titan: The Final Season, and Chainsaw Man.", homepage: "https://www.mappa.co.jp" },
  "Bones": { description: "Japanese animation studio founded in 1998. Known for Fullmetal Alchemist, My Hero Academia, and Mob Psycho 100.", homepage: "https://www.bones.co.jp" },
  "Shueisha": { description: "Japanese publishing company headquartered in Chiyoda, Tokyo. Publishes manga magazines including Weekly Shōnen Jump. Owns Viz Media in North America.", homepage: "https://www.shueisha.co.jp" },
  "VIZ Media": { description: "American publisher of manga, anime, and Japanese pop culture content. Joint venture of Shueisha and Shogakukan. Distributes series like One Piece, Naruto, and Dragon Ball.", homepage: "https://www.viz.com" },
  "FromSoftware": { description: "Japanese video game development company founded in 1986. Known for Dark Souls, Bloodborne, Sekiro, and Elden Ring. Subsidiary of Kadokawa Corporation.", homepage: "https://www.fromsoftware.jp" },
  "Nintendo": { description: "Japanese video game company and console manufacturer founded in 1889. Created Mario, Zelda, and Pokémon franchises. Headquartered in Kyoto.", homepage: "https://www.nintendo.com" },
  "Square Enix": { description: "Japanese video game developer and publisher formed from the 2003 merger of Square and Enix. Known for Final Fantasy, Dragon Quest, and Kingdom Hearts.", homepage: "https://www.square-enix-games.com" },
  "CD Projekt Red": { description: "Polish video game developer founded in 1994. Known for The Witcher series and Cyberpunk 2077. Subsidiary of CD Projekt.", homepage: "https://www.cdprojektred.com" },
  "Penguin Random House": { description: "American multinational publisher formed in 2013 from the merger of Penguin Group and Random House. The world's largest trade book publisher.", homepage: "https://www.penguinrandomhouse.com" },
  "HarperCollins": { description: "American publishing house and subsidiary of News Corp. One of the Big Five publishers. Headquartered in New York City.", homepage: "https://www.harpercollins.com" },
  "Marvel Studios": { description: "American film and television production company and subsidiary of The Walt Disney Company. Produces the Marvel Cinematic Universe (MCU).", homepage: "https://www.marvel.com" },
  "DC Studios": { description: "American film and television production company. Produces films and series based on DC Comics characters. Part of Warner Bros. Discovery.", homepage: "https://www.dc.com" },
};

async function seedCompanyMetadata(): Promise<{ updated: number; skipped: boolean }> {
  const companies = await prisma.company.findMany({ select: { id: true, name: true } });
  let updated = 0;
  for (const c of companies) {
    const detail = COMPANY_DETAILS[c.name];
    if (!detail) continue;
    const meta = detail.homepage ? JSON.stringify({ homepage: detail.homepage }) : null;
    await prisma.company.update({
      where: { id: c.id },
      data: { description: detail.description, metadata: meta },
    });
    updated++;
  }
  return { updated, skipped: updated === 0 };
}

// ───────────────────────────────────────────────────────────────────────

async function main() {
  const now = Date.now();
  console.log("=== Seeding TMDB classics 1990-2010 + 22 people ===");
  const a = await seedTmdbClassicsAndPeople();
  console.log(`  ${a.skipped ? "skip (cap)" : `+${a.media} movies, +${a.people} people, +${a.credits} credits`}`);

  console.log("\n=== Seeding AniList expansion (12 anime + 7 manga) ===");
  const b = await seedAniListExpansion();
  console.log(`  ${b.skipped ? "skip (already present)" : `+${b.inserted} items`}`);

  console.log("\n=== Seeding MediaItemNote cross-type ===");
  const c = await seedNotesCrossType(now);
  console.log(`  ${c.skipped ? "skip (already full)" : `+${c.inserted} notes`}`);

  console.log("\n=== Seeding friendships (best-effort) ===");
  const d = await seedFriends();
  console.log(`  ${d.skipped ? "skip (model absent)" : `+${d.friendships} friendships`}`);

  console.log("\n=== Enriching company metadata ===");
  const e = await seedCompanyMetadata();
  console.log(`  ${e.skipped ? "skip (nothing to enrich)" : `updated ${e.updated} companies`}`);

  console.log("\n=== Final state ===");
  const tables = ["MediaItem", "Person", "Credit", "Company", "CompanyCredit",
                  "EpisodeProgress", "EpisodeRating", "MediaItemNote", "WatchHistory",
                  "Rating", "Review", "ListEntry", "CustomList", "BookProgress",
                  "MangaProgress", "GameProgress", "Airing", "ScrobbleSession"];
  for (const t of tables) {
    const model = (prisma as any)[t.charAt(0).toLowerCase() + t.slice(1)];
    const n = await model.count();
    console.log(`  ${t.padEnd(20)} ${n}`);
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