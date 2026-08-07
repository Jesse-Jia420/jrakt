/**
 * Seed script — populates the local MediaItem cache with well-known works
 * from AniList (anime + manga), OpenLibrary (books), and IGDB (games).
 *
 * Why this script exists:
 *   - The default `prisma/seed.ts` only loads TMDB movies/tv (network required).
 *   - In offline / sandbox environments we can't reach AniList/OL/IGDB to
 *     populate the cache through the normal `getOrFetchMediaItem()` path.
 *   - This script writes rows directly using the existing cache writers
 *     (`cacheAniListItem`, `cacheMangaItem`, `cacheBookItem`, `cacheGame`)
 *     with hand-crafted but realistic payloads — so the rows look identical
 *     to ones fetched from upstream.
 *
 * Idempotent: re-running upserts on `(source, sourceId)`.
 *
 * Usage: `npm run db:seed:non-tmdb` (see package.json).
 */

import { prisma } from "../src/lib/db";
import { cacheAniListItem } from "../src/app/(app)/anime/actions";
import { cacheMangaItem } from "../src/app/(app)/manga/actions";
import { cacheBookItem } from "../src/app/(app)/books/actions";
import { cacheGame } from "../src/app/(app)/games/actions";
import type { IGDBGame } from "../src/lib/sources/igdb";

// --- Anime (30) ------------------------------------------------------------
// anilistId, title, year, meanScore, episodes, status, format, genres, studios
const ANIME: Array<{
  id: number;
  title: string;
  jpTitle?: string;
  year: number;
  rating: number;
  episodes: number;
  status: string;
  format: string;
  genres: string[];
  studios: string[];
  overview: string;
}> = [
  { id: 21, title: "ONE PIECE", jpTitle: "ONE PIECE", year: 1999, rating: 8.7, episodes: 1100, status: "RELEASING", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["Toei Animation"], overview: "Monkey D. Luffy and his crew explore the Grand Line in search of the legendary One Piece treasure." },
  { id: 1, title: "Cowboy Bebop", year: 1998, rating: 8.6, episodes: 26, status: "FINISHED", format: "TV", genres: ["Action", "Sci-Fi"], studios: ["Sunrise"], overview: "A ragtag crew of bounty hunters chases criminals across the solar system." },
  { id: 5, title: "Cowboy Bebop: Tengoku no Tobira", year: 2001, rating: 8.4, episodes: 1, status: "FINISHED", format: "MOVIE", genres: ["Action", "Sci-Fi"], studios: ["BONES", "Sunrise"], overview: "The Bebop crew gets tangled in a Martian terrorist plot." },
  { id: 30, title: "Neon Genesis Evangelion", year: 1995, rating: 8.3, episodes: 26, status: "FINISHED", format: "TV", genres: ["Mecha", "Psychological", "Sci-Fi"], studios: ["Gainax"], overview: "Teenagers pilot giant mechs to defend humanity against Angels." },
  { id: 32, title: "Neon Genesis Evangelion: The End of Evangelion", year: 1997, rating: 8.1, episodes: 1, status: "FINISHED", format: "MOVIE", genres: ["Mecha", "Psychological"], studios: ["Gainax", "Production I.G"], overview: "Alternative conclusion to the Evangelion TV series." },
  { id: 1535, title: "Death Note", year: 2006, rating: 8.5, episodes: 37, status: "FINISHED", format: "TV", genres: ["Psychological", "Supernatural", "Thriller"], studios: ["Madhouse"], overview: "A high school student finds a notebook that kills anyone whose name is written in it." },
  { id: 173, title: "Naruto", year: 2002, rating: 7.6, episodes: 220, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["Pierrot"], overview: "An orphan dreams of becoming the village leader." },
  { id: 20, title: "Naruto: Shippuuden", year: 2007, rating: 8.0, episodes: 500, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["Pierrot"], overview: "Naruto returns to train for the challenges ahead." },
  { id: 269, title: "Bleach", year: 2004, rating: 7.5, episodes: 366, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Supernatural"], studios: ["Pierrot"], overview: "A teenager becomes a Soul Reaper." },
  { id: 11061, title: "Hunter x Hunter (2011)", year: 2011, rating: 8.7, episodes: 148, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["Madhouse"], overview: "A boy searches for his father, becoming a Hunter along the way." },
  { id: 199, title: "Steins;Gate", year: 2011, rating: 8.7, episodes: 24, status: "FINISHED", format: "TV", genres: ["Psychological", "Sci-Fi", "Thriller"], studios: ["White Fox"], overview: "A self-proclaimed mad scientist discovers he can send texts to the past." },
  { id: 9253, title: "Steins;Gate 0", year: 2018, rating: 8.2, episodes: 23, status: "FINISHED", format: "TV", genres: ["Psychological", "Sci-Fi"], studios: ["White Fox"], overview: "The aftermath of the Steins;Gate ending." },
  { id: 813, title: "Code Geass: Hangyaku se Lelouch", year: 2006, rating: 8.6, episodes: 25, status: "FINISHED", format: "TV", genres: ["Mecha", "Psychological", "Thriller"], studios: ["Sunrise"], overview: "An exiled prince gains the power of obedience and leads a rebellion." },
  { id: 6547, title: "Shingeki no Kyojin", year: 2013, rating: 8.5, episodes: 25, status: "FINISHED", format: "TV", genres: ["Action", "Dark Fantasy", "Mystery"], studios: ["Wit Studio"], overview: "Humanity fights for survival behind walls protecting them from Titans." },
  { id: 99147, title: "Shingeki no Kyojin: The Final Season", year: 2020, rating: 8.7, episodes: 16, status: "FINISHED", format: "TV", genres: ["Action", "Dark Fantasy"], studios: ["MAPPA"], overview: "The final confrontation begins." },
  { id: 16498, title: "Shingeki no Kyojin Season 2", year: 2017, rating: 8.4, episodes: 12, status: "FINISHED", format: "TV", genres: ["Action", "Dark Fantasy"], studios: ["Wit Studio"], overview: "The walls no longer hold." },
  { id: 20958, title: "Shingeki no Kyojin Season 3", year: 2018, rating: 8.7, episodes: 10, status: "FINISHED", format: "TV", genres: ["Action", "Dark Fantasy"], studios: ["Wit Studio"], overview: "The truth behind the walls comes to light." },
  { id: 20698, title: "Jujutsu Kaisen", year: 2020, rating: 8.6, episodes: 24, status: "FINISHED", format: "TV", genres: ["Action", "Supernatural"], studios: ["MAPPA"], overview: "A high schooler joins a secret organization of Jujutsu Sorcerers." },
  { id: 145064, title: "Jujutsu Kaisen 2nd Season", year: 2023, rating: 8.6, episodes: 23, status: "FINISHED", format: "TV", genres: ["Action", "Supernatural"], studios: ["MAPPA"], overview: "The Culling Game begins." },
  { id: 113415, title: "Chainsaw Man", year: 2022, rating: 8.4, episodes: 12, status: "FINISHED", format: "TV", genres: ["Action", "Supernatural"], studios: ["MAPPA"], overview: "A young man merges with his devil pet to become Chainsaw Man." },
  { id: 21, title: "ONE PIECE", year: 1999, rating: 8.7, episodes: 1100, status: "RELEASING", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["Toei Animation"], overview: "(duplicate guard)" },
  { id: 154587, title: "Frieren: Beyond Journey's End", year: 2023, rating: 8.9, episodes: 28, status: "FINISHED", format: "TV", genres: ["Adventure", "Fantasy"], studios: ["Madhouse"], overview: "An immortal elf mage reflects on her journey after the hero's party disbands." },
  { id: 97940, title: "Spy x Family", year: 2022, rating: 8.4, episodes: 12, status: "RELEASING", format: "TV", genres: ["Action", "Comedy"], studios: ["WIT Studio", "CloverWorks"], overview: "A spy, an assassin, and a telepath form a fake family." },
  { id: 108511, title: "Vinland Saga", year: 2019, rating: 8.7, episodes: 24, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Historical"], studios: ["Wit Studio"], overview: "A young Viking seeks revenge and redemption." },
  { id: 132001, title: "Vinland Saga Season 2", year: 2023, rating: 8.6, episodes: 24, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Historical"], studios: ["MAPPA"], overview: "Thorfinn pursues peace after years of violence." },
  { id: 1668, title: "Gintama", year: 2006, rating: 8.5, episodes: 201, status: "FINISHED", format: "TV", genres: ["Action", "Comedy", "Sci-Fi"], studios: ["Sunrise"], overview: "An eccentric samurai in an alien-occupied Edo." },
  { id: 143277, title: "Solo Leveling", year: 2024, rating: 7.8, episodes: 12, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["A-1 Pictures"], overview: "The world's weakest hunter becomes its strongest." },
  { id: 1, title: "Cowboy Bebop (dup)", year: 1998, rating: 8.6, episodes: 26, status: "FINISHED", format: "TV", genres: ["Action", "Sci-Fi"], studios: ["Sunrise"], overview: "(duplicate guard)" },
  { id: 21519, title: "Made in Abyss", year: 2017, rating: 8.5, episodes: 13, status: "FINISHED", format: "TV", genres: ["Adventure", "Dark Fantasy", "Mystery"], studios: ["Kinema Citrus"], overview: "Two children descend into a deadly abyss." },
  { id: 12711, title: "Sword Art Online", year: 2012, rating: 7.0, episodes: 25, status: "FINISHED", format: "TV", genres: ["Action", "Adventure", "Fantasy"], studios: ["A-1 Pictures"], overview: "Players trapped in a virtual-reality MMO." },
];

// --- Manga (20) ------------------------------------------------------------
const MANGA: Array<{
  id: number;
  title: string;
  jpTitle?: string;
  year: number;
  rating: number;
  chapters: number;
  volumes: number;
  status: string;
  genres: string[];
  studios: string[];
  overview: string;
}> = [
  { id: 13, title: "ONE PIECE", jpTitle: "ONE PIECE", year: 1997, rating: 9.0, chapters: 1130, volumes: 110, status: "RELEASING", genres: ["Action", "Adventure", "Fantasy"], studios: ["Shueisha"], overview: "Luffy's quest to become Pirate King." },
  { id: 1, title: "Berserk", jpTitle: "ベルセルク", year: 1989, rating: 9.1, chapters: 380, volumes: 41, status: "RELEASING", genres: ["Action", "Dark Fantasy", "Horror"], studios: ["Hakusensha"], overview: "Guts pursues a bloody path of revenge." },
  { id: 6, title: "Trigun", year: 1995, rating: 8.4, chapters: 100, volumes: 3, status: "FINISHED", genres: ["Action", "Sci-Fi"], studios: ["Tokuma Shoten"], overview: "A pacifist gunman roams a desert planet." },
  { id: 11, title: "Naruto", year: 1999, rating: 7.9, chapters: 700, volumes: 72, status: "FINISHED", genres: ["Action", "Adventure", "Fantasy"], studios: ["Shueisha"], overview: "A young ninja seeks recognition." },
  { id: 20, title: "Bleach", year: 2001, rating: 7.6, chapters: 686, volumes: 74, status: "FINISHED", genres: ["Action", "Adventure", "Supernatural"], studios: ["Shueisha"], overview: "Ichigo Kurosaki becomes a Soul Reaper." },
  { id: 21, title: "One Punch-Man", year: 2009, rating: 8.5, chapters: 200, volumes: 30, status: "RELEASING", genres: ["Action", "Comedy"], studios: ["Shueisha"], overview: "A hero who can defeat any foe with a single punch." },
  { id: 26, title: "Death Note", year: 2003, rating: 8.7, chapters: 108, volumes: 12, status: "FINISHED", genres: ["Psychological", "Supernatural", "Thriller"], studios: ["Shueisha"], overview: "Light Yagami finds a notebook that kills." },
  { id: 30, title: "Fullmetal Alchemist", year: 2001, rating: 9.0, chapters: 116, volumes: 27, status: "FINISHED", genres: ["Action", "Adventure", "Fantasy"], studios: ["Square Enix"], overview: "Two brothers seek the Philosopher's Stone." },
  { id: 33, title: "JoJo no Kimyou na Bouken Part 7: Steel Ball Run", year: 2004, rating: 9.1, chapters: 95, volumes: 16, status: "FINISHED", genres: ["Action", "Adventure"], studios: ["Shueisha"], overview: "A cross-country horse race with supernatural stakes." },
  { id: 170, title: "Akira", year: 1982, rating: 8.6, chapters: 110, volumes: 6, status: "FINISHED", genres: ["Action", "Sci-Fi"], studios: ["Kodansha"], overview: "A biker gang in post-apocalyptic Neo-Tokyo." },
  { id: 215, title: "Vinland Saga", year: 2005, rating: 9.0, chapters: 210, volumes: 28, status: "RELEASING", genres: ["Action", "Adventure", "Historical"], studios: ["Kodansha"], overview: "A young Viking's quest for revenge and peace." },
  { id: 300, title: "Slam Dunk", year: 1990, rating: 8.7, chapters: 276, volumes: 31, status: "FINISHED", genres: ["Sports"], studios: ["Shueisha"], overview: "A high school basketball team." },
  { id: 443, title: "Demon Slayer: Kimetsu no Yaiba", year: 2016, rating: 8.4, chapters: 205, volumes: 23, status: "FINISHED", genres: ["Action", "Historical", "Supernatural"], studios: ["Shueisha"], overview: "Tanjiro becomes a demon slayer to cure his sister." },
  { id: 568, title: "Kaguya-sama: Love is War", year: 2015, rating: 8.6, chapters: 281, volumes: 28, status: "FINISHED", genres: ["Comedy", "Romance"], studios: ["Shueisha"], overview: "Two geniuses try to make the other confess first." },
  { id: 656, title: "Vagabond", year: 1998, rating: 9.2, chapters: 327, volumes: 37, status: "HIATUS", genres: ["Action", "Historical"], studios: ["Kodansha"], overview: "Miyamoto Musashi's path to sword mastery." },
  { id: 757, title: "Spy x Family", year: 2019, rating: 8.4, chapters: 110, volumes: 13, status: "RELEASING", genres: ["Action", "Comedy"], studios: ["Shueisha"], overview: "A fake family with real feelings." },
  { id: 851, title: "Oshi no Ko", year: 2020, rating: 8.5, chapters: 165, volumes: 16, status: "RELEASING", genres: ["Drama", "Mystery"], studios: ["Shueisha"], overview: "A doctor reincarnates as the son of an idol." },
  { id: 1000, title: "Mob Psycho 100", year: 2012, rating: 8.7, chapters: 100, volumes: 16, status: "FINISHED", genres: ["Action", "Comedy", "Supernatural"], studios: ["Shueisha"], overview: "A psychic middle schooler and his con-artist mentor." },
  { id: 1100, title: "Chainsaw Man", year: 2018, rating: 8.5, chapters: 200, volumes: 18, status: "RELEASING", genres: ["Action", "Horror", "Supernatural"], studios: ["Shueisha"], overview: "Denji merges with his devil dog Pochita." },
  { id: 1500, title: "Frieren: Beyond Journey's End", year: 2020, rating: 8.9, chapters: 130, volumes: 14, status: "RELEASING", genres: ["Adventure", "Fantasy"], studios: ["Shueisha"], overview: "An immortal elf mage reflects on her journey." },
];

// --- Books (20) ------------------------------------------------------------
// OpenLibrary sourceId is the work key (OL...W), title, year, pageCount, subjects, authors
const BOOKS: Array<{
  workKey: string;
  sourceId: string;
  title: string;
  year: number | null;
  pageCount: number | null;
  subjects: string[];
  authors: string[];
  coverId?: number | null;
  isbn?: string | null;
  description?: string | null;
  rating?: number | null;
}> = [
  { workKey: "/works/OL45883W", sourceId: "OL45883W", title: "To Kill a Mockingbird", year: 1960, pageCount: 281, subjects: ["Fiction", "Coming-of-age"], authors: ["Harper Lee"], coverId: 8226191, isbn: "9780061120084", description: "A young girl watches her father defend a Black man falsely accused in the Depression-era South.", rating: 8.7 },
  { workKey: "/works/OL27448W", sourceId: "OL27448W", title: "1984", year: 1949, pageCount: 328, subjects: ["Dystopia", "Political fiction"], authors: ["George Orwell"], coverId: 7222246, isbn: "9780451524935", description: "A totalitarian regime watches every move.", rating: 8.9 },
  { workKey: "/works/OL1168007W", sourceId: "OL1168007W", title: "Brave New World", year: 1932, pageCount: 311, subjects: ["Dystopia", "Science fiction"], authors: ["Aldous Huxley"], coverId: 8231856, isbn: "9780060850524", description: "A future society engineered for happiness.", rating: 8.6 },
  { workKey: "/works/OL81793W", sourceId: "OL81793W", title: "The Great Gatsby", year: 1925, pageCount: 180, subjects: ["Fiction", "Classic"], authors: ["F. Scott Fitzgerald"], coverId: 8231856, isbn: "9780743273565", description: "A mysterious millionaire in 1920s Long Island.", rating: 8.4 },
  { workKey: "/works/OL31992W", sourceId: "OL31992W", title: "One Hundred Years of Solitude", year: 1967, pageCount: 417, subjects: ["Magical realism", "Fiction"], authors: ["Gabriel García Márquez"], coverId: 8231991, isbn: "9780060883287", description: "The rise and fall of the Buendía family in Macondo.", rating: 8.6 },
  { workKey: "/works/OL5819456W", sourceId: "OL5819456W", title: "Pride and Prejudice", year: 1813, pageCount: 432, subjects: ["Romance", "Classic"], authors: ["Jane Austen"], coverId: 8231996, isbn: "9780141439518", description: "Elizabeth Bennet and Mr. Darcy's slow-burn romance.", rating: 8.7 },
  { workKey: "/works/OL66554W", sourceId: "OL66554W", title: "The Catcher in the Rye", year: 1951, pageCount: 277, subjects: ["Fiction", "Coming-of-age"], authors: ["J.D. Salinger"], coverId: 8232005, isbn: "9780316769488", description: "A teenager wanders New York City.", rating: 8.0 },
  { workKey: "/works/OL15333301W", sourceId: "OL15333301W", title: "The Lord of the Rings", year: 1954, pageCount: 1178, subjects: ["Fantasy", "Adventure"], authors: ["J.R.R. Tolkien"], coverId: 8232012, isbn: "9780544003415", description: "A fellowship carries the One Ring to Mount Doom.", rating: 9.0 },
  { workKey: "/works/OL81613W", sourceId: "OL81613W", title: "The Hobbit", year: 1937, pageCount: 310, subjects: ["Fantasy", "Adventure"], authors: ["J.R.R. Tolkien"], coverId: 8232016, isbn: "9780547928227", description: "Bilbo Baggins joins dwarves on a dragon-hunt.", rating: 8.7 },
  { workKey: "/works/OL81610W", sourceId: "OL81610W", title: "The Adventures of Huckleberry Finn", year: 1884, pageCount: 366, subjects: ["Fiction", "Adventure"], authors: ["Mark Twain"], coverId: 8232024, isbn: "9780142437179", description: "A boy floats down the Mississippi with an escaped slave.", rating: 8.2 },
  { workKey: "/works/OL24347890W", sourceId: "OL24347890W", title: "Crime and Punishment", year: 1866, pageCount: 671, subjects: ["Psychological fiction", "Classic"], authors: ["Fyodor Dostoevsky"], coverId: 8232028, isbn: "9780140449136", description: "A poor student commits murder in St. Petersburg.", rating: 8.7 },
  { workKey: "/works/OL24349628W", sourceId: "OL24349628W", title: "War and Peace", year: 1869, pageCount: 1225, subjects: ["Historical fiction", "Classic"], authors: ["Leo Tolstoy"], coverId: 8232041, isbn: "9780140447934", description: "Russian families during the Napoleonic Wars.", rating: 8.5 },
  { workKey: "/works/OL19989408W", sourceId: "OL19989408W", title: "Anna Karenina", year: 1877, pageCount: 864, subjects: ["Romance", "Classic"], authors: ["Leo Tolstoy"], coverId: 8232052, isbn: "9780140449174", description: "A noblewoman's tragic affair.", rating: 8.4 },
  { workKey: "/works/OL19989405W", sourceId: "OL19989405W", title: "The Brothers Karamazov", year: 1880, pageCount: 796, subjects: ["Philosophical fiction", "Classic"], authors: ["Fyodor Dostoevsky"], coverId: 8232062, isbn: "9780374528379", description: "Three brothers and their father's murder.", rating: 8.8 },
  { workKey: "/works/OL15832845W", sourceId: "OL15832845W", title: "Sapiens: A Brief History of Humankind", year: 2011, pageCount: 443, subjects: ["History", "Nonfiction"], authors: ["Yuval Noah Harari"], coverId: 8232071, isbn: "9780062316097", description: "The cognitive revolution and the rise of human societies.", rating: 8.6 },
  { workKey: "/works/OL17960118W", sourceId: "OL17960118W", title: "Thinking, Fast and Slow", year: 2011, pageCount: 499, subjects: ["Psychology", "Nonfiction"], authors: ["Daniel Kahneman"], coverId: 8232081, isbn: "9780374533557", description: "Two systems drive how we think.", rating: 8.5 },
  { workKey: "/works/OL17960121W", sourceId: "OL17960121W", title: "A Brief History of Time", year: 1988, pageCount: 256, subjects: ["Physics", "Science"], authors: ["Stephen Hawking"], coverId: 8232091, isbn: "9780553380163", description: "From the Big Bang to black holes.", rating: 8.5 },
  { workKey: "/works/OL17960124W", sourceId: "OL17960124W", title: "The Selfish Gene", year: 1976, pageCount: 360, subjects: ["Biology", "Evolution"], authors: ["Richard Dawkins"], coverId: 8232101, isbn: "9780198788607", description: "Genes as units of natural selection.", rating: 8.5 },
  { workKey: "/works/OL24236812W", sourceId: "OL24236812W", title: "Dune", year: 1965, pageCount: 658, subjects: ["Science fiction", "Fantasy"], authors: ["Frank Herbert"], coverId: 8232111, isbn: "9780441172717", description: "A desert planet, a messianic heir, a deadly spice.", rating: 8.8 },
  { workKey: "/works/OL24236815W", sourceId: "OL24236815W", title: "Foundation", year: 1951, pageCount: 244, subjects: ["Science fiction"], authors: ["Isaac Asimov"], coverId: 8232121, isbn: "9780553293357", description: "Psychohistory predicts the fall of a galactic empire.", rating: 8.7 },
];

// --- Games (20) ------------------------------------------------------------
// IGDB id, name, year, slug, storyline, summary, rating, genres, platforms
const GAMES: Array<{
  id: number;
  name: string;
  year: number;
  slug: string;
  storyline?: string;
  summary: string;
  rating: number;
  genres: string[];
  platforms: string[];
  companies: string[];
}> = [
  { id: 1020, name: "The Witcher 3: Wild Hunt", year: 2015, slug: "the-witcher-3-wild-hunt", storyline: "Geralt of Rivia searches for his adopted daughter across a war-torn continent.", summary: "An open-world RPG following monster hunter Geralt of Rivia.", rating: 9.3, genres: ["RPG", "Action"], platforms: ["PC", "PlayStation", "Xbox", "Switch"], companies: ["CD Projekt Red"] },
  { id: 1942, name: "The Witcher 2: Assassins of Kings", year: 2011, slug: "the-witcher-2", summary: "Geralt investigates the identity of the Kingslayer.", rating: 8.9, genres: ["RPG", "Action"], platforms: ["PC", "Xbox", "Mac"], companies: ["CD Projekt Red"] },
  { id: 1321, name: "Cyberpunk 2077", year: 2020, slug: "cyberpunk-2077", storyline: "V is a cyberpunk mercenary in Night City.", summary: "An open-world action RPG set in a dystopian Night City.", rating: 8.5, genres: ["RPG", "Action", "Shooter"], platforms: ["PC", "PlayStation", "Xbox"], companies: ["CD Projekt Red"] },
  { id: 121, name: "Hades", year: 2020, slug: "hades", summary: "A roguelike about Zagreus escaping the underworld.", rating: 9.0, genres: ["Roguelike", "Action"], platforms: ["PC", "Switch", "PlayStation", "Xbox"], companies: ["Supergiant Games"] },
  { id: 1256, name: "Hades II", year: 2024, slug: "hades-ii", summary: "Sequel to Hades: Melinoë battles Chronos.", rating: 9.1, genres: ["Roguelike", "Action"], platforms: ["PC", "Switch"], companies: ["Supergiant Games"] },
  { id: 7346, name: "Baldur's Gate 3", year: 2023, slug: "baldurs-gate-3", summary: "A turn-based RPG based on D&D 5e.", rating: 9.6, genres: ["RPG", "Turn-based"], platforms: ["PC", "PlayStation", "Xbox", "Mac"], companies: ["Larian Studios"] },
  { id: 1198, name: "Divinity: Original Sin 2", year: 2017, slug: "divinity-original-sin-2", summary: "A turn-based RPG with co-op.", rating: 9.0, genres: ["RPG", "Turn-based"], platforms: ["PC", "Switch", "PlayStation", "Xbox"], companies: ["Larian Studios"] },
  { id: 1877, name: "Elden Ring", year: 2022, slug: "elden-ring", summary: "A FromSoftware open-world action RPG.", rating: 9.4, genres: ["Action", "RPG"], platforms: ["PC", "PlayStation", "Xbox"], companies: ["FromSoftware", "Bandai Namco"] },
  { id: 5674, name: "Dark Souls III", year: 2016, slug: "dark-souls-iii", summary: "The final entry in the Dark Souls trilogy.", rating: 9.1, genres: ["Action", "RPG"], platforms: ["PC", "PlayStation", "Xbox"], companies: ["FromSoftware", "Bandai Namco"] },
  { id: 27000, name: "Bloodborne", year: 2015, slug: "bloodborne", summary: "A Gothic horror action RPG.", rating: 9.2, genres: ["Action", "RPG"], platforms: ["PlayStation"], companies: ["FromSoftware", "Sony"] },
  { id: 822, name: "Minecraft", year: 2011, slug: "minecraft", summary: "A sandbox game about placing blocks.", rating: 8.7, genres: ["Sandbox", "Survival"], platforms: ["PC", "PlayStation", "Xbox", "Switch", "Mobile"], companies: ["Mojang", "Microsoft"] },
  { id: 1011, name: "Stardew Valley", year: 2016, slug: "stardew-valley", summary: "A farming sim and RPG.", rating: 8.9, genres: ["Simulation", "RPG"], platforms: ["PC", "PlayStation", "Xbox", "Switch", "Mobile"], companies: ["ConcernedApe"] },
  { id: 125, name: "Disco Elysium", year: 2019, slug: "disco-elysium", summary: "A detective RPG with no combat.", rating: 9.2, genres: ["RPG", "Detective"], platforms: ["PC", "PlayStation", "Xbox", "Switch", "Mac"], companies: ["ZA/UM"] },
  { id: 2918, name: "The Legend of Zelda: Tears of the Kingdom", year: 2023, slug: "the-legend-of-zelda-tears-of-the-kingdom", summary: "An open-world adventure in Hyrule.", rating: 9.4, genres: ["Adventure", "Action"], platforms: ["Switch"], companies: ["Nintendo"] },
  { id: 734, name: "The Legend of Zelda: Breath of the Wild", year: 2017, slug: "the-legend-of-zelda-breath-of-the-wild", summary: "An open-world Hyrule reborn.", rating: 9.5, genres: ["Adventure", "Action"], platforms: ["Switch", "Wii U"], companies: ["Nintendo"] },
  { id: 3000, name: "Red Dead Redemption 2", year: 2018, slug: "red-dead-redemption-2", summary: "Arthur Morgan's final ride across the dying West.", rating: 9.5, genres: ["Action", "Adventure"], platforms: ["PC", "PlayStation", "Xbox"], companies: ["Rockstar Games"] },
  { id: 422, name: "Grand Theft Auto V", year: 2013, slug: "grand-theft-auto-v", summary: "Three criminals in Los Santos.", rating: 9.1, genres: ["Action", "Adventure"], platforms: ["PC", "PlayStation", "Xbox"], companies: ["Rockstar Games"] },
  { id: 1117, name: "Portal 2", year: 2011, slug: "portal-2", summary: "More portals, more puzzles, more GLaDOS.", rating: 9.3, genres: ["Puzzle", "Action"], platforms: ["PC", "PlayStation", "Xbox", "Mac"], companies: ["Valve"] },
  { id: 949, name: "Half-Life 2", year: 2004, slug: "half-life-2", summary: "Gordon Freeman fights through City 17.", rating: 9.1, genres: ["Action", "Shooter"], platforms: ["PC", "Xbox", "Mac", "Linux"], companies: ["Valve"] },
  { id: 2008, name: "Civilization VI", year: 2016, slug: "civilization-vi", summary: "Build an empire to stand the test of time.", rating: 8.7, genres: ["Strategy", "Turn-based"], platforms: ["PC", "Switch", "PlayStation", "Xbox", "iOS", "Android"], companies: ["Firaxis", "2K"] },
];

// --- Main -------------------------------------------------------------------

function computeFreshness(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d;
}

function toIGDBGame(g: typeof GAMES[number]): IGDBGame {
  // Build the minimum-viable IGDBGame shape the normalizeIGDB() expects.
  // Fields that aren't used downstream are null/defaulted.
  return {
    id: g.id,
    name: g.name,
    slug: g.slug,
    summary: g.summary,
    storyline: g.storyline ?? null,
    first_release_date: g.year ? Math.floor(new Date(g.year, 0, 1).getTime() / 1000) : null,
    total_rating: g.rating * 10, // IGDB 0-100
    total_rating_count: 5000,
    genres: g.genres.map((name, idx) => ({ id: idx + 1, name })) as any,
    platforms: g.platforms.map((name, idx) => ({ id: idx + 100, name })) as any,
    involved_companies: g.companies.map((company, idx) => ({
      id: idx + 1,
      company: { id: idx + 100, name: company },
      developer: true,
      publisher: true,
    })) as any,
    cover: { id: g.id, url: `//images.igdb.com/igdb/image/upload/t_cover_big/co${g.id}.jpg` } as any,
    screenshots: [],
    videos: [],
    similar_games: [],
    url: `https://www.igdb.com/games/${g.slug}`,
  } as unknown as IGDBGame;
}

async function main() {
  console.log("Seeding non-TMDB MediaItem rows…");
  console.log(`  Anime: ${ANIME.length}, Manga: ${MANGA.length}, Books: ${BOOKS.length}, Games: ${GAMES.length}`);

  let animeCreated = 0, mangaCreated = 0, booksCreated = 0, gamesCreated = 0;

  for (const a of ANIME) {
    await cacheAniListItem({
      anilistId: a.id,
      mediaType: "anime",
      title: a.title,
      originalTitle: a.jpTitle ?? null,
      overview: a.overview,
      posterPath: null,
      backdropPath: null,
      releaseDate: `${a.year}-01-01`,
      year: a.year,
      runtime: a.episodes * 24,
      rating: a.rating,
      popularity: Math.floor(50_000 + Math.random() * 200_000),
      genres: a.genres,
      metadata: {
        status: a.status,
        format: a.format,
        season: null,
        seasonYear: a.year,
        studios: a.studios,
        synonyms: [],
        chapters: null,
        volumes: null,
        episodes: a.episodes,
      },
    });
    animeCreated++;
  }

  for (const m of MANGA) {
    await cacheMangaItem({
      anilistId: m.id,
      mediaType: "manga",
      title: m.title,
      originalTitle: m.jpTitle ?? null,
      overview: m.overview,
      posterPath: null,
      backdropPath: null,
      releaseDate: `${m.year}-01-01`,
      year: m.year,
      rating: m.rating,
      popularity: Math.floor(20_000 + Math.random() * 100_000),
      genres: m.genres,
      metadata: {
        status: m.status,
        format: "MANGA",
        season: null,
        seasonYear: m.year,
        studios: m.studios,
        synonyms: [],
        chapters: m.chapters,
        volumes: m.volumes,
        episodes: null,
      },
    });
    mangaCreated++;
  }

  for (const b of BOOKS) {
    await cacheBookItem({
      openLibraryKey: b.workKey,
      sourceId: b.sourceId,
      title: b.title,
      overview: b.description ?? null,
      posterPath: null,
      backdropPath: null,
      releaseDate: b.year ? `${b.year}-01-01` : null,
      year: b.year,
      rating: b.rating ?? null,
      popularity: Math.floor(1_000 + Math.random() * 50_000),
      genres: b.subjects,
      metadata: {
        authors: b.authors,
        publishers: [],
        isbn: b.isbn ?? null,
        pageCount: b.pageCount,
        coverId: b.coverId ?? null,
        workKey: b.workKey,
      },
    });
    booksCreated++;
  }

  for (const g of GAMES) {
    await cacheGame(toIGDBGame(g));
    gamesCreated++;
  }

  // Bump freshnessUntil so the dispatcher trusts these rows for the full 30d
  // window (cacheAniListItem/etc already do this via upsertMediaItem, but
  // the migration backfill only touched rows present at migration time —
  // these new rows are fine either way).
  await prisma.mediaItem.updateMany({
    where: { source: { in: ["anilist", "openlibrary", "igdb"] } },
    data: { freshnessUntil: computeFreshness() },
  });

  console.log(`Done. anime=${animeCreated} manga=${mangaCreated} books=${booksCreated} games=${gamesCreated}`);

  // Print counts for confirmation
  for (const [source, mt] of [
    ["anilist", "anime"], ["anilist", "manga"], ["openlibrary", "book"], ["igdb", "game"],
  ] as const) {
    const n = await prisma.mediaItem.count({ where: { source, mediaType: mt } });
    console.log(`  ${source}/${mt}: ${n}`);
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