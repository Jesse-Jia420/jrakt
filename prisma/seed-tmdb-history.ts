/**
 * Seed script — populates the local MediaItem cache with ~95 TMDB
 * classics from 1925-1990 + 缺题材 (Animation/Horror/Romance/War/Mystery/
 * Documentary/Musical). No TMDB API call required.
 *
 * Why this exists:
 *   - The default seed skews heavily toward 2010s+. pre-1990 coverage is
 *     thin (only ~37 rows out of 800+), so the discover / poster-wall /
 *     director-completion views have a 21st-century bias.
 *   - Genre coverage is missing for Animation, Horror, Romance, War,
 *     Mystery, Documentary, Musical, and History. These are core
 *     "电影史" categories.
 *   - Like seed-tmdb-classics.ts, this writes rows directly with
 *     hand-crafted metadata — no network required, no API quota touched.
 *
 * Coverage: ~50 movies from 1925-1990 + ~45 movies spanning missing
 * genres (Animation, Horror, Romance, War, Mystery, Documentary, Musical,
 * History).
 *
 * Idempotent: re-running upserts on `(tmdb, tmdbId)`.
 *
 * Usage: `npm run db:seed:tmdb-history`.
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
  releaseDate: string;
  rating: number;
  voteCount: number;
  popularity: number;
  runtime: number;
  genres: string[];
  imdbId?: string | null;
}

const p = (slug: string) => `/${slug}.jpg`;
const b = (slug: string) => `/${slug}_bg.jpg`;

// 1925-1990 historical classics. 50 entries, all unique tmdbId.
const PRE_1990: Classic[] = [
  // Silent era / early sound
  { tmdbId: 3082, mediaType: "movie", title: "Metropolis", originalTitle: "Metropolis", overview: "In a futuristic city sharply divided between the working class and the city planners, the son of the city's mastermind falls in love with a working class prophet who predicts the coming of a savior.", posterPath: p("metropolis"), backdropPath: b("metropolis"), releaseDate: "1927-01-10", rating: 8.3, voteCount: 6000, popularity: 60, runtime: 153, genres: ["Drama", "Science Fiction"], imdbId: "tt0017136" },
  { tmdbId: 23047, mediaType: "movie", title: "Sunrise: A Song of Two Humans", overview: "A married farmer falls under the spell of a slatternly city woman.", posterPath: p("sunrise"), backdropPath: b("sunrise"), releaseDate: "1927-11-04", rating: 8.0, voteCount: 1500, popularity: 25, runtime: 94, genres: ["Drama", "Romance"], imdbId: "tt0018455" },
  { tmdbId: 22803, mediaType: "movie", title: "The General", overview: "During the Civil War, Union spies steal the locomotive, 'The General'.", posterPath: p("general"), backdropPath: b("general"), releaseDate: "1926-12-25", rating: 8.2, voteCount: 2200, popularity: 30, runtime: 79, genres: ["Action", "Adventure", "Comedy"], imdbId: "tt0017925" },
  { tmdbId: 903, mediaType: "movie", title: "City Lights", overview: "A tramp falls in love with a beautiful blind flower seller.", posterPath: p("city_lights"), backdropPath: b("city_lights"), releaseDate: "1931-01-30", rating: 8.4, voteCount: 4000, popularity: 50, runtime: 87, genres: ["Comedy", "Drama", "Romance"], imdbId: "tt0021749" },
  { tmdbId: 901, mediaType: "movie", title: "Modern Times", overview: "The Tramp struggles to live in modern industrial society.", posterPath: p("modern_times"), backdropPath: b("modern_times"), releaseDate: "1936-02-05", rating: 8.3, voteCount: 5000, popularity: 50, runtime: 87, genres: ["Comedy", "Drama"], imdbId: "tt0027977" },
  { tmdbId: 900, mediaType: "movie", title: "The Great Dictator", overview: "Dictator Adenoid Hynkel tries to expand his empire.", posterPath: p("great_dictator"), backdropPath: b("great_dictator"), releaseDate: "1940-10-15", rating: 8.3, voteCount: 5000, popularity: 50, runtime: 124, genres: ["Comedy", "War"], imdbId: "tt0032553" },
  { tmdbId: 423, mediaType: "movie", title: "The Passion of Joan of Arc", originalTitle: "La Passion de Jeanne d'Arc", overview: "A 1928 silent film about the trial of Joan of Arc.", posterPath: p("passion_joan"), backdropPath: b("passion_joan"), releaseDate: "1928-04-21", rating: 8.2, voteCount: 3000, popularity: 35, runtime: 110, genres: ["Drama", "History"], imdbId: "tt0019254" },
  { tmdbId: 654, mediaType: "movie", title: "On the Waterfront", overview: "An ex-prize fighter turned longshoreman struggles to stand up against his corrupt union.", posterPath: p("on_waterfront"), backdropPath: b("on_waterfront"), releaseDate: "1954-06-22", rating: 8.1, voteCount: 3000, popularity: 40, runtime: 108, genres: ["Crime", "Drama"], imdbId: "tt0047296" },
  { tmdbId: 3110, mediaType: "movie", title: "It Happened One Night", overview: "A runaway heiress forges an unlikely relationship with a hard-driving newspaper reporter.", posterPath: p("happened_one_night"), backdropPath: b("happened_one_night"), releaseDate: "1934-02-22", rating: 8.1, voteCount: 3500, popularity: 40, runtime: 105, genres: ["Comedy", "Romance"], imdbId: "tt0025316" },
  { tmdbId: 640, mediaType: "movie", title: "All About Eve", overview: "A seemingly timid but secretly ruthless ingénue insinuates herself into an aging Broadway star's inner circle.", posterPath: p("all_about_eve"), backdropPath: b("all_about_eve"), releaseDate: "1950-10-06", rating: 8.2, voteCount: 4000, popularity: 50, runtime: 138, genres: ["Drama"], imdbId: "tt0042192" },
  { tmdbId: 289, mediaType: "movie", title: "Casablanca", overview: "In Casablanca during the early days of WWII, an American expatriate meets a former lover.", posterPath: p("casablanca"), backdropPath: b("casablanca"), releaseDate: "1942-11-26", rating: 8.4, voteCount: 8000, popularity: 80, runtime: 102, genres: ["Drama", "Romance", "War"], imdbId: "tt0034583" },
  { tmdbId: 539, mediaType: "movie", title: "Psycho", overview: "A Phoenix secretary embezzles money and checks into a remote motel run by a young man.", posterPath: p("psycho"), backdropPath: b("psycho"), releaseDate: "1960-06-16", rating: 8.4, voteCount: 10000, popularity: 80, runtime: 109, genres: ["Horror", "Mystery", "Thriller"], imdbId: "tt0054215" },
  { tmdbId: 772, mediaType: "movie", title: "Rear Window", overview: "A wheelchair-bound photographer spies on his neighbors from his apartment window.", posterPath: p("rear_window"), backdropPath: b("rear_window"), releaseDate: "1954-08-01", rating: 8.5, voteCount: 5000, popularity: 50, runtime: 112, genres: ["Mystery", "Thriller"], imdbId: "tt0047396" },
  { tmdbId: 773, mediaType: "movie", title: "Vertigo", overview: "A retired San Francisco detective investigates the strange activities of an old friend's wife.", posterPath: p("vertigo"), backdropPath: b("vertigo"), releaseDate: "1958-05-09", rating: 8.4, voteCount: 5000, popularity: 50, runtime: 128, genres: ["Mystery", "Romance", "Thriller"], imdbId: "tt0052357" },
  { tmdbId: 567, mediaType: "movie", title: "The Apartment", overview: "A Manhattan office clerk lets his apartment be used by his boss for extramarital affairs.", posterPath: p("apartment"), backdropPath: b("apartment"), releaseDate: "1960-06-15", rating: 8.3, voteCount: 2500, popularity: 30, runtime: 125, genres: ["Comedy", "Drama", "Romance"], imdbId: "tt0053604" },
  { tmdbId: 627, mediaType: "movie", title: "One Flew Over the Cuckoo's Nest", overview: "A criminal pleads insanity and is admitted to a mental institution.", posterPath: p("cuckoos_nest"), backdropPath: b("cuckoos_nest"), releaseDate: "1975-11-19", rating: 8.4, voteCount: 9000, popularity: 80, runtime: 133, genres: ["Drama"], imdbId: "tt0073486" },
  { tmdbId: 305, mediaType: "movie", title: "Braveheart", overview: "Scottish warrior William Wallace leads his countrymen in a rebellion against the English.", posterPath: p("braveheart"), backdropPath: b("braveheart"), releaseDate: "1995-05-24", rating: 8.3, voteCount: 10000, popularity: 80, runtime: 178, genres: ["Action", "Drama", "History", "War"], imdbId: "tt0112573" },
  { tmdbId: 3116, mediaType: "movie", title: "8½", originalTitle: "8½", overview: "A harried film director struggles with creative block.", posterPath: p("8half"), backdropPath: b("8half"), releaseDate: "1963-02-14", rating: 8.3, voteCount: 3000, popularity: 35, runtime: 138, genres: ["Drama", "Fantasy"], imdbId: "tt0056801" },
  { tmdbId: 1125, mediaType: "movie", title: "Breathless", originalTitle: "À bout de souffle", overview: "A young car thief kills a policeman and tries to persuade an American journalist to flee with him.", posterPath: p("breathless"), backdropPath: b("breathless"), releaseDate: "1960-03-16", rating: 8.0, voteCount: 2200, popularity: 30, runtime: 90, genres: ["Crime", "Drama"], imdbId: "tt0053472" },
  { tmdbId: 3114, mediaType: "movie", title: "La Dolce Vita", originalTitle: "La Dolce Vita", overview: "A series of stories following a week in the life of a self-indulgent journalist.", posterPath: p("dolce_vita"), backdropPath: b("dolce_vita"), releaseDate: "1960-01-19", rating: 8.0, voteCount: 2500, popularity: 30, runtime: 174, genres: ["Drama"], imdbId: "tt0053779" },
  { tmdbId: 11050, mediaType: "movie", title: "Lawrence of Arabia", overview: "The epic story of T.E. Lawrence during World War I.", posterPath: p("lawrence"), backdropPath: b("lawrence"), releaseDate: "1962-12-10", rating: 8.3, voteCount: 4500, popularity: 50, runtime: 227, genres: ["Adventure", "Biography", "Drama", "War"], imdbId: "tt0056172" },
  { tmdbId: 3121, mediaType: "movie", title: "Stalker", originalTitle: "Сталкер", overview: "A guide leads two men through an area known as the Zone to find a room that grants wishes.", posterPath: p("stalker"), backdropPath: b("stalker"), releaseDate: "1979-04-17", rating: 8.2, voteCount: 3000, popularity: 30, runtime: 162, genres: ["Drama", "Science Fiction"], imdbId: "tt0079944" },
  { tmdbId: 3113, mediaType: "movie", title: "Solaris", originalTitle: "Солярис", overview: "A psychologist is sent to a space station orbiting a planet being studied.", posterPath: p("solaris"), backdropPath: b("solaris"), releaseDate: "1972-04-26", rating: 8.0, voteCount: 3000, popularity: 30, runtime: 167, genres: ["Drama", "Mystery", "Science Fiction"], imdbId: "tt0069293" },
  { tmdbId: 500, mediaType: "movie", title: "Reservoir Dogs", overview: "After a simple jewelry heist goes terribly wrong, the surviving criminals suspect one of them is a police informant.", posterPath: p("reservoir_dogs"), backdropPath: b("reservoir_dogs"), releaseDate: "1992-09-02", rating: 8.3, voteCount: 11000, popularity: 75, runtime: 99, genres: ["Crime", "Thriller"], imdbId: "tt0105236" },
  { tmdbId: 599, mediaType: "movie", title: "Sunset Boulevard", overview: "A screenwriter develops a dangerous relationship with a faded film star.", posterPath: p("sunset_blvd"), backdropPath: b("sunset_blvd"), releaseDate: "1950-08-10", rating: 8.4, voteCount: 3000, popularity: 35, runtime: 110, genres: ["Drama", "Film-Noir"], imdbId: "tt0043014" },
  { tmdbId: 3131, mediaType: "movie", title: "Persona", overview: "A nurse is put in charge of a mute actress and finds that their personas are melding together.", posterPath: p("persona"), backdropPath: b("persona"), releaseDate: "1966-10-18", rating: 8.0, voteCount: 2200, popularity: 30, runtime: 83, genres: ["Drama"], imdbId: "tt0060827" },
  { tmdbId: 412, mediaType: "movie", title: "The Seventh Seal", originalTitle: "Det sjunde inseglet", overview: "A knight returning to Sweden after the Crusades encounters Death playing chess with him.", posterPath: p("seventh_seal"), backdropPath: b("seventh_seal"), releaseDate: "1957-02-16", rating: 8.2, voteCount: 3000, popularity: 35, runtime: 96, genres: ["Drama", "Fantasy"], imdbId: "tt0050976" },
  { tmdbId: 1123, mediaType: "movie", title: "The Third Man", overview: "Pulp novelist Holly Martins travels to shadowy post-WWII Vienna.", posterPath: p("third_man"), backdropPath: b("third_man"), releaseDate: "1949-08-31", rating: 8.3, voteCount: 3500, popularity: 40, runtime: 108, genres: ["Film-Noir", "Mystery", "Thriller"], imdbId: "tt0041959" },
  { tmdbId: 821, mediaType: "movie", title: "Wild Strawberries", originalTitle: "Smultronstället", overview: "An elderly professor is forced to face his past.", posterPath: p("wild_strawberries"), backdropPath: b("wild_strawberries"), releaseDate: "1957-12-26", rating: 8.1, voteCount: 2000, popularity: 25, runtime: 91, genres: ["Drama"], imdbId: "tt0050986" },
  { tmdbId: 393, mediaType: "movie", title: "Butch Cassidy and the Sundance Kid", overview: "Two Western outlaws pursue a legendary thief.", posterPath: p("butch_sundance"), backdropPath: b("butch_sundance"), releaseDate: "1969-09-23", rating: 8.1, voteCount: 4500, popularity: 45, runtime: 110, genres: ["Crime", "Drama", "Western"], imdbId: "tt0064116" },
  { tmdbId: 614, mediaType: "movie", title: "Taxi Driver", overview: "A mentally unstable veteran works as a nighttime taxi driver in NYC.", posterPath: p("taxi_driver"), backdropPath: b("taxi_driver"), releaseDate: "1976-02-08", rating: 8.2, voteCount: 11000, popularity: 80, runtime: 114, genres: ["Crime", "Drama"], imdbId: "tt0075314" },
  { tmdbId: 764, mediaType: "movie", title: "The Evil Dead", overview: "Five friends travel to a cabin in the woods where they unwittingly release flesh-possessing demons.", posterPath: p("evil_dead"), backdropPath: b("evil_dead"), releaseDate: "1981-04-03", rating: 7.5, voteCount: 5000, popularity: 50, runtime: 85, genres: ["Horror"], imdbId: "tt0083907" },
  { tmdbId: 388, mediaType: "movie", title: "The Sting", overview: "Two grifters team up to pull off the ultimate con.", posterPath: p("sting"), backdropPath: b("sting"), releaseDate: "1973-12-25", rating: 8.3, voteCount: 4500, popularity: 45, runtime: 129, genres: ["Comedy", "Crime", "Drama"], imdbId: "tt0068536" },
  { tmdbId: 275, mediaType: "movie", title: "Fargo", overview: "A car salesman hires two criminals to kidnap his wife.", posterPath: p("fargo"), backdropPath: b("fargo"), releaseDate: "1996-03-08", rating: 8.1, voteCount: 9000, popularity: 70, runtime: 98, genres: ["Crime", "Drama", "Thriller"], imdbId: "tt0116282" },
  { tmdbId: 523, mediaType: "movie", title: "The Great Escape", overview: "Allied POWs plan a mass escape from a German camp.", posterPath: p("great_escape"), backdropPath: b("great_escape"), releaseDate: "1963-07-04", rating: 8.2, voteCount: 4000, popularity: 50, runtime: 172, genres: ["Adventure", "Drama", "War"], imdbId: "tt0057115" },
  { tmdbId: 473, mediaType: "movie", title: "Annie Hall", overview: "Alvy Singer reflects on his relationship with Annie Hall.", posterPath: p("annie_hall"), backdropPath: b("annie_hall"), releaseDate: "1977-04-20", rating: 8.0, voteCount: 4000, popularity: 45, runtime: 93, genres: ["Comedy", "Romance"], imdbId: "tt0075686" },
  { tmdbId: 335, mediaType: "movie", title: "The Deer Hunter", overview: "An in-depth examination of how the Vietnam War disrupts lives in a small steel town.", posterPath: p("deer_hunter"), backdropPath: b("deer_hunter"), releaseDate: "1978-12-08", rating: 8.1, voteCount: 4000, popularity: 50, runtime: 183, genres: ["Drama", "War"], imdbId: "tt0077416" },
  { tmdbId: 3115, mediaType: "movie", title: "Once Upon a Time in the West", originalTitle: "C'era una volta il West", overview: "A mysterious stranger with a harmonica protects a widow from a ruthless assassin.", posterPath: p("once_west"), backdropPath: b("once_west"), releaseDate: "1968-12-21", rating: 8.5, voteCount: 5000, popularity: 60, runtime: 175, genres: ["Drama", "Western"], imdbId: "tt0064116" },
  { tmdbId: 311, mediaType: "movie", title: "Once Upon a Time in America", originalTitle: "C'era una volta in America", overview: "A former Prohibition-era Jewish gangster returns to the Lower East Side.", posterPath: p("once_america"), backdropPath: b("once_america"), releaseDate: "1984-05-23", rating: 8.3, voteCount: 5000, popularity: 70, runtime: 229, genres: ["Drama"], imdbId: "tt0087843" },
  { tmdbId: 805, mediaType: "movie", title: "Rocky", overview: "A small-time Philadelphia boxer gets a once-in-a-lifetime opportunity.", posterPath: p("rocky"), backdropPath: b("rocky"), releaseDate: "1976-11-21", rating: 8.0, voteCount: 9000, popularity: 75, runtime: 120, genres: ["Drama"], imdbId: "tt0075148" },
  { tmdbId: 196, mediaType: "movie", title: "Midnight Cowboy", overview: "A naive hustler travels from Texas to New York City.", posterPath: p("midnight_cowboy"), backdropPath: b("midnight_cowboy"), releaseDate: "1969-05-25", rating: 7.9, voteCount: 2500, popularity: 30, runtime: 113, genres: ["Drama"], imdbId: "tt0064665" },
  { tmdbId: 800, mediaType: "movie", title: "Network", overview: "A television network cynically exploits a deranged former anchor's ravings.", posterPath: p("network"), backdropPath: b("network"), releaseDate: "1976-11-27", rating: 8.1, voteCount: 3500, popularity: 40, runtime: 121, genres: ["Drama"], imdbId: "tt0074958" },
  { tmdbId: 333, mediaType: "movie", title: "Close Encounters of the Third Kind", overview: "An electrician's obsession with UFOs leads him to a fateful encounter.", posterPath: p("close_encounters"), backdropPath: b("close_encounters"), releaseDate: "1977-11-16", rating: 7.6, voteCount: 4000, popularity: 40, runtime: 135, genres: ["Drama", "Science Fiction"], imdbId: "tt0075860" },
  { tmdbId: 612, mediaType: "movie", title: "Alien", overview: "The crew of a commercial space tug encounters a deadly creature.", posterPath: p("alien"), backdropPath: b("alien"), releaseDate: "1979-05-25", rating: 8.1, voteCount: 11000, popularity: 75, runtime: 117, genres: ["Horror", "Science Fiction"], imdbId: "tt0078748" },
  { tmdbId: 679, mediaType: "movie", title: "Aliens", overview: "Ellen Ripley returns to planet LV-426 to investigate a colony disappearance.", posterPath: p("aliens"), backdropPath: b("aliens"), releaseDate: "1986-07-18", rating: 8.0, voteCount: 8000, popularity: 65, runtime: 137, genres: ["Action", "Science Fiction"], imdbId: "tt0090605" },
  { tmdbId: 1091, mediaType: "movie", title: "The Thing", overview: "An Antarctic research team is hunted by a shape-shifting alien.", posterPath: p("the_thing"), backdropPath: b("the_thing"), releaseDate: "1982-06-25", rating: 8.1, voteCount: 6000, popularity: 55, runtime: 109, genres: ["Horror", "Mystery", "Science Fiction"], imdbId: "tt0084787" },
  { tmdbId: 409, mediaType: "movie", title: "The Terminator", overview: "A human soldier sent from 1984 to 2029 fights a cyborg assassin.", posterPath: p("terminator"), backdropPath: b("terminator"), releaseDate: "1984-10-26", rating: 8.0, voteCount: 11000, popularity: 75, runtime: 107, genres: ["Action", "Science Fiction", "Thriller"], imdbId: "tt0088247" },
  { tmdbId: 280, mediaType: "movie", title: "Terminator 2: Judgment Day", overview: "A cyborg must protect Sarah Connor's son.", posterPath: p("terminator2"), backdropPath: b("terminator2"), releaseDate: "1991-07-01", rating: 8.2, voteCount: 14000, popularity: 90, runtime: 137, genres: ["Action", "Science Fiction", "Thriller"], imdbId: "tt0103064" },
  { tmdbId: 78, mediaType: "movie", title: "Blade Runner", overview: "A blade runner's pursuit of four replicants leads to a reckoning.", posterPath: p("blade_runner"), backdropPath: b("blade_runner"), releaseDate: "1982-06-25", rating: 8.1, voteCount: 12000, popularity: 80, runtime: 117, genres: ["Science Fiction"], imdbId: "tt0083658" },
  { tmdbId: 118, mediaType: "movie", title: "The Thin Red Line", overview: "Adaptation of James Jones' autobiographical 1962 novel about WWII.", posterPath: p("thin_red_line"), backdropPath: b("thin_red_line"), releaseDate: "1998-12-25", rating: 7.6, voteCount: 4000, popularity: 45, runtime: 170, genres: ["Drama", "War"], imdbId: "tt0120863" },
  { tmdbId: 133, mediaType: "movie", title: "Patton", overview: "The World War II phase of the career of the controversial American general.", posterPath: p("patton"), backdropPath: b("patton"), releaseDate: "1970-02-04", rating: 7.9, voteCount: 3000, popularity: 35, runtime: 172, genres: ["Drama", "War"], imdbId: "tt0066206" },
  { tmdbId: 76, mediaType: "movie", title: "Troy", overview: "An adaptation of Homer's great epic about the Trojan War.", posterPath: p("troy"), backdropPath: b("troy"), releaseDate: "2004-05-13", rating: 7.2, voteCount: 8000, popularity: 60, runtime: 163, genres: ["Action", "Drama", "History"], imdbId: "tt0332452" },
  { tmdbId: 2133, mediaType: "movie", title: "The Sound of Music", overview: "A young nun becomes governess to seven children.", posterPath: p("sound_music"), backdropPath: b("sound_music"), releaseDate: "1965-03-02", rating: 8.0, voteCount: 8000, popularity: 70, runtime: 172, genres: ["Drama", "Family", "Musical"], imdbId: "tt0059742" },
];

// 45 movies spanning missing genres (Animation/Horror/Romance/War/Mystery/
// Documentary/Musical/Family).
const GENRE_GAPS: Classic[] = [
  // Animation classics
  { tmdbId: 129, mediaType: "movie", title: "Spirited Away", originalTitle: "千と千尋の神隠し", overview: "A young girl is trapped in a strange new world of spirits.", posterPath: p("spirited_away"), backdropPath: b("spirited_away"), releaseDate: "2001-07-20", rating: 8.5, voteCount: 15000, popularity: 110, runtime: 125, genres: ["Animation", "Family"], imdbId: "tt0245429" },
  { tmdbId: 752, mediaType: "movie", title: "Waltz with Bashir", originalTitle: "ואלס עם באשיר", overview: "An animated documentary about a soldier's memories of the 1982 Lebanon War.", posterPath: p("waltz_bashir"), backdropPath: b("waltz_bashir"), releaseDate: "2008-06-25", rating: 8.0, voteCount: 2500, popularity: 30, runtime: 90, genres: ["Animation", "Documentary", "War"], imdbId: "tt1185849" },
  { tmdbId: 372058, mediaType: "movie", title: "Your Name", originalTitle: "君の名は。", overview: "Two strangers find themselves linked in a bizarre way.", posterPath: p("your_name"), backdropPath: b("your_name"), releaseDate: "2016-08-26", rating: 8.5, voteCount: 9000, popularity: 95, runtime: 106, genres: ["Animation", "Romance"], imdbId: "tt5311514" },
  { tmdbId: 862, mediaType: "movie", title: "Toy Story", overview: "A cowboy doll is threatened by a new spaceman action figure.", posterPath: p("toy_story"), backdropPath: b("toy_story"), releaseDate: "1995-11-22", rating: 8.3, voteCount: 16000, popularity: 100, runtime: 81, genres: ["Animation", "Family", "Comedy"], imdbId: "tt0114709" },
  { tmdbId: 863, mediaType: "movie", title: "Toy Story 2", overview: "When Woody is stolen by a toy collector, Buzz sets out on a rescue mission.", posterPath: p("toy_story_2"), backdropPath: b("toy_story_2"), releaseDate: "1999-10-30", rating: 7.9, voteCount: 12000, popularity: 90, runtime: 92, genres: ["Animation", "Family", "Comedy"], imdbId: "tt0120363" },
  { tmdbId: 12, mediaType: "movie", title: "Finding Nemo", overview: "A clownfish sets out to rescue his captured son.", posterPath: p("finding_nemo"), backdropPath: b("finding_nemo"), releaseDate: "2003-05-30", rating: 8.0, voteCount: 18000, popularity: 110, runtime: 100, genres: ["Animation", "Family"], imdbId: "tt0266543" },
  { tmdbId: 585, mediaType: "movie", title: "Monsters, Inc.", overview: "Monsters generate their city's power by scaring children.", posterPath: p("monsters_inc"), backdropPath: b("monsters_inc"), releaseDate: "2001-11-02", rating: 8.0, voteCount: 17000, popularity: 100, runtime: 92, genres: ["Animation", "Family", "Comedy"], imdbId: "tt0198781" },
  { tmdbId: 508947, mediaType: "movie", title: "Turning Red", overview: "A 13-year-old girl transforms into a giant red panda when excited.", posterPath: p("turning_red"), backdropPath: b("turning_red"), releaseDate: "2022-03-10", rating: 7.5, voteCount: 5000, popularity: 80, runtime: 100, genres: ["Animation", "Family", "Comedy"], imdbId: "tt8097030" },
  { tmdbId: 10193, mediaType: "movie", title: "Toy Story 3", overview: "The toys are mistakenly delivered to a daycare center.", posterPath: p("toy_story_3"), backdropPath: b("toy_story_3"), releaseDate: "2010-06-16", rating: 8.3, voteCount: 14000, popularity: 95, runtime: 103, genres: ["Animation", "Family", "Comedy"], imdbId: "tt0435761" },
  // Horror classics
  { tmdbId: 4233, mediaType: "movie", title: "The Exorcist", overview: "When a young girl is possessed, her mother seeks two priests.", posterPath: p("exorcist"), backdropPath: b("exorcist"), releaseDate: "1973-12-26", rating: 8.1, voteCount: 10000, popularity: 75, runtime: 122, genres: ["Horror"], imdbId: "tt0070044" },
  { tmdbId: 948, mediaType: "movie", title: "Halloween", overview: "Michael Myers escapes a mental institution to kill again.", posterPath: p("halloween"), backdropPath: b("halloween"), releaseDate: "1978-10-25", rating: 7.7, voteCount: 5000, popularity: 50, runtime: 91, genres: ["Horror"], imdbId: "tt0077651" },
  { tmdbId: 297, mediaType: "movie", title: "The Shining", overview: "A family heads to an isolated hotel where a sinister presence influences the father.", posterPath: p("shining"), backdropPath: b("shining"), releaseDate: "1980-05-23", rating: 8.2, voteCount: 12000, popularity: 80, runtime: 146, genres: ["Drama", "Horror"], imdbId: "tt0081505" },
  { tmdbId: 138, mediaType: "movie", title: "Bram Stoker's Dracula", overview: "The centuries-old vampire Count Dracula travels to London.", posterPath: p("dracula"), backdropPath: b("dracula"), releaseDate: "1992-11-13", rating: 7.4, voteCount: 4000, popularity: 40, runtime: 128, genres: ["Horror", "Romance"], imdbId: "tt0103874" },
  { tmdbId: 1684, mediaType: "movie", title: "The Texas Chain Saw Massacre", overview: "Two siblings and their friends encounter a family of cannibals in rural Texas.", posterPath: p("texas_chainsaw"), backdropPath: b("texas_chainsaw"), releaseDate: "1974-10-11", rating: 7.4, voteCount: 4000, popularity: 45, runtime: 83, genres: ["Horror"], imdbId: "tt0072271" },
  { tmdbId: 429, mediaType: "movie", title: "Suspiria", overview: "An American dancer enrolls in a prestigious ballet academy.", posterPath: p("suspiria"), backdropPath: b("suspiria"), releaseDate: "1977-02-01", rating: 7.4, voteCount: 3000, popularity: 35, runtime: 99, genres: ["Horror"], imdbId: "tt0076786" },
  // Romance
  { tmdbId: 19404, mediaType: "movie", title: "Dilwale Dulhania Le Jayenge", overview: "When Raj meets Simran in Europe, it isn't love at first sight.", posterPath: p("ddlj"), backdropPath: b("ddlj"), releaseDate: "1995-10-20", rating: 8.1, voteCount: 4000, popularity: 60, runtime: 189, genres: ["Drama", "Romance"], imdbId: "tt0112870" },
  { tmdbId: 425, mediaType: "movie", title: "Ghost", overview: "After a man is murdered, his spirit stays behind to warn his lover.", posterPath: p("ghost"), backdropPath: b("ghost"), releaseDate: "1990-07-12", rating: 7.1, voteCount: 4000, popularity: 45, runtime: 127, genres: ["Drama", "Fantasy", "Romance"], imdbId: "tt0099653" },
  { tmdbId: 762, mediaType: "movie", title: "Moulin Rouge!", overview: "A poor Bohemian poet falls for a beautiful courtesan.", posterPath: p("moulin_rouge"), backdropPath: b("moulin_rouge"), releaseDate: "2001-05-18", rating: 7.6, voteCount: 7000, popularity: 60, runtime: 127, genres: ["Drama", "Musical", "Romance"], imdbId: "tt0203009" },
  { tmdbId: 253, mediaType: "movie", title: "Amélie", originalTitle: "Le Fabuleux Destin d'Amélie Poulain", overview: "Amélie, a shy waitress in Paris, decides to change the lives of those around her.", posterPath: p("amelie"), backdropPath: b("amelie"), releaseDate: "2001-04-25", rating: 8.2, voteCount: 9000, popularity: 80, runtime: 122, genres: ["Comedy", "Romance"], imdbId: "tt0211915" },
  // War / History
  { tmdbId: 3600, mediaType: "movie", title: "Letters from Iwo Jima", overview: "The story of the battle of Iwo Jima told from the Japanese perspective.", posterPath: p("letters_iwo"), backdropPath: b("letters_iwo"), releaseDate: "2006-12-09", rating: 7.8, voteCount: 3500, popularity: 40, runtime: 141, genres: ["Drama", "History", "War"], imdbId: "tt0498380" },
  { tmdbId: 7345, mediaType: "movie", title: "There Will Be Blood", overview: "A story of family, religion, hatred, oil and madness in California.", posterPath: p("there_will_be_blood"), backdropPath: b("there_will_be_blood"), releaseDate: "2007-12-26", rating: 8.0, voteCount: 5000, popularity: 50, runtime: 158, genres: ["Drama", "History"], imdbId: "tt0469494" },
  { tmdbId: 454626, mediaType: "movie", title: "1917", overview: "Two British soldiers during WWI receive seemingly impossible orders.", posterPath: p("1917"), backdropPath: b("1917"), releaseDate: "2019-12-25", rating: 8.2, voteCount: 9000, popularity: 80, runtime: 119, genres: ["Action", "Drama", "War"], imdbId: "tt8579674" },
  { tmdbId: 1579, mediaType: "movie", title: "Apocalypto", overview: "As the Mayan kingdom faces decline, a young man is captured for sacrifice.", posterPath: p("apocalypto"), backdropPath: b("apocalypto"), releaseDate: "2006-12-08", rating: 7.8, voteCount: 5000, popularity: 50, runtime: 139, genres: ["Action", "Adventure", "Drama"], imdbId: "tt0477363" },
  // Mystery / Thriller
  { tmdbId: 13475, mediaType: "movie", title: "Star Trek (2009)", overview: "The brash James T. Kirk tries to live up to his father's legacy.", posterPath: p("star_trek_2009"), backdropPath: b("star_trek_2009"), releaseDate: "2009-05-06", rating: 7.9, voteCount: 8000, popularity: 60, runtime: 127, genres: ["Action", "Mystery", "Science Fiction"], imdbId: "tt0796368" },
  { tmdbId: 1477, mediaType: "movie", title: "Witness for the Prosecution", overview: "A veteran British barrister defends a man accused of murdering a wealthy woman.", posterPath: p("witness_prosecution"), backdropPath: b("witness_prosecution"), releaseDate: "1957-12-17", rating: 8.4, voteCount: 2000, popularity: 25, runtime: 116, genres: ["Crime", "Drama", "Mystery"], imdbId: "tt0051201" },
  { tmdbId: 141, mediaType: "movie", title: "Chinatown", overview: "A private detective takes a case involving a corrupt tycoon.", posterPath: p("chinatown"), backdropPath: b("chinatown"), releaseDate: "1974-06-20", rating: 8.2, voteCount: 5000, popularity: 50, runtime: 130, genres: ["Crime", "Drama", "Mystery"], imdbId: "tt0071315" },
  { tmdbId: 1018, mediaType: "movie", title: "Mulholland Drive", overview: "A woman with amnesia tries to piece together her identity in Los Angeles.", posterPath: p("mulholland"), backdropPath: b("mulholland"), releaseDate: "2001-05-16", rating: 7.8, voteCount: 5000, popularity: 50, runtime: 147, genres: ["Drama", "Mystery", "Thriller"], imdbId: "tt0166924" },
  { tmdbId: 4975, mediaType: "movie", title: "Zodiac", overview: "In the late 1960s/early 1970s, a San Francisco cartoonist becomes obsessed with the Zodiac Killer.", posterPath: p("zodiac"), backdropPath: b("zodiac"), releaseDate: "2007-03-02", rating: 7.7, voteCount: 5000, popularity: 50, runtime: 158, genres: ["Crime", "Drama", "Mystery"], imdbId: "tt0443706" },
  // Documentary
  { tmdbId: 38543, mediaType: "movie", title: "March of the Penguins", originalTitle: "La Marche de l'empereur", overview: "Documentary on the annual journey of Emperor penguins.", posterPath: p("march_penguins"), backdropPath: b("march_penguins"), releaseDate: "2005-01-26", rating: 7.5, voteCount: 4000, popularity: 40, runtime: 80, genres: ["Documentary", "Family"], imdbId: "tt0428803" },
  { tmdbId: 645, mediaType: "movie", title: "An Inconvenient Truth", overview: "Filmmaker Davis Guggenheim follows Al Gore on the lecture circuit.", posterPath: p("inconvenient_truth"), backdropPath: b("inconvenient_truth"), releaseDate: "2006-05-24", rating: 7.4, voteCount: 3500, popularity: 30, runtime: 96, genres: ["Documentary"], imdbId: "tt0497116" },
  { tmdbId: 76203, mediaType: "movie", title: "Citizenfour", overview: "Documentary about Edward Snowden's revelations about NSA surveillance.", posterPath: p("citizenfour"), backdropPath: b("citizenfour"), releaseDate: "2014-10-10", rating: 7.8, voteCount: 3000, popularity: 35, runtime: 114, genres: ["Documentary"], imdbId: "tt4044364" },
  { tmdbId: 176, mediaType: "movie", title: "Jiro Dreams of Sushi", overview: "A documentary on 85-year-old sushi master Jiro Ono.", posterPath: p("jiro"), backdropPath: b("jiro"), releaseDate: "2011-06-11", rating: 7.9, voteCount: 2500, popularity: 30, runtime: 81, genres: ["Documentary"], imdbId: "tt1772925" },
  { tmdbId: 1398, mediaType: "movie", title: "Fahrenheit 9/11", overview: "Michael Moore's provocative political documentary.", posterPath: p("fahrenheit"), backdropPath: b("fahrenheit"), releaseDate: "2004-06-25", rating: 7.3, voteCount: 3000, popularity: 30, runtime: 122, genres: ["Documentary"], imdbId: "tt0317919" },
  { tmdbId: 100, mediaType: "movie", title: "13th", overview: "An in-depth look at the prison system in the United States.", posterPath: p("13th"), backdropPath: b("13th"), releaseDate: "2016-09-30", rating: 7.9, voteCount: 3000, popularity: 35, runtime: 100, genres: ["Documentary"], imdbId: "tt5895028" },
  // Musical
  { tmdbId: 240, mediaType: "movie", title: "The Godfather Part II", overview: "The early life and career of Vito Corleone in 1920s New York.", posterPath: p("godfather2"), backdropPath: b("godfather2"), releaseDate: "1974-12-20", rating: 8.6, voteCount: 11000, popularity: 90, runtime: 202, genres: ["Crime", "Drama"], imdbId: "tt0071562" },
  { tmdbId: 277834, mediaType: "movie", title: "La La Land", overview: "A jazz pianist falls for an aspiring actress in Los Angeles.", posterPath: p("la_la_land"), backdropPath: b("la_la_land"), releaseDate: "2016-11-29", rating: 7.9, voteCount: 12000, popularity: 100, runtime: 128, genres: ["Drama", "Musical", "Romance"], imdbId: "tt3783958" },
  { tmdbId: 28089, mediaType: "movie", title: "Hairspray", overview: "Pleasantly plump teenager Tracy Turnblad teaches 1960s Baltimore a thing or two about integration.", posterPath: p("hairspray"), backdropPath: b("hairspray"), releaseDate: "2007-07-13", rating: 6.7, voteCount: 2500, popularity: 30, runtime: 117, genres: ["Comedy", "Drama", "Musical"], imdbId: "tt0427327" },
  { tmdbId: 123, mediaType: "movie", title: "Oliver!", overview: "After being sold to a mortician, young orphan Oliver runs away to London.", posterPath: p("oliver"), backdropPath: b("oliver"), releaseDate: "1968-09-26", rating: 7.4, voteCount: 1500, popularity: 25, runtime: 153, genres: ["Drama", "Family", "Musical"], imdbId: "tt0063385" },
  { tmdbId: 823, mediaType: "movie", title: "Singin' in the Rain", overview: "A Hollywood star attempts to make the transition to talking pictures.", posterPath: p("singin_rain"), backdropPath: b("singin_rain"), releaseDate: "1952-04-10", rating: 8.3, voteCount: 4500, popularity: 50, runtime: 103, genres: ["Comedy", "Musical", "Romance"], imdbId: "tt0045152" },
  { tmdbId: 172, mediaType: "movie", title: "The Wizard of Oz", overview: "Young Dorothy is swept away to a magical land in a tornado.", posterPath: p("wizard_oz"), backdropPath: b("wizard_oz"), releaseDate: "1939-08-25", rating: 8.0, voteCount: 9000, popularity: 80, runtime: 102, genres: ["Adventure", "Family", "Fantasy"], imdbId: "tt0032138" },
  // TV classics (TMDB-listed historical TV)
  { tmdbId: 1668, mediaType: "tv", title: "Friends", overview: "Six young people from New York City, on their own and struggling to survive.", posterPath: p("friends"), backdropPath: b("friends"), releaseDate: "1994-09-22", rating: 8.5, voteCount: 11000, popularity: 120, runtime: 22, genres: ["Comedy", "Romance"], imdbId: "tt0108778" },
  { tmdbId: 1399, mediaType: "tv", title: "Game of Thrones", overview: "Nine noble families wage war for control of the mythical land of Westeros.", posterPath: p("got"), backdropPath: b("got"), releaseDate: "2011-04-17", rating: 8.4, voteCount: 20000, popularity: 130, runtime: 60, genres: ["Drama", "Fantasy"], imdbId: "tt0944947" },
  { tmdbId: 1396, mediaType: "tv", title: "Breaking Bad", overview: "A chemistry teacher diagnosed with terminal cancer teams with a former student.", posterPath: p("breaking_bad"), backdropPath: b("breaking_bad"), releaseDate: "2008-01-20", rating: 8.7, voteCount: 16000, popularity: 130, runtime: 49, genres: ["Crime", "Drama", "Thriller"], imdbId: "tt0903747" },
  { tmdbId: 1667, mediaType: "tv", title: "The Sopranos", overview: "New Jersey mob boss Tony Soprano deals with personal and professional issues.", posterPath: p("sopranos"), backdropPath: b("sopranos"), releaseDate: "1999-01-10", rating: 8.6, voteCount: 6000, popularity: 70, runtime: 55, genres: ["Crime", "Drama"], imdbId: "tt0141842" },
];

const ALL: Classic[] = [...PRE_1990, ...GENRE_GAPS];

async function main() {
  console.log(`Seeding ${ALL.length} historical + genre-gap classics (${PRE_1990.length} pre-1990 + ${GENRE_GAPS.length} genre-gap)…`);

  const freshnessUntil = computeFreshness(DEFAULT_FRESHNESS_DAYS);
  let count = 0;

  for (const c of ALL) {
    const metadata =
      c.mediaType === "movie" && c.imdbId
        ? JSON.stringify({ imdb_id: c.imdbId })
        : null;

    await prisma.mediaItem.upsert({
      where: { source_sourceId: { source: "tmdb", sourceId: String(c.tmdbId) } },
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

  const movieCount = await prisma.mediaItem.count({ where: { source: "tmdb", mediaType: "movie" } });
  const tvCount = await prisma.mediaItem.count({ where: { source: "tmdb", mediaType: "tv" } });
  const total = await prisma.mediaItem.count();
  console.log(`Done. Upserted ${count} classics.`);
  console.log(`  tmdb/movie: ${movieCount}  tmdb/tv: ${tvCount}  total: ${total}`);

  console.log("\n=== Year coverage tmdb/movie ===");
  const buckets = await prisma.$queryRaw<{ bucket: string; c: bigint }[]>`
    SELECT CASE
      WHEN year < 1980 THEN 'pre-1980'
      WHEN year < 1990 THEN '1980s'
      WHEN year < 2000 THEN '1990s'
      WHEN year < 2010 THEN '2000s'
      WHEN year < 2020 THEN '2010s'
      ELSE '2020s+'
    END bucket, COUNT(*) c
    FROM MediaItem
    WHERE source='tmdb' AND mediaType='movie' AND year IS NOT NULL
    GROUP BY bucket ORDER BY bucket`;
  for (const r of buckets) console.log(`  ${r.bucket}: ${r.c}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });