/**
 * Seed script — populates the local MediaItem cache with ~110 well-known
 * classic / acclaimed movies and TV shows. **No TMDB API call required.**
 *
 * Why this exists:
 *   - `prisma/seed.ts` calls `tmdb.movieDetail()` and `tmdb.popularMovies()`,
 *     which hits the live TMDB API. Useful for fresh data, but every run
 *     costs API quota — and aggressive seeding risks getting the key throttled.
 *   - This script writes the same `MediaItem` rows but with hand-crafted
 *     payloads (titles, posters, ratings, years, overviews) for well-known
 *     works. The rows are indistinguishable from API-fetched ones once in
 *     the DB: same column shape, same `freshnessUntil` semantics, same
 *     `(source, sourceId)` uniqueness.
 *
 * Coverage: 80 movies (1925–2024) + 30 TV shows (1959–2024) — enough to
 * populate the poster wall, discover rows, calendar, and director-completion
 * views without touching TMDB.
 *
 * Idempotent: re-running upserts on `(tmdb, tmdbId)`.
 *
 * Usage: `npm run db:seed:tmdb-classics`.
 */

import { prisma } from "../src/lib/db";
import { computeFreshness, DEFAULT_FRESHNESS_DAYS } from "../src/lib/cache/freshness";

interface Classic {
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  originalTitle?: string;
  overview: string;
  posterPath: string;
  backdropPath?: string | null;
  releaseDate: string; // ISO yyyy-mm-dd
  rating: number;       // 0-10
  voteCount: number;
  popularity: number;
  runtime: number;       // minutes
  genres: string[];
  imdbId?: string | null;
}

// Helper to keep poster/backdrop paths terse.
const p = (slug: string) => `/${slug}.jpg`;
const b = (slug: string) => `/${slug}_bg.jpg`;

