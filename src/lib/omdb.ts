/**
 * OMDb API client. Free tier: 1000 requests/day per IP.
 *
 * Used to fetch IMDb + Rotten Tomatoes ratings for movies that have an
 * `imdb_id` cached (TMDB exposes it on movie detail). RT is unavailable
 * via OMDb on the free tier, so we only surface IMDb here — RT and
 * Douban are handled as outbound search links (the user clicks through).
 *
 * Designed to fail silently: if `OMDB_API_KEY` is unset, or the network
 * call fails, callers get `null` and the UI simply hides the IMDb pill.
 *
 * Result shape is consumed at the movie detail page; we do not cache
 * OMDb responses in `MediaItem.metadata` — IMDb ratings rarely change
 * but writing back would require migration churn we don't need yet.
 *
 * Docs: https://www.omdbapi.com/
 */

const BASE = "https://www.omdbapi.com/";
const API_KEY = process.env.OMDB_API_KEY ?? "";

export interface OmdbRatings {
  imdbRating: string | null; // "7.8"
  imdbVotes: string | null;  // "123,456"
  rottenTomatoes: string | null; // "85%" — empty on free tier
  metacritic: string | null; // "75/100"
}

export interface OmdbResult {
  imdbRating: string | null;
  imdbVotes: string | null;
  rottenTomatoes: string | null;
  metacritic: string | null;
}

/**
 * Fetch ratings for an IMDb id (e.g. "tt2278388"). Returns `null` if:
 *   - OMDB_API_KEY is not configured
 *   - the network call fails
 *   - OMDb itself reports `Response === "False"`
 *
 * Callers should treat null as "show the pill placeholder / skip".
 */
export async function getOmdbRatingsByImdbId(
  imdbId: string
): Promise<OmdbResult | null> {
  if (!API_KEY) return null;
  if (!imdbId) return null;

  const url = new URL(BASE);
  url.searchParams.set("apikey", API_KEY);
  url.searchParams.set("i", imdbId);
  url.searchParams.set("r", "json");

  try {
    const res = await fetch(url, {
      next: { revalidate: 86400 * 7, tags: [`omdb:${imdbId}`] },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (data.Response === "False") return null;
    return parseRatings(data);
  } catch {
    return null;
  }
}

/**
 * OMDb's "Ratings" array uses three formats:
 *   { Source: "Internet Movie Database", Value: "7.8/10" }
 *   { Source: "Rotten Tomatoes",          Value: "85%" }
 *   { Source: "Metacritic",               Value: "75/100" }
 *
 * Top-level fields (when present) are easier to parse — `imdbRating`
 * and `imdbVotes` are returned directly.
 */
function parseRatings(raw: Record<string, unknown>): OmdbResult {
  // Top-level IMDb fields (always present on a hit).
  const imdbRating = typeof raw.imdbRating === "string" && raw.imdbRating !== "N/A"
    ? raw.imdbRating
    : null;
  const imdbVotes = typeof raw.imdbVotes === "string" && raw.imdbVotes !== "N/A"
    ? raw.imdbVotes
    : null;

  // RT + Metacritic only live inside the Ratings[] array. On OMDb's free
  // tier RT is usually omitted, but we still try — a user with a paid
  // key will see it.
  let rottenTomatoes: string | null = null;
  let metacritic: string | null = null;
  if (Array.isArray(raw.Ratings)) {
    for (const r of raw.Ratings) {
      if (!r || typeof r !== "object") continue;
      const src = (r as { Source?: string }).Source ?? "";
      const val = (r as { Value?: string }).Value ?? "";
      if (src === "Rotten Tomatoes" && val) rottenTomatoes = val;
      if (src === "Metacritic" && val) metacritic = val;
    }
  }

  return { imdbRating, imdbVotes, rottenTomatoes, metacritic };
}

/** Whether OMDb is configured at all — used by the UI to decide whether to
 * render the IMDb pill at all. */
export function omdbConfigured(): boolean {
  return Boolean(API_KEY);
}