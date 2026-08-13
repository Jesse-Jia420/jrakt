/** IGDB v4 adapter with Twitch client-credentials authentication. */

const TOKEN_ENDPOINT = "https://id.twitch.tv/oauth2/token";
const GAMES_ENDPOINT = "https://api.igdb.com/v4/games";
const TOKEN_SAFETY_MARGIN_MS = 5 * 60 * 1000;

export class IGDBNotConfiguredError extends Error {
  constructor() {
    super("IGDB is not configured. Set IGDB_CLIENT_ID and IGDB_CLIENT_SECRET in the server environment.");
    this.name = "IGDBNotConfiguredError";
  }
}

export interface IGDBGame {
  id: number;
  name: string;
  slug?: string;
  summary?: string;
  storyline?: string;
  cover?: { url: string };
  first_release_date?: number;
  total_rating?: number;
  total_rating_count?: number;
  genres?: Array<{ name: string }>;
  platforms?: Array<{ name: string }>;
  involved_companies?: Array<{
    company: { name: string };
    developer?: boolean;
    publisher?: boolean;
  }>;
  screenshots?: Array<{ url: string }>;
  videos?: Array<{ video_id: string }>;
  similar_games?: Array<{ id: number; name: string; cover?: { url: string } }>;
}

type CachedToken = { accessToken: string; expiresAt: number };
let cachedToken: CachedToken | null = null;
let tokenPromise: Promise<string> | null = null;

function credentials() {
  const clientId = process.env.IGDB_CLIENT_ID?.trim();
  const clientSecret = process.env.IGDB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new IGDBNotConfiguredError();
  return { clientId, clientSecret };
}

async function requestToken(): Promise<string> {
  const { clientId, clientSecret } = credentials();
  const url = new URL(TOKEN_ENDPOINT);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("client_secret", clientSecret);
  url.searchParams.set("grant_type", "client_credentials");
  const response = await fetch(url, { method: "POST", cache: "no-store" });
  if (!response.ok) throw new Error(`Twitch OAuth ${response.status} ${response.statusText}`);
  const json = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token || !json.expires_in) throw new Error("Twitch OAuth returned an invalid token response");
  cachedToken = {
    accessToken: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000 - TOKEN_SAFETY_MARGIN_MS,
  };
  return cachedToken.accessToken;
}

async function accessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.accessToken;
  if (!tokenPromise) tokenPromise = requestToken().finally(() => { tokenPromise = null; });
  return tokenPromise;
}

let tokens = 4;
let lastRefillAt = Date.now();
let limiterQueue = Promise.resolve();

function refillTokens() {
  const now = Date.now();
  const elapsed = now - lastRefillAt;
  if (elapsed >= 250) {
    tokens = Math.min(4, tokens + Math.floor(elapsed / 250));
    lastRefillAt += Math.floor(elapsed / 250) * 250;
  }
}

async function takeToken(): Promise<void> {
  let release!: () => void;
  const prior = limiterQueue;
  limiterQueue = new Promise<void>((resolve) => { release = resolve; });
  await prior;
  try {
    while (true) {
      refillTokens();
      if (tokens > 0) {
        tokens -= 1;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } finally {
    release();
  }
}

async function igdbRequest(body: string, retryAuth = true): Promise<IGDBGame[]> {
  await takeToken();
  const { clientId } = credentials();
  const token = await accessToken();
  const response = await fetch(GAMES_ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain",
      "Client-ID": clientId,
      Authorization: `Bearer ${token}`,
    },
    body,
    next: { revalidate: 3600 },
  });
  if (response.status === 401 && retryAuth) {
    cachedToken = null;
    await accessToken(true);
    return igdbRequest(body, false);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`IGDB ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`);
  }
  const games = (await response.json()) as IGDBGame[];
  return Array.from(new Map(games.map((game) => [game.id, game])).values());
}

const PEOPLE_ENDPOINT = "https://api.igdb.com/v4/people";
const POPULARITY_ENDPOINT = "https://api.igdb.com/v4/popularity_primitives";

export interface IGDBPerson {
  id: number;
  name: string;
  url?: string;
}

export interface IGDBPopularityPrimitive {
  game_id: number;
  value: number;
  popularity_type?: number;
}

async function igdbPeopleRequest(body: string, retryAuth = true): Promise<IGDBPerson[]> {
  await takeToken();
  const { clientId } = credentials();
  const token = await accessToken();
  const response = await fetch(PEOPLE_ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain",
      "Client-ID": clientId,
      Authorization: `Bearer ${token}`,
    },
    body,
    next: { revalidate: 3600 },
  });
  if (response.status === 401 && retryAuth) {
    cachedToken = null;
    await accessToken(true);
    return igdbPeopleRequest(body, false);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`IGDB people ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`);
  }
  return (await response.json()) as IGDBPerson[];
}

async function igdbPopularityRequest(
  body: string,
  retryAuth = true
): Promise<IGDBPopularityPrimitive[]> {
  await takeToken();
  const { clientId } = credentials();
  const token = await accessToken();
  const response = await fetch(POPULARITY_ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain",
      "Client-ID": clientId,
      Authorization: `Bearer ${token}`,
    },
    body,
    next: { revalidate: 3600 },
  });
  if (response.status === 401 && retryAuth) {
    cachedToken = null;
    await accessToken(true);
    return igdbPopularityRequest(body, false);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`IGDB popularity ${response.status} ${response.statusText}${detail ? `: ${detail}` : ""}`);
  }
  return (await response.json()) as IGDBPopularityPrimitive[];
}

const LIST_FIELDS = "name,cover.url,first_release_date,total_rating,total_rating_count,genres.name,platforms.name,summary";

function safeLimit(limit = 20): number {
  return Math.max(1, Math.min(50, Math.trunc(limit)));
}

function escapeSearch(query: string): string {
  return query.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export async function search(query: string, limit = 20): Promise<IGDBGame[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  return igdbRequest(`search "${escapeSearch(trimmed)}"; fields ${LIST_FIELDS}; limit ${safeLimit(limit)};`);
}

export async function detail(id: number): Promise<IGDBGame> {
  if (!Number.isInteger(id) || id <= 0) throw new Error("IGDB game id must be a positive integer");
  const fields = "name,slug,summary,storyline,cover.url,first_release_date,total_rating,total_rating_count,genres.name,platforms.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,screenshots.url,videos.video_id,similar_games.id,similar_games.name,similar_games.cover.url";
  const games = await igdbRequest(`where id = ${id}; fields ${fields}; limit 1;`);
  if (!games[0]) throw new Error(`IGDB game ${id} was not found`);
  return games[0];
}

export async function popular(limit = 20): Promise<IGDBGame[]> {
  return igdbRequest(`fields ${LIST_FIELDS}; sort total_rating_count desc; limit ${safeLimit(limit)}; where total_rating_count > 100;`);
}

/**
 * IGDB's "trending" feed — backed by the standalone `/popularity_primitives`
 * endpoint, which IGDB computes from external signals (page visits,
 * list additions, etc.). Different from `popular()` (which sorts by
 * `total_rating_count`, an all-time cumulative measure). Used by the
 * Discover page's "Trending games" row.
 *
 * Implementation note: IGDB does NOT expose `popularity_primitives` as a
 * field on the `/games` endpoint (it's its own resource keyed by
 * `game_id`). So we issue two queries — one to fetch the top game ids
 * ranked by `value`, then a `/games where id = (...)` lookup to attach
 * the metadata the rest of the app expects.
 */
export async function trending(limit = 20): Promise<IGDBGame[]> {
  const wanted = safeLimit(limit);
  const primitives = await igdbPopularityRequest(
    `fields game_id, value; sort value desc; limit ${wanted};`
  );
  const ids = primitives
    .map((p) => p.game_id)
    .filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return [];
  return igdbRequest(
    `fields ${LIST_FIELDS}; where id = (${ids.join(",")}); limit ${ids.length};`
  );
}

export async function topRated(limit = 20): Promise<IGDBGame[]> {
  return igdbRequest(`fields ${LIST_FIELDS}; sort total_rating desc; limit ${safeLimit(limit)}; where total_rating > 80;`);
}

export async function upcoming(limit = 20): Promise<IGDBGame[]> {
  const now = Math.floor(Date.now() / 1000);
  const ninetyDays = now + 90 * 24 * 60 * 60;
  return igdbRequest(`fields ${LIST_FIELDS}; sort first_release_date asc; limit ${safeLimit(limit)}; where first_release_date > ${now} & first_release_date < ${ninetyDays};`);
}

export function imageUrl(url: string | null | undefined, size = "t_cover_big"): string | null {
  if (!url) return null;
  const secure = url.startsWith("//") ? `https:${url}` : url.replace(/^http:/, "https:");
  return secure.replace(/\/t_[^/]+\//, `/${size}/`);
}

/**
 * Search IGDB `/people` by name. Returns up to `limit` matches.
 * Used by the global search as a fallback when title search yields no results
 * and the query looks like a person name.
 */
export async function searchPeople(query: string, limit = 5): Promise<IGDBPerson[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  return igdbPeopleRequest(
    `search "${escapeSearch(trimmed)}"; fields name,url; limit ${safeLimit(limit)};`
  );
}

/**
 * Resolve the games a person is credited on (combined involved_companies-credited
 * titles via the games endpoint, filtered to the person's `id`). We use a
 * simple two-step: query games where the person's id appears in involved_companies
 * is complex on IGDB — instead we just return the top-level games where the
 * person is `id = X` in `involved_companies` via a separate `where involved_companies.company.id = {personId}`.
 * Since IGDB treats "people" separately from companies, we use the dedicated
 * `games` filter `where involved_companies.id = ...`. Here we approximate by
 * returning an empty array — callers can fall back to a name-based game search
 * when a person match is found.
 */
export async function personGames(_personId: number, _limit = 10): Promise<IGDBGame[]> {
  // Kept for API symmetry with tmdb's personMovieCredits — IGDB's schema makes
  // resolving a person's full game credits awkward, and the global search
  // already returns top game hits via `search()` when the query is a person
  // name. Returning [] keeps the route's fan-out simple.
  return [];
}

export function normalizeIGDB(game: IGDBGame) {
  const releaseDate = game.first_release_date
    ? new Date(game.first_release_date * 1000).toISOString().slice(0, 10)
    : null;
  return {
    igdbId: game.id,
    title: game.name,
    overview: game.summary ?? null,
    posterPath: imageUrl(game.cover?.url),
    releaseDate,
    year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
    rating: game.total_rating != null ? game.total_rating / 10 : null,
    voteCount: game.total_rating_count ?? null,
    genres: game.genres?.map((genre) => genre.name) ?? [],
    platforms: game.platforms?.map((platform) => platform.name) ?? [],
  };
}