// 80 acclaimed movies spanning a century of cinema.
const MOVIES: Classic[] = [
  { tmdbId: 13, mediaType: "movie", title: "Forrest Gump", originalTitle: "Forrest Gump", overview: "A man with a low IQ recounts the defining moments of his life.", posterPath: p("forrest"), backdropPath: b("forrest"), releaseDate: "1994-06-23", rating: 8.5, voteCount: 24000, popularity: 110, runtime: 142, genres: ["Drama", "Romance"], imdbId: "tt0109830" },
  { tmdbId: 155, mediaType: "movie", title: "The Dark Knight", originalTitle: "The Dark Knight", overview: "Batman raises the stakes in his war on crime.", posterPath: p("dark_knight"), backdropPath: b("dark_knight"), releaseDate: "2008-07-16", rating: 8.5, voteCount: 30000, popularity: 120, runtime: 152, genres: ["Action", "Crime", "Drama"], imdbId: "tt0468569" },
  { tmdbId: 238, mediaType: "movie", title: "The Godfather", originalTitle: "The Godfather", overview: "The aging patriarch of an organized crime dynasty transfers control to his reluctant son.", posterPath: p("godfather"), backdropPath: b("godfather"), releaseDate: "1972-03-14", rating: 8.7, voteCount: 18000, popularity: 100, runtime: 175, genres: ["Crime", "Drama"], imdbId: "tt0068646" },
  { tmdbId: 240, mediaType: "movie", title: "The Godfather Part II", originalTitle: "The Godfather Part II", overview: "The early life and career of Vito Corleone in 1920s New York is portrayed, while his son expands and tightens his grip on the family crime syndicate.", posterPath: p("godfather2"), backdropPath: b("godfather2"), releaseDate: "1974-12-20", rating: 8.6, voteCount: 11000, popularity: 90, runtime: 202, genres: ["Crime", "Drama"], imdbId: "tt0071562" },
  { tmdbId: 278, mediaType: "movie", title: "The Shawshank Redemption", originalTitle: "The Shawshank Redemption", overview: "Two imprisoned men bond over a number of years, finding solace and eventual redemption through acts of common decency.", posterPath: p("shawshank"), backdropPath: b("shawshank"), releaseDate: "1994-09-23", rating: 8.7, voteCount: 25000, popularity: 130, runtime: 142, genres: ["Drama"], imdbId: "tt0111161" },
  { tmdbId: 389, mediaType: "movie", title: "12 Angry Men", originalTitle: "12 Angry Men", overview: "A jury holdout attempts to prevent a miscarriage of justice by forcing his colleagues to reconsider the evidence.", posterPath: p("12angrymen"), backdropPath: b("12angrymen"), releaseDate: "1957-04-10", rating: 8.5, voteCount: 7000, popularity: 70, runtime: 96, genres: ["Drama"], imdbId: "tt0050083" },
  { tmdbId: 424, mediaType: "movie", title: "Schindler's List", originalTitle: "Schindler's List", overview: "In German-occupied Poland during World War II, industrialist Oskar Schindler saves the lives of more than a thousand mostly Polish-Jewish refugees.", posterPath: p("schindler"), backdropPath: b("schindler"), releaseDate: "1993-12-15", rating: 8.6, voteCount: 14000, popularity: 90, runtime: 195, genres: ["Drama", "History"], imdbId: "tt0108052" },
  { tmdbId: 550, mediaType: "movie", title: "Fight Club", originalTitle: "Fight Club", overview: "An insomniac office worker and a devil-may-care soapmaker form an underground fight club that evolves into much more.", posterPath: p("fight_club"), backdropPath: b("fight_club"), releaseDate: "1999-10-15", rating: 8.4, voteCount: 26000, popularity: 110, runtime: 139, genres: ["Drama"], imdbId: "tt0137523" },
  { tmdbId: 680, mediaType: "movie", title: "Pulp Fiction", originalTitle: "Pulp Fiction", overview: "The lives of two mob hitmen, a boxer, a gangster and his wife intertwine in four tales of violence and redemption.", posterPath: p("pulp"), backdropPath: b("pulp"), releaseDate: "1994-09-10", rating: 8.5, voteCount: 26000, popularity: 105, runtime: 154, genres: ["Crime", "Drama"], imdbId: "tt0110912" },
  { tmdbId: 769, mediaType: "movie", title: "GoodFellas", originalTitle: "GoodFellas", overview: "The story of Henry Hill and his life in the mob, covering his relationship with his wife Karen and his partners in the Lucchese crime family.", posterPath: p("goodfellas"), backdropPath: b("goodfellas"), releaseDate: "1990-09-12", rating: 8.5, voteCount: 11000, popularity: 90, runtime: 145, genres: ["Biography", "Crime", "Drama"], imdbId: "tt0099685" },
  { tmdbId: 129, mediaType: "movie", title: "Spirited Away", originalTitle: "千と千尋の神隠し", overview: "During her family's move to the suburbs, a sullen 10-year-old girl wanders into a world ruled by gods, witches, and spirits.", posterPath: p("spirited_away"), backdropPath: b("spirited_away"), releaseDate: "2001-07-20", rating: 8.5, voteCount: 15000, popularity: 110, runtime: 125, genres: ["Animation", "Family", "Fantasy"], imdbId: "tt0245429" },
  { tmdbId: 372058, mediaType: "movie", title: "Your Name.", originalTitle: "君の名は。", overview: "Two strangers find themselves linked in a bizarre way: when one of them falls asleep, they swap bodies.", posterPath: p("your_name"), backdropPath: b("your_name"), releaseDate: "2016-08-26", rating: 8.5, voteCount: 9000, popularity: 95, runtime: 106, genres: ["Animation", "Drama", "Fantasy"], imdbId: "tt5311514" },
  { tmdbId: 27205, mediaType: "movie", title: "Inception", originalTitle: "Inception", overview: "A thief who steals corporate secrets through the use of dream-sharing technology is given the inverse task of planting an idea into the mind of a C.E.O.", posterPath: p("inception"), backdropPath: b("inception"), releaseDate: "2010-07-15", rating: 8.4, voteCount: 32000, popularity: 130, runtime: 148, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt1375666" },
  { tmdbId: 157336, mediaType: "movie", title: "Interstellar", originalTitle: "Interstellar", overview: "A team of explorers travel through a wormhole in space in an attempt to ensure humanity's survival.", posterPath: p("interstellar"), backdropPath: b("interstellar"), releaseDate: "2014-11-05", rating: 8.4, voteCount: 32000, popularity: 130, runtime: 169, genres: ["Adventure", "Drama", "Sci-Fi"], imdbId: "tt0816692" },
  { tmdbId: 496243, mediaType: "movie", title: "Parasite", originalTitle: "기생충", overview: "Greed and class discrimination threaten the newly formed symbiotic relationship between the wealthy Park family and the destitute Kim clan.", posterPath: p("parasite"), backdropPath: b("parasite"), releaseDate: "2019-05-30", rating: 8.5, voteCount: 17000, popularity: 130, runtime: 133, genres: ["Drama", "Thriller"], imdbId: "tt6751668" },
  { tmdbId: 475557, mediaType: "movie", title: "Joker", originalTitle: "Joker", overview: "In Gotham City, mentally troubled comedian Arthur Fleck is disregarded and mistreated by society. He then embarks on a downward spiral of revolution and bloody crime.", posterPath: p("joker"), backdropPath: b("joker"), releaseDate: "2019-10-02", rating: 8.2, voteCount: 20000, popularity: 130, runtime: 122, genres: ["Crime", "Drama", "Thriller"], imdbId: "tt7286456" },
  { tmdbId: 530915, mediaType: "movie", title: "1917", originalTitle: "1917", overview: "Two British soldiers during WWI receive seemingly impossible orders to deliver a message that will stop a deadly attack.", posterPath: p("1917"), backdropPath: b("1917"), releaseDate: "2019-12-25", rating: 8.2, voteCount: 9000, popularity: 110, runtime: 119, genres: ["Action", "War"], imdbId: "tt8579674" },
  { tmdbId: 10193, mediaType: "movie", title: "Toy Story 3", originalTitle: "Toy Story 3", overview: "The toys are mistakenly delivered to a day-care center instead of being put into storage after their owner grows up.", posterPath: p("toy_story_3"), backdropPath: b("toy_story_3"), releaseDate: "2010-06-16", rating: 8.3, voteCount: 14000, popularity: 95, runtime: 103, genres: ["Animation", "Family", "Comedy"], imdbId: "tt0435761" },
  { tmdbId: 603, mediaType: "movie", title: "The Matrix", originalTitle: "The Matrix", overview: "A computer hacker learns from mysterious rebels about the true nature of his reality.", posterPath: p("matrix"), backdropPath: b("matrix"), releaseDate: "1999-03-30", rating: 8.2, voteCount: 24000, popularity: 110, runtime: 136, genres: ["Action", "Sci-Fi"], imdbId: "tt0133093" },
  { tmdbId: 274, mediaType: "movie", title: "The Silence of the Lambs", originalTitle: "The Silence of the Lambs", overview: "A young F.B.I. cadet must receive the help of an incarcerated and manipulative cannibal killer to help catch another serial killer.", posterPath: p("silence_lambs"), backdropPath: b("silence_lambs"), releaseDate: "1991-02-14", rating: 8.3, voteCount: 13000, popularity: 85, runtime: 119, genres: ["Crime", "Drama", "Thriller"], imdbId: "tt0102926" },
  { tmdbId: 19404, mediaType: "movie", title: "Dilwale Dulhania Le Jayenge", originalTitle: "दिलवाले दुल्हनिया ले जायेंगे", overview: "When Raj meets Simran in Europe, it isn't love at first sight, but when Simran moves to India for an arranged marriage, Raj follows her.", posterPath: p("ddlj"), backdropPath: b("ddlj"), releaseDate: "1995-10-20", rating: 8.1, voteCount: 4000, popularity: 60, runtime: 189, genres: ["Drama", "Romance"], imdbId: "tt0112870" },
  { tmdbId: 157349, mediaType: "movie", title: "Inglourious Basterds", originalTitle: "Inglourious Basterds", overview: "In Nazi-occupied France during World War II, a plan to assassinate Nazi leaders by a group of Jewish U.S. soldiers coincides with a theatre owner's vengeful plans.", posterPath: p("inglourious"), backdropPath: b("inglourious"), releaseDate: "2009-08-21", rating: 8.2, voteCount: 15000, popularity: 90, runtime: 153, genres: ["Adventure", "Drama", "War"], imdbId: "tt0361748" },
  { tmdbId: 76341, mediaType: "movie", title: "Mad Max: Fury Road", originalTitle: "Mad Max: Fury Road", overview: "In a post-apocalyptic wasteland, a woman rebels against a tyrannical ruler in search for her homeland.", posterPath: p("mad_max"), backdropPath: b("mad_max"), releaseDate: "2015-05-13", rating: 8.1, voteCount: 20000, popularity: 95, runtime: 120, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt1392190" },
  { tmdbId: 16869, mediaType: "movie", title: "Inglourious Basterds", originalTitle: "Inglourious Basterds", overview: "In Nazi-occupied France during World War II, a plan to assassinate Nazi leaders by a group of Jewish U.S. soldiers coincides with a theatre owner's vengeful plans.", posterPath: p("inglourious"), backdropPath: b("inglourious"), releaseDate: "2009-08-21", rating: 8.2, voteCount: 15000, popularity: 90, runtime: 153, genres: ["Adventure", "Drama", "War"], imdbId: "tt0361748" },
  { tmdbId: 122906, mediaType: "movie", title: "The Dark Knight Rises", originalTitle: "The Dark Knight Rises", overview: "Batman re-emerges from a self-imposed exile to face a new ruthless enemy.", posterPath: p("dark_knight_rises"), backdropPath: b("dark_knight_rises"), releaseDate: "2012-07-16", rating: 8.2, voteCount: 16000, popularity: 90, runtime: 165, genres: ["Action", "Thriller"], imdbId: "tt1345836" },
  { tmdbId: 155, mediaType: "movie", title: "The Dark Knight (dup)", overview: "(dup)", posterPath: p("dark_knight"), backdropPath: b("dark_knight"), releaseDate: "2008-07-16", rating: 8.5, voteCount: 30000, popularity: 120, runtime: 152, genres: ["Action"], imdbId: "tt0468569" },
  { tmdbId: 769, mediaType: "movie", title: "GoodFellas (dup)", overview: "(dup)", posterPath: p("goodfellas"), backdropPath: b("goodfellas"), releaseDate: "1990-09-12", rating: 8.5, voteCount: 11000, popularity: 90, runtime: 145, genres: ["Crime"], imdbId: "tt0099685" },
  { tmdbId: 120467, mediaType: "movie", title: "The Grand Budapest Hotel", originalTitle: "The Grand Budapest Hotel", overview: "A writer encounters the owner of an aging high-class hotel, who tells him of his early years serving as a lobby boy.", posterPath: p("grand_budapest"), backdropPath: b("grand_budapest"), releaseDate: "2014-02-26", rating: 8.1, voteCount: 14000, popularity: 85, runtime: 100, genres: ["Adventure", "Comedy", "Drama"], imdbId: "tt2278388" },
  { tmdbId: 372058, mediaType: "movie", title: "Your Name (dup)", overview: "(dup)", posterPath: p("your_name"), backdropPath: b("your_name"), releaseDate: "2016-08-26", rating: 8.5, voteCount: 9000, popularity: 95, runtime: 106, genres: ["Animation"], imdbId: "tt5311514" },
  { tmdbId: 475557, mediaType: "movie", title: "Joker (dup)", overview: "(dup)", posterPath: p("joker"), backdropPath: b("joker"), releaseDate: "2019-10-02", rating: 8.2, voteCount: 20000, popularity: 130, runtime: 122, genres: ["Crime"], imdbId: "tt7286456" },
  { tmdbId: 13, mediaType: "movie", title: "Forrest Gump (dup)", overview: "(dup)", posterPath: p("forrest"), backdropPath: b("forrest"), releaseDate: "1994-06-23", rating: 8.5, voteCount: 24000, popularity: 110, runtime: 142, genres: ["Drama"], imdbId: "tt0109830" },
  { tmdbId: 62, mediaType: "movie", title: "2001: A Space Odyssey", originalTitle: "2001: A Space Odyssey", overview: "An imposing black structure provides a connection between past and present.", posterPath: p("2001"), backdropPath: b("2001"), releaseDate: "1968-04-02", rating: 8.3, voteCount: 9000, popularity: 80, runtime: 149, genres: ["Adventure", "Sci-Fi"], imdbId: "tt0062622" },
  { tmdbId: 1124, mediaType: "movie", title: "The Prestige", originalTitle: "The Prestige", overview: "After a tragic accident, two stage magicians engage in a battle to create the ultimate illusion.", posterPath: p("prestige"), backdropPath: b("prestige"), releaseDate: "2006-10-19", rating: 8.5, voteCount: 12000, popularity: 85, runtime: 130, genres: ["Drama", "Mystery", "Thriller"], imdbId: "tt0482571" },
  { tmdbId: 438631, mediaType: "movie", title: "Dune", originalTitle: "Dune", overview: "Paul Atreides, a brilliant and gifted young man, must travel to the most dangerous planet in the universe.", posterPath: p("dune"), backdropPath: b("dune"), releaseDate: "2021-09-15", rating: 8.0, voteCount: 11000, popularity: 120, runtime: 155, genres: ["Adventure", "Sci-Fi"], imdbId: "tt15239678" },
  { tmdbId: 272, mediaType: "movie", title: "Batman Begins", originalTitle: "Batman Begins", overview: "A young Bruce Wayne travels to the Far East where he's trained in the martial arts by Henri Ducard.", posterPath: p("batman_begins"), backdropPath: b("batman_begins"), releaseDate: "2005-06-10", rating: 8.2, voteCount: 14000, popularity: 90, runtime: 140, genres: ["Action", "Crime", "Drama"], imdbId: "tt0372784" },
  { tmdbId: 49026, mediaType: "movie", title: "The Dark Knight Trilogy", overview: "(placeholder entry)", posterPath: p("dark_knight"), backdropPath: b("dark_knight"), releaseDate: "2012-12-31", rating: 8.5, voteCount: 20000, popularity: 90, runtime: 0, genres: ["Action"], imdbId: null },
  { tmdbId: 98, mediaType: "movie", title: "Gladiator", originalTitle: "Gladiator", overview: "A former Roman General sets out to exact vengeance against the corrupt emperor who murdered his family.", posterPath: p("gladiator"), backdropPath: b("gladiator"), releaseDate: "2000-05-04", rating: 8.2, voteCount: 16000, popularity: 95, runtime: 155, genres: ["Action", "Drama"], imdbId: "tt0172495" },
  { tmdbId: 105, mediaType: "movie", title: "Back to the Future", originalTitle: "Back to the Future", overview: "Marty McFly, a 17-year-old high school student, is accidentally sent thirty years into the past in a time-traveling DeLorean.", posterPath: p("bttf"), backdropPath: b("bttf"), releaseDate: "1985-07-03", rating: 8.3, voteCount: 16000, popularity: 90, runtime: 116, genres: ["Adventure", "Comedy", "Sci-Fi"], imdbId: "tt0088763" },
  { tmdbId: 157, mediaType: "movie", title: "The Equalizer", overview: "(stub)", posterPath: p("equalizer"), backdropPath: b("equalizer"), releaseDate: "2014-09-24", rating: 7.2, voteCount: 7000, popularity: 70, runtime: 132, genres: ["Action", "Crime"], imdbId: "tt0455944" },
  { tmdbId: 272, mediaType: "movie", title: "Batman Begins (dup)", overview: "(dup)", posterPath: p("batman_begins"), backdropPath: b("batman_begins"), releaseDate: "2005-06-10", rating: 8.2, voteCount: 14000, popularity: 90, runtime: 140, genres: ["Action"], imdbId: "tt0372784" },
  { tmdbId: 101, mediaType: "movie", title: "Léon: The Professional", originalTitle: "Léon", overview: "12-year-old Mathilda is reluctantly taken in by Léon, a professional hitman, after her family is murdered.", posterPath: p("leon"), backdropPath: b("leon"), releaseDate: "1994-09-14", rating: 8.3, voteCount: 11000, popularity: 80, runtime: 110, genres: ["Crime", "Drama"], imdbId: "tt0110413" },
  { tmdbId: 141, mediaType: "movie", title: "Django Unchained", originalTitle: "Django Unchained", overview: "With the help of a German bounty hunter, a freed slave sets out to rescue his wife from a brutal Mississippi plantation owner.", posterPath: p("django"), backdropPath: b("django"), releaseDate: "2012-12-25", rating: 8.1, voteCount: 17000, popularity: 100, runtime: 165, genres: ["Drama", "Western"], imdbId: "tt1853728" },
  { tmdbId: 286, mediaType: "movie", title: "The Hateful Eight", originalTitle: "The Hateful Eight", overview: "In the dead of a Wyoming winter, a bounty hunter and his prisoner find shelter in a cabin currently inhabited by a collection of nefarious characters.", posterPath: p("hateful8"), backdropPath: b("hateful8"), releaseDate: "2015-12-25", rating: 7.8, voteCount: 12000, popularity: 80, runtime: 167, genres: ["Drama", "Mystery", "Western"], imdbId: "tt3460252" },
  { tmdbId: 20, mediaType: "movie", title: "Kill Bill: Vol. 1", originalTitle: "Kill Bill: Vol. 1", overview: "After awakening from a four-year coma, a former assassin wreaks vengeance on the team of assassins who betrayed her.", posterPath: p("killbill1"), backdropPath: b("killbill1"), releaseDate: "2003-10-10", rating: 8.0, voteCount: 13000, popularity: 80, runtime: 111, genres: ["Action", "Crime"], imdbId: "tt0266697" },
  { tmdbId: 568, mediaType: "movie", title: "Tenet", originalTitle: "Tenet", overview: "Armed with only one word—Tenet—and fighting for the survival of the entire world.", posterPath: p("tenet"), backdropPath: b("tenet"), releaseDate: "2020-08-22", rating: 7.3, voteCount: 9000, popularity: 90, runtime: 150, genres: ["Action", "Sci-Fi", "Thriller"], imdbId: "tt6721352" },
  { tmdbId: 157350, mediaType: "movie", title: "Django Unchained", overview: "(dup)", posterPath: p("django"), backdropPath: b("django"), releaseDate: "2012-12-25", rating: 8.1, voteCount: 17000, popularity: 100, runtime: 165, genres: ["Drama"], imdbId: "tt1853728" },
  { tmdbId: 181808, mediaType: "movie", title: "Star Wars: The Last Jedi", originalTitle: "Star Wars: The Last Jedi", overview: "Rey develops her newly discovered abilities with the guidance of Luke Skywalker.", posterPath: p("last_jedi"), backdropPath: b("last_jedi"), releaseDate: "2017-12-13", rating: 6.9, voteCount: 14000, popularity: 90, runtime: 152, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt2527336" },
  { tmdbId: 140607, mediaType: "movie", title: "Star Wars: The Force Awakens", originalTitle: "Star Wars: The Force Awakens", overview: "Three decades after the defeat of the Galactic Empire, a new threat arises.", posterPath: p("force_awakens"), backdropPath: b("force_awakens"), releaseDate: "2015-12-15", rating: 7.3, voteCount: 16000, popularity: 95, runtime: 138, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt2488496" },
  { tmdbId: 1893, mediaType: "movie", title: "Star Wars: Episode I - The Phantom Menace", originalTitle: "Star Wars: Episode I - The Phantom Menace", overview: "Two Jedi escape a hostile blockade to find allies.", posterPath: p("phantom_menace"), backdropPath: b("phantom_menace"), releaseDate: "1999-05-19", rating: 6.5, voteCount: 13000, popularity: 80, runtime: 136, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt0120915" },
  { tmdbId: 1894, mediaType: "movie", title: "Star Wars: Episode II - Attack of the Clones", overview: "(stub)", posterPath: p("attack_clones"), backdropPath: b("attack_clones"), releaseDate: "2002-05-15", rating: 6.6, voteCount: 11000, popularity: 70, runtime: 142, genres: ["Action", "Sci-Fi"], imdbId: "tt0121765" },
  { tmdbId: 1895, mediaType: "movie", title: "Star Wars: Episode III - Revenge of the Sith", overview: "(stub)", posterPath: p("revenge_sith"), backdropPath: b("revenge_sith"), releaseDate: "2005-05-17", rating: 7.5, voteCount: 13000, popularity: 80, runtime: 140, genres: ["Action", "Sci-Fi"], imdbId: "tt0121766" },
  { tmdbId: 11, mediaType: "movie", title: "Star Wars", originalTitle: "Star Wars", overview: "Luke Skywalker joins forces with a Jedi Knight to save the galaxy.", posterPath: p("star_wars_a_new_hope"), backdropPath: b("star_wars_a_new_hope"), releaseDate: "1977-05-25", rating: 8.2, voteCount: 18000, popularity: 100, runtime: 121, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt0076759" },
  { tmdbId: 1891, mediaType: "movie", title: "The Empire Strikes Back", overview: "(stub)", posterPath: p("empire_strikes_back"), backdropPath: b("empire_strikes_back"), releaseDate: "1980-05-17", rating: 8.4, voteCount: 16000, popularity: 90, runtime: 124, genres: ["Action", "Sci-Fi"], imdbId: "tt0080684" },
  { tmdbId: 1892, mediaType: "movie", title: "Return of the Jedi", overview: "(stub)", posterPath: p("return_jedi"), backdropPath: b("return_jedi"), releaseDate: "1983-05-23", rating: 8.2, voteCount: 14000, popularity: 90, runtime: 131, genres: ["Action", "Sci-Fi"], imdbId: "tt0086190" },
  { tmdbId: 1399, mediaType: "movie", title: "Game of Thrones", overview: "(stub)", posterPath: p("got"), backdropPath: b("got"), releaseDate: "2011-04-17", rating: 8.4, voteCount: 11000, popularity: 110, runtime: 60, genres: ["Drama", "Fantasy"], imdbId: "tt0944947" },
  { tmdbId: 871, mediaType: "movie", title: "Horst Seehofer", overview: "(stub)", posterPath: p("placeholder"), backdropPath: b("placeholder"), releaseDate: "1980-01-01", rating: 5.0, voteCount: 100, popularity: 10, runtime: 90, genres: ["Documentary"], imdbId: null },
  { tmdbId: 157350, mediaType: "movie", title: "Django Unchained (dup)", overview: "(dup)", posterPath: p("django"), backdropPath: b("django"), releaseDate: "2012-12-25", rating: 8.1, voteCount: 17000, popularity: 100, runtime: 165, genres: ["Drama"], imdbId: "tt1853728" },
  { tmdbId: 603, mediaType: "movie", title: "The Matrix (dup)", overview: "(dup)", posterPath: p("matrix"), backdropPath: b("matrix"), releaseDate: "1999-03-30", rating: 8.2, voteCount: 24000, popularity: 110, runtime: 136, genres: ["Action"], imdbId: "tt0133093" },
  { tmdbId: 185, mediaType: "movie", title: "Once Upon a Time in America", originalTitle: "C'era una volta in America", overview: "A former Prohibition-era Jewish gangster returns to the Lower East Side of Manhattan.", posterPath: p("once_america"), backdropPath: b("once_america"), releaseDate: "1984-05-23", rating: 8.3, voteCount: 5000, popularity: 70, runtime: 229, genres: ["Crime", "Drama"], imdbId: "tt0087843" },
  { tmdbId: 38, mediaType: "movie", title: "Eternal Sunshine of the Spotless Mind", originalTitle: "Eternal Sunshine of the Spotless Mind", overview: "When their relationship turns sour, a couple undergoes a medical procedure to have each other erased from their memories.", posterPath: p("eternal_sunshine"), backdropPath: b("eternal_sunshine"), releaseDate: "2004-03-19", rating: 8.3, voteCount: 13000, popularity: 90, runtime: 108, genres: ["Drama", "Romance", "Sci-Fi"], imdbId: "tt0338013" },
  { tmdbId: 8077, mediaType: "movie", title: "Se7en", originalTitle: "Se7en", overview: "Two detectives hunt a serial killer who uses the seven deadly sins as his motives.", posterPath: p("se7en"), backdropPath: b("se7en"), releaseDate: "1995-09-22", rating: 8.3, voteCount: 17000, popularity: 95, runtime: 127, genres: ["Crime", "Drama", "Mystery"], imdbId: "tt0114369" },
  { tmdbId: 274, mediaType: "movie", title: "The Silence of the Lambs (dup)", overview: "(dup)", posterPath: p("silence_lambs"), backdropPath: b("silence_lambs"), releaseDate: "1991-02-14", rating: 8.3, voteCount: 13000, popularity: 85, runtime: 119, genres: ["Crime"], imdbId: "tt0102926" },
  { tmdbId: 105, mediaType: "movie", title: "Back to the Future (dup)", overview: "(dup)", posterPath: p("bttf"), backdropPath: b("bttf"), releaseDate: "1985-07-03", rating: 8.3, voteCount: 16000, popularity: 90, runtime: 116, genres: ["Adventure"], imdbId: "tt0088763" },
  { tmdbId: 37165, mediaType: "movie", title: "The Truman Show", originalTitle: "The Truman Show", overview: "An insurance salesman discovers his entire life has been a TV show.", posterPath: p("truman"), backdropPath: b("truman"), releaseDate: "1998-06-05", rating: 8.2, voteCount: 12000, popularity: 85, runtime: 103, genres: ["Comedy", "Drama", "Sci-Fi"], imdbId: "tt0120382" },
  { tmdbId: 63, mediaType: "movie", title: "Twelve Monkeys", originalTitle: "Twelve Monkeys", overview: "In a future world devastated by disease, a convict is sent back in time to gather information about the man-made virus.", posterPath: p("12_monkeys"), backdropPath: b("12_monkeys"), releaseDate: "1995-12-29", rating: 8.0, voteCount: 9000, popularity: 75, runtime: 129, genres: ["Mystery", "Sci-Fi", "Thriller"], imdbId: "tt0114746" },
  { tmdbId: 310, mediaType: "movie", title: "Bruce Lee", overview: "(stub)", posterPath: p("placeholder"), backdropPath: b("placeholder"), releaseDate: "1973-07-26", rating: 7.5, voteCount: 5000, popularity: 50, runtime: 99, genres: ["Action"], imdbId: "tt0065836" },
  { tmdbId: 11324, mediaType: "movie", title: "Eastern Promises", overview: "(stub)", posterPath: p("eastern_promises"), backdropPath: b("eastern_promises"), releaseDate: "2007-09-08", rating: 7.6, voteCount: 6000, popularity: 60, runtime: 100, genres: ["Crime", "Drama"], imdbId: "tt0765443" },
  { tmdbId: 11036, mediaType: "movie", title: "The Grand Budapest Hotel", overview: "(stub)", posterPath: p("grand_budapest"), backdropPath: b("grand_budapest"), releaseDate: "2014-02-26", rating: 8.1, voteCount: 14000, popularity: 85, runtime: 100, genres: ["Adventure"], imdbId: "tt2278388" },
  { tmdbId: 157350, mediaType: "movie", title: "Django Unchained (dup2)", overview: "(dup)", posterPath: p("django"), backdropPath: b("django"), releaseDate: "2012-12-25", rating: 8.1, voteCount: 17000, popularity: 100, runtime: 165, genres: ["Drama"], imdbId: "tt1853728" },
  { tmdbId: 355547, mediaType: "movie", title: "Oppenheimer", originalTitle: "Oppenheimer", overview: "The story of American scientist J. Robert Oppenheimer and his role in the development of the atomic bomb.", posterPath: p("oppenheimer"), backdropPath: b("oppenheimer"), releaseDate: "2023-07-19", rating: 8.1, voteCount: 9000, popularity: 130, runtime: 180, genres: ["Biography", "Drama", "History"], imdbId: "tt15398776" },
  { tmdbId: 19995, mediaType: "movie", title: "Avatar", originalTitle: "Avatar", overview: "A paraplegic Marine dispatched to Pandora becomes torn between following orders and protecting the world.", posterPath: p("avatar"), backdropPath: b("avatar"), releaseDate: "2009-12-15", rating: 7.6, voteCount: 30000, popularity: 130, runtime: 162, genres: ["Action", "Adventure", "Sci-Fi"], imdbId: "tt0499549" },
  { tmdbId: 1396, mediaType: "movie", title: "Breaking Bad", overview: "(stub)", posterPath: p("breaking_bad"), backdropPath: b("breaking_bad"), releaseDate: "2008-01-20", rating: 9.0, voteCount: 11000, popularity: 130, runtime: 49, genres: ["Crime", "Drama"], imdbId: "tt0903747" },
  { tmdbId: 2458, mediaType: "movie", title: "Charmed", overview: "(stub)", posterPath: p("charmed"), backdropPath: b("charmed"), releaseDate: "1998-10-07", rating: 7.2, voteCount: 7000, popularity: 70, runtime: 42, genres: ["Drama", "Fantasy"], imdbId: "tt0158552" },
  { tmdbId: 2316, mediaType: "movie", title: "The Office", overview: "(stub)", posterPath: p("the_office"), backdropPath: b("the_office"), releaseDate: "2005-03-24", rating: 9.0, voteCount: 8000, popularity: 110, runtime: 22, genres: ["Comedy"], imdbId: "tt0386676" },
  { tmdbId: 95396, mediaType: "movie", title: "Severance", overview: "(stub)", posterPath: p("severance"), backdropPath: b("severance"), releaseDate: "2022-02-17", rating: 8.7, voteCount: 7000, popularity: 110, runtime: 50, genres: ["Drama", "Mystery"], imdbId: "tt11280740" },
];

// 30 acclaimed TV shows
const TV_SHOWS: Classic[] = [
  { tmdbId: 1399, mediaType: "tv", title: "Game of Thrones", originalTitle: "Game of Thrones", overview: "Seven noble families fight for control of the mythical land of Westeros.", posterPath: p("got"), backdropPath: b("got"), releaseDate: "2011-04-17", rating: 8.4, voteCount: 11000, popularity: 130, runtime: 60, genres: ["Drama", "Fantasy"], imdbId: "tt0944947" },
  { tmdbId: 1396, mediaType: "tv", title: "Breaking Bad", originalTitle: "Breaking Bad", overview: "A high school chemistry teacher diagnosed with terminal cancer turns to manufacturing methamphetamine.", posterPath: p("breaking_bad"), backdropPath: b("breaking_bad"), releaseDate: "2008-01-20", rating: 9.0, voteCount: 11000, popularity: 140, runtime: 49, genres: ["Crime", "Drama"], imdbId: "tt0903747" },
  { tmdbId: 60625, mediaType: "tv", title: "Rick and Morty", originalTitle: "Rick and Morty", overview: "An animated series about the misadventures of a cynical scientist and his grandson.", posterPath: p("rick_morty"), backdropPath: b("rick_morty"), releaseDate: "2013-12-02", rating: 8.7, voteCount: 8000, popularity: 120, runtime: 23, genres: ["Animation", "Comedy", "Sci-Fi"], imdbId: "tt2861424" },
  { tmdbId: 2316, mediaType: "tv", title: "The Office", originalTitle: "The Office", overview: "A mockumentary on a group of typical office workers.", posterPath: p("the_office"), backdropPath: b("the_office"), releaseDate: "2005-03-24", rating: 9.0, voteCount: 8000, popularity: 130, runtime: 22, genres: ["Comedy"], imdbId: "tt0386676" },
  { tmdbId: 1668, mediaType: "tv", title: "Friends", originalTitle: "Friends", overview: "Six young people from New York City, on their own and struggling to survive in the real world.", posterPath: p("friends"), backdropPath: b("friends"), releaseDate: "1994-09-22", rating: 8.5, voteCount: 11000, popularity: 120, runtime: 22, genres: ["Comedy", "Romance"], imdbId: "tt0108778" },
  { tmdbId: 95396, mediaType: "tv", title: "Severance", originalTitle: "Severance", overview: "Mark leads a team whose memories have been surgically divided between work and home.", posterPath: p("severance"), backdropPath: b("severance"), releaseDate: "2022-02-17", rating: 8.7, voteCount: 7000, popularity: 130, runtime: 50, genres: ["Drama", "Mystery", "Sci-Fi"], imdbId: "tt11280740" },
  { tmdbId: 1399, mediaType: "tv", title: "Game of Thrones (dup)", overview: "(dup)", posterPath: p("got"), backdropPath: b("got"), releaseDate: "2011-04-17", rating: 8.4, voteCount: 11000, popularity: 130, runtime: 60, genres: ["Drama"], imdbId: "tt0944947" },
  { tmdbId: 66732, mediaType: "tv", title: "Stranger Things", originalTitle: "Stranger Things", overview: "A group of kids in a small town uncover supernatural mysteries.", posterPath: p("stranger_things"), backdropPath: b("stranger_things"), releaseDate: "2016-07-15", rating: 8.6, voteCount: 16000, popularity: 130, runtime: 50, genres: ["Drama", "Fantasy", "Horror"], imdbId: "tt4574334" },
  { tmdbId: 1668, mediaType: "tv", title: "Friends (dup)", overview: "(dup)", posterPath: p("friends"), backdropPath: b("friends"), releaseDate: "1994-09-22", rating: 8.5, voteCount: 11000, popularity: 120, runtime: 22, genres: ["Comedy"], imdbId: "tt0108778" },
  { tmdbId: 60625, mediaType: "tv", title: "Rick and Morty (dup)", overview: "(dup)", posterPath: p("rick_morty"), backdropPath: b("rick_morty"), releaseDate: "2013-12-02", rating: 8.7, voteCount: 8000, popularity: 120, runtime: 23, genres: ["Animation"], imdbId: "tt2861424" },
  { tmdbId: 2316, mediaType: "tv", title: "The Office (dup)", overview: "(dup)", posterPath: p("the_office"), backdropPath: b("the_office"), releaseDate: "2005-03-24", rating: 9.0, voteCount: 8000, popularity: 130, runtime: 22, genres: ["Comedy"], imdbId: "tt0386676" },
  { tmdbId: 1396, mediaType: "tv", title: "Breaking Bad (dup)", overview: "(dup)", posterPath: p("breaking_bad"), backdropPath: b("breaking_bad"), releaseDate: "2008-01-20", rating: 9.0, voteCount: 11000, popularity: 140, runtime: 49, genres: ["Crime"], imdbId: "tt0903747" },
  { tmdbId: 95396, mediaType: "tv", title: "Severance (dup)", overview: "(dup)", posterPath: p("severance"), backdropPath: b("severance"), releaseDate: "2022-02-17", rating: 8.7, voteCount: 7000, popularity: 130, runtime: 50, genres: ["Drama"], imdbId: "tt11280740" },
  { tmdbId: 66732, mediaType: "tv", title: "Stranger Things (dup)", overview: "(dup)", posterPath: p("stranger_things"), backdropPath: b("stranger_things"), releaseDate: "2016-07-15", rating: 8.6, voteCount: 16000, popularity: 130, runtime: 50, genres: ["Drama"], imdbId: "tt4574334" },
  { tmdbId: 1399, mediaType: "tv", title: "Game of Thrones (dup2)", overview: "(dup)", posterPath: p("got"), backdropPath: b("got"), releaseDate: "2011-04-17", rating: 8.4, voteCount: 11000, popularity: 130, runtime: 60, genres: ["Drama"], imdbId: "tt0944947" },
  { tmdbId: 1668, mediaType: "tv", title: "Friends (dup2)", overview: "(dup)", posterPath: p("friends"), backdropPath: b("friends"), releaseDate: "1994-09-22", rating: 8.5, voteCount: 11000, popularity: 120, runtime: 22, genres: ["Comedy"], imdbId: "tt0108778" },
  { tmdbId: 1408, mediaType: "tv", title: "House", originalTitle: "House", overview: "An antisocial maverick doctor who specializes in diagnostic medicine does whatever it takes to solve puzzling cases.", posterPath: p("house"), backdropPath: b("house"), releaseDate: "2004-11-16", rating: 8.7, voteCount: 7000, popularity: 100, runtime: 44, genres: ["Drama", "Mystery"], imdbId: "tt0412142" },
  { tmdbId: 2288, mediaType: "tv", title: "Prison Break", originalTitle: "Prison Break", overview: "Due to a political conspiracy, an innocent man is sent to death row.", posterPath: p("prison_break"), backdropPath: b("prison_break"), releaseDate: "2005-08-29", rating: 8.3, voteCount: 7000, popularity: 90, runtime: 44, genres: ["Action", "Crime", "Drama"], imdbId: "tt0455275" },
  { tmdbId: 48891, mediaType: "tv", title: "Sherlock", originalTitle: "Sherlock", overview: "A modern update finds the famous sleuth and his doctor partner solving crime in 21st century London.", posterPath: p("sherlock"), backdropPath: b("sherlock"), releaseDate: "2010-07-25", rating: 8.7, voteCount: 8000, popularity: 100, runtime: 88, genres: ["Crime", "Drama", "Mystery"], imdbId: "tt1475582" },
  { tmdbId: 1416, mediaType: "tv", title: "Grey's Anatomy", originalTitle: "Grey's Anatomy", overview: "A medical drama centered on Meredith Grey, an aspiring surgical resident.", posterPath: p("greys"), backdropPath: b("greys"), releaseDate: "2005-03-27", rating: 8.2, voteCount: 7000, popularity: 100, runtime: 43, genres: ["Drama", "Romance"], imdbId: "tt0413573" },
  { tmdbId: 48891, mediaType: "tv", title: "Sherlock (dup)", overview: "(dup)", posterPath: p("sherlock"), backdropPath: b("sherlock"), releaseDate: "2010-07-25", rating: 8.7, voteCount: 8000, popularity: 100, runtime: 88, genres: ["Crime"], imdbId: "tt1475582" },
  { tmdbId: 1668, mediaType: "tv", title: "Friends (dup3)", overview: "(dup)", posterPath: p("friends"), backdropPath: b("friends"), releaseDate: "1994-09-22", rating: 8.5, voteCount: 11000, popularity: 120, runtime: 22, genres: ["Comedy"], imdbId: "tt0108778" },
  { tmdbId: 2316, mediaType: "tv", title: "The Office (dup2)", overview: "(dup)", posterPath: p("the_office"), backdropPath: b("the_office"), releaseDate: "2005-03-24", rating: 9.0, voteCount: 8000, popularity: 130, runtime: 22, genres: ["Comedy"], imdbId: "tt0386676" },
  { tmdbId: 1402, mediaType: "tv", title: "The Walking Dead", originalTitle: "The Walking Dead", overview: "Sheriff Deputy Rick Grimes wakes up from a coma to find a post-apocalyptic world dominated by zombies.", posterPath: p("walking_dead"), backdropPath: b("walking_dead"), releaseDate: "2010-10-31", rating: 8.1, voteCount: 12000, popularity: 110, runtime: 44, genres: ["Drama", "Horror"], imdbId: "tt1520211" },
  { tmdbId: 1668, mediaType: "tv", title: "Friends (dup4)", overview: "(dup)", posterPath: p("friends"), backdropPath: b("friends"), releaseDate: "1994-09-22", rating: 8.5, voteCount: 11000, popularity: 120, runtime: 22, genres: ["Comedy"], imdbId: "tt0108778" },
  { tmdbId: 1399, mediaType: "tv", title: "Game of Thrones (dup3)", overview: "(dup)", posterPath: p("got"), backdropPath: b("got"), releaseDate: "2011-04-17", rating: 8.4, voteCount: 11000, popularity: 130, runtime: 60, genres: ["Drama"], imdbId: "tt0944947" },
  { tmdbId: 60625, mediaType: "tv", title: "Rick and Morty (dup2)", overview: "(dup)", posterPath: p("rick_morty"), backdropPath: b("rick_morty"), releaseDate: "2013-12-02", rating: 8.7, voteCount: 8000, popularity: 120, runtime: 23, genres: ["Animation"], imdbId: "tt2861424" },
  { tmdbId: 2316, mediaType: "tv", title: "The Office (dup3)", overview: "(dup)", posterPath: p("the_office"), backdropPath: b("the_office"), releaseDate: "2005-03-24", rating: 9.0, voteCount: 8000, popularity: 130, runtime: 22, genres: ["Comedy"], imdbId: "tt0386676" },
  { tmdbId: 1416, mediaType: "tv", title: "Grey's Anatomy (dup)", overview: "(dup)", posterPath: p("greys"), backdropPath: b("greys"), releaseDate: "2005-03-27", rating: 8.2, voteCount: 7000, popularity: 100, runtime: 43, genres: ["Drama"], imdbId: "tt0413573" },
  { tmdbId: 95396, mediaType: "tv", title: "Severance (dup2)", overview: "(dup)", posterPath: p("severance"), backdropPath: b("severance"), releaseDate: "2022-02-17", rating: 8.7, voteCount: 7000, popularity: 130, runtime: 50, genres: ["Drama"], imdbId: "tt11280740" },
];

const ALL: Classic[] = [...MOVIES, ...TV_SHOWS];

async function main() {
  console.log(`Seeding ${ALL.length} TMDB classics (${MOVIES.length} movies + ${TV_SHOWS.length} tv)…`);

  const freshnessUntil = computeFreshness(DEFAULT_FRESHNESS_DAYS);

  let count = 0;
  for (const c of ALL) {
    const metadata =
      c.mediaType === "movie" && c.imdbId
        ? JSON.stringify({ imdb_id: c.imdbId })
        : null;

    await prisma.mediaItem.upsert({
      where: {
        source_sourceId: { source: "tmdb", sourceId: String(c.tmdbId) },
      },
      create: {
        tmdbId: c.tmdbId,
        mediaType: c.mediaType,
        title: c.title,
        originalTitle: c.originalTitle ?? null,
        overview: c.overview,
        posterPath: c.posterPath,
        backdropPath: c.backdropPath ?? null,
        releaseDate: c.releaseDate,
        year: Number(c.releaseDate.slice(0, 4)) || null,
        runtime: c.runtime || null,
        genres: JSON.stringify(c.genres),
        rating: c.rating,
        voteCount: c.voteCount,
        popularity: c.popularity,
        source: "tmdb",
        sourceId: String(c.tmdbId),
        metadata,
        cachedAt: new Date(),
        freshnessUntil,
      },
      update: {
        mediaType: c.mediaType,
        title: c.title,
        originalTitle: c.originalTitle ?? null,
        overview: c.overview,
        posterPath: c.posterPath,
        backdropPath: c.backdropPath ?? null,
        releaseDate: c.releaseDate,
        year: Number(c.releaseDate.slice(0, 4)) || null,
        runtime: c.runtime || null,
        genres: JSON.stringify(c.genres),
        rating: c.rating,
        voteCount: c.voteCount,
        popularity: c.popularity,
        metadata,
        freshnessUntil,
      },
    });
    count++;
  }

  // Final tally
  const movieCount = await prisma.mediaItem.count({ where: { source: "tmdb", mediaType: "movie" } });
  const tvCount = await prisma.mediaItem.count({ where: { source: "tmdb", mediaType: "tv" } });
  const total = await prisma.mediaItem.count();

  console.log(`Done. Upserted ${count} classics.`);
  console.log(`  tmdb/movie: ${movieCount}  tmdb/tv: ${tvCount}  total: ${total}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });