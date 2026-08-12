/**
 * TMDB client. Uses server-side fetch with Next.js cache directives.
 * Docs: https://developer.themoviedb.org/reference/intro/getting-started
 */

const BASE = "https://api.themoviedb.org/3";
const API_KEY = process.env.TMDB_API_KEY ?? "";

type FetchOpts = { revalidate?: number; tags?: string[] };

async function tmdbFetch<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined> = {},
  opts: FetchOpts = {}
): Promise<T> {
  if (!API_KEY) {
    throw new Error(
      "TMDB_API_KEY is not configured. Add one to .env (https://www.themoviedb.org/settings/api)."
    );
  }
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set("api_key", API_KEY);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && `${v}` !== "") {
      url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url, {
    next: {
      revalidate: opts.revalidate ?? 3600,
      tags: opts.tags,
    },
  });
  if (!res.ok) {
    throw new Error(`TMDB ${path} → ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

// --- Types -------------------------------------------------------------------

export interface TmdbPaged<T> {
  page: number;
  results: T[];
  total_pages: number;
  total_results: number;
}

export interface TmdbMovie {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  vote_count: number;
  popularity: number;
  genre_ids: number[];
  runtime?: number;
  episode_run_time?: number[];
  media_type?: "movie" | "tv";
}

export interface TmdbMovieDetail extends TmdbMovie {
  tagline: string | null;
  status: string;
  genres: { id: number; name: string }[];
  runtime?: number;
  number_of_seasons?: number;
  number_of_episodes?: number;
  /** Present on /movie/{id}; absent on TV detail. */
  imdb_id?: string | null;
}

export interface TmdbGenreList {
  genres: { id: number; name: string }[];
}

export interface TmdbEpisode {
  id: number;
  name: string;
  overview: string;
  episode_number: number;
  season_number: number;
  air_date: string | null;
  still_path: string | null;
  vote_average: number;
  vote_count: number;
  runtime: number | null;
}

export interface TmdbSeason {
  id: number;
  name: string;
  overview: string;
  season_number: number;
  episodes: TmdbEpisode[];
  air_date: string | null;
  poster_path: string | null;
}

export interface TmdbWatchProvider {
  provider_id: number;
  provider_name: string;
  logo_path: string;
  display_priority?: number;
}

export interface TmdbWatchProvidersCountry {
  link: string;
  flatrate?: TmdbWatchProvider[];
  rent?: TmdbWatchProvider[];
  buy?: TmdbWatchProvider[];
  free?: TmdbWatchProvider[];
  ads?: TmdbWatchProvider[];
}

export interface TmdbWatchProvidersResponse {
  id: number;
  results: Record<string, TmdbWatchProvidersCountry>;
}

/**
 * One video entry returned by TMDB's /videos endpoint. We only care about
 * YouTube-hosted trailers; YouTube's `key` field is the watch URL fragment.
 * See https://developer.themoviedb.org/reference/movie-videos.
 */
export interface TmdbVideo {
  id: string;
  key: string;          // YouTube video id
  site: "YouTube" | string;
  type: "Trailer" | "Teaser" | "Clip" | "Featurette" | string;
  name: string;
  official: boolean;
  size?: number;
  published_at?: string;
  iso_639_1?: string;
  iso_3166_1?: string;
}

// --- API surface -------------------------------------------------------------

export const tmdb = {
  // Movies
  popularMovies: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/movie/popular", { page }, { tags: ["tmdb:movie:popular"] }),
  topRatedMovies: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/movie/top_rated", { page }, { tags: ["tmdb:movie:top_rated"] }),
  upcomingMovies: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/movie/upcoming", { page }, { tags: ["tmdb:movie:upcoming"] }),
  nowPlayingMovies: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/movie/now_playing", { page }, { tags: ["tmdb:movie:now_playing"] }),
  discoverMovies: (params: Record<string, string | number | undefined>) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/discover/movie", params, { tags: ["tmdb:discover:movie"] }),
  /** TMDB /trending/movie/{period} — short-lived "trending now" feed (default: week). */
  trendingMovies: (period: "day" | "week" = "week") =>
    tmdbFetch<TmdbPaged<TmdbMovie>>(`/trending/movie/${period}`, undefined, {
      revalidate: 3600,
      tags: [`tmdb:trending:movie:${period}`],
    }),

  // TV
  popularTv: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/tv/popular", { page }, { tags: ["tmdb:tv:popular"] }),
  topRatedTv: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/tv/top_rated", { page }, { tags: ["tmdb:tv:top_rated"] }),
  onTheAirTv: (page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/tv/on_the_air", { page }, { tags: ["tmdb:tv:on_the_air"] }),
  /** TMDB /trending/tv/{period} — short-lived "trending now" feed (default: week). */
  trendingTv: (period: "day" | "week" = "week") =>
    tmdbFetch<TmdbPaged<TmdbMovie>>(`/trending/tv/${period}`, undefined, {
      revalidate: 3600,
      tags: [`tmdb:trending:tv:${period}`],
    }),

  // Detail / search / misc
  movieDetail: (id: number) =>
    tmdbFetch<TmdbMovieDetail>(`/movie/${id}`, undefined, {
      revalidate: 86400,
      tags: [`tmdb:movie:${id}`],
    }),
  /**
   * TMDB /movie/{id}/credits — full cast + crew. We only consume the
   * crew array, filtered for `job === "Director"`, to build the
   * director-completion feature on the home hub.
   */
  movieCredits: (id: number) =>
    tmdbFetch<{
      id: number;
      cast: unknown[];
      crew: { id: number; name: string; job: string; department: string; profile_path: string | null }[];
    }>(`/movie/${id}/credits`, undefined, {
      revalidate: 86400 * 7,
      tags: [`tmdb:movie:${id}:credits`],
    }),
  tvDetail: (id: number) =>
    tmdbFetch<TmdbMovieDetail>(`/tv/${id}`, undefined, {
      revalidate: 86400,
      tags: [`tmdb:tv:${id}`],
    }),
  /**
   * TMDB /tv/{id}/aggregate_credits — full cast + crew across all
   * seasons. Used by `persistTvCredits` to populate the local Credit
   * cache so the AuthorRow on `/shows/[id]` has something to render.
   */
  tvCredits: (id: number) =>
    tmdbFetch<{
      id: number;
      cast: { id: number; name: string; original_name: string; character: string; order: number; profile_path: string | null }[];
      crew: { id: number; name: string; original_name: string; job: string; department: string; profile_path: string | null }[];
    }>(`/tv/${id}/aggregate_credits`, undefined, {
      revalidate: 86400 * 7,
      tags: [`tmdb:tv:${id}:aggregate_credits`],
    }),
  tvSeason: (tvId: number, seasonNumber: number) =>
    tmdbFetch<TmdbSeason>(`/tv/${tvId}/season/${seasonNumber}`, undefined, {
      revalidate: 86400 * 7, // 7 days — season data rarely changes
      tags: [`tmdb:tv:${tvId}:season:${seasonNumber}`],
    }),
  /**
   * TMDB /{movie|tv}/{id}/external_ids — pulls the IMDb id (and others)
   * for a given TMDB row. Used by the Discover trending rows to enrich
   * each card with IMDb + Rotten Tomatoes scores via OMDb.
   */
  externalIds: (mediaType: "movie" | "tv", id: number) =>
    tmdbFetch<{ imdb_id: string | null }>(
      `/${mediaType}/${id}/external_ids`,
      undefined,
      {
        revalidate: 86400 * 7,
        tags: [`tmdb:${mediaType}:${id}:external_ids`],
      }
    ),
  watchProviders: (mediaType: "movie" | "tv", id: number) =>
    tmdbFetch<TmdbWatchProvidersResponse>(`/${mediaType}/${id}/watch/providers`, undefined, {
      revalidate: 604800, // 7 days
      tags: [`tmdb:${mediaType}:${id}:providers`],
    }),
  /**
   * TMDB /{movie|tv}/{id}/videos — official YouTube trailer + clip metadata.
   * We pick the first YouTube-hosted Trailer for the "Watch trailer" button
   * and fall back to any YouTube video if no Trailer is available.
   */
  videos: (mediaType: "movie" | "tv", id: number) =>
    tmdbFetch<{ id: number; results: TmdbVideo[] }>(
      `/${mediaType}/${id}/videos`,
      undefined,
      {
        revalidate: 86400 * 7,
        tags: [`tmdb:${mediaType}:${id}:videos`],
      }
    ),
  search: (query: string, page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>("/search/multi", { query, page, include_adult: false }),
  /** TMDB /search/person — used by the global search to attribute movie/tv hits to a person. */
  searchPerson: (query: string, page = 1) =>
    tmdbFetch<TmdbPaged<{ id: number; name: string; known_for_department?: string; profile_path?: string | null }>>(
      "/search/person",
      { query, page, include_adult: false }
    ),
  /** TMDB /person/{id}/movie_credits — movies attributed to a person. */
  personMovieCredits: (personId: number) =>
    tmdbFetch<{ cast: TmdbMovie[]; crew: TmdbMovie[] }>(`/person/${personId}/movie_credits`, undefined, {
      revalidate: 86400,
    }),
  /** TMDB /person/{id} — name + profile path. Used by the director-completion
   *  feed because the person/{id}/movie_credits payload doesn't include the
   *  person's name (only movie credits). */
  person: (personId: number) =>
    tmdbFetch<{ id: number; name: string; profile_path: string | null }>(
      `/person/${personId}`,
      undefined,
      { revalidate: 86400 * 7, tags: [`tmdb:person:${personId}`] }
    ),
  /** TMDB /person/{id}/tv_credits — TV shows attributed to a person. */
  personTvCredits: (personId: number) =>
    tmdbFetch<{ cast: TmdbMovie[]; crew: TmdbMovie[] }>(`/person/${personId}/tv_credits`, undefined, {
      revalidate: 86400,
    }),
  /**
   * TMDB /find/{external_id} — resolve an IMDb `tt...` id to a TMDB movie/tv row.
   * Used by the global search when the user pastes an IMDb id.
   */
  findByExternalId: (externalId: string, mediaType: "movie" | "tv") =>
    tmdbFetch<unknown>(`/find/${encodeURIComponent(externalId)}`, {
      external_source: mediaType === "movie" ? "imdb_id" : "imdb_id",
    }, { revalidate: 86400 }),
  similarMovies: (id: number, page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>(`/movie/${id}/similar`, { page }, {
      tags: [`tmdb:movie:${id}:similar`],
    }),
  recommendedMovies: (id: number, page = 1) =>
    tmdbFetch<TmdbPaged<TmdbMovie>>(`/movie/${id}/recommendations`, { page }, {
      tags: [`tmdb:movie:${id}:recommendations`],
    }),
  movieGenres: () =>
    tmdbFetch<TmdbGenreList>("/genre/movie/list", undefined, {
      revalidate: 86400 * 7,
      tags: ["tmdb:genres:movie"],
    }),
  tvGenres: () =>
    tmdbFetch<TmdbGenreList>("/genre/tv/list", undefined, {
      revalidate: 86400 * 7,
      tags: ["tmdb:genres:tv"],
    }),
};

// --- Normalizers ------------------------------------------------------------

export function normalizeTmdbItem(item: TmdbMovie, mediaTypeOverride?: "movie" | "tv") {
  const mediaType =
    mediaTypeOverride ??
    (item.media_type ?? (item.title !== undefined ? "movie" : "tv"));
  return {
    tmdbId: item.id,
    mediaType,
    title: item.title ?? item.name ?? "Untitled",
    originalTitle: item.original_title ?? item.original_name ?? null,
    overview: item.overview,
    posterPath: item.poster_path,
    backdropPath: item.backdrop_path,
    releaseDate: item.release_date ?? item.first_air_date ?? null,
    year: Number((item.release_date ?? item.first_air_date ?? "").slice(0, 4)) || null,
    rating: item.vote_average || null,
    voteCount: item.vote_count || null,
    popularity: item.popularity || null,
    runtime: item.runtime ?? (item.episode_run_time?.[0] ?? null),
  };
}