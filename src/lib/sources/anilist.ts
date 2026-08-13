/**
 * AniList GraphQL adapter (https://anilist.gitbook.io/anilist-apiv2/).
 *
 * No authentication required for public queries. Rate limit: ~90 req/min
 * per IP (AniList is generous). We additionally bucket requests to
 * ≤ 1 req/200ms via the shared in-process limiter below.
 */

const ENDPOINT = "https://graphql.anilist.co";

export type AniListType = "ANIME" | "MANGA";

// --- Rate limiter ------------------------------------------------------------
// Lightweight in-process gate; resets per process. ~5 req/s is well under
// AniList's 90 req/min budget and prevents accidental bursts from React
// Server Components rendering the same list page in parallel.
let lastCallAt = 0;
const MIN_INTERVAL_MS = 200;
async function gate(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, MIN_INTERVAL_MS - (now - lastCallAt));
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastCallAt = Date.now();
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  await gate();
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    next: { revalidate: 3600 },
  });
  if (!res.ok) {
    throw new Error(`AniList ${res.status} ${res.statusText}`);
  }
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) {
    throw new Error(`AniList: ${json.errors.map((e) => e.message).join("; ")}`);
  }
  return json.data as T;
}

// --- Types (only what we use) -----------------------------------------------

export interface AniListMedia {
  id: number;
  idMal: number | null;
  title: {
    romaji: string | null;
    english: string | null;
    native: string | null;
    userPreferred: string;
  };
  description: string | null;
  coverImage: {
    extraLarge: string | null;
    large: string | null;
    medium: string | null;
    color: string | null;
  };
  bannerImage: string | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  chapters: number | null;
  volumes: number | null;
  duration: number | null;
  startDate: { year: number | null; month: number | null; day: number | null } | null;
  endDate: { year: number | null; month: number | null; day: number | null } | null;
  season: string | null;
  seasonYear: number | null;
  meanScore: number | null;
  averageScore: number | null;
  popularity: number | null;
  genres: string[];
  studios: { nodes: { name: string }[] } | null;
  synonyms: string[];
}

const MEDIA_FIELDS = `
  id idMal
  title { romaji english native userPreferred }
  description(asHtml: false)
  coverImage { extraLarge large medium color }
  bannerImage
  format status episodes chapters volumes duration
  startDate { year month day }
  endDate { year month day }
  season seasonYear
  meanScore averageScore popularity
  genres
  studios(isMain: true) { nodes { name } }
  synonyms
`;

// --- Public API -------------------------------------------------------------

const PAGE_PER = 20;

/** Text search. */
export async function search(query: string, type: AniListType): Promise<AniListMedia[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await gql<{ Page: { media: AniListMedia[] } }>(
    `query ($search: String, $type: MediaType) {
      Page(perPage: 20) {
        media(search: $search, type: $type, sort: SEARCH_MATCH) {
          ${MEDIA_FIELDS}
        }
      }
    }`,
    { search: trimmed, type }
  );
  return data.Page.media;
}

/**
 * Staff search. Returns up to `limit` staff members whose name matches `query`.
 * Best-effort: used by the global search as a fallback when title search
 * returns no results and the query looks like a person name.
 */
export interface AniListStaff {
  id: number;
  name: { full: string; native: string | null; alternative: string[] | null };
  languageV2: string | null;
  image: { large: string | null; medium: string | null } | null;
  description: string | null;
  primaryOccupations: string[] | null;
  staffMedia: {
    edges: Array<{
      node: { id: number; type: AniListType };
      role: string | null;
    }>;
  };
}

export async function searchStaff(query: string, limit = 10): Promise<AniListStaff[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await gql<{ Page: { staff: AniListStaff[] } }>(
    `query ($search: String, $perPage: Int) {
      Page(perPage: $perPage) {
        staff(search: $search, sort: SEARCH_MATCH) {
          id
          name { full native alternative }
          languageV2
          image { large medium }
          description
          primaryOccupations
          staffMedia(perPage: 25) {
            edges { node { id type } role }
          }
        }
      }
    }`,
    { search: trimmed, perPage: limit }
  );
  return data.Page.staff ?? [];
}

/** Detail by AniList id. */
export async function detail(id: number, type: AniListType): Promise<AniListMedia> {
  const data = await gql<{ Media: AniListMedia }>(
    `query ($id: Int, $type: MediaType) {
      Media(id: $id, type: $type) {
        ${MEDIA_FIELDS}
      }
    }`,
    { id, type }
  );
  return data.Media;
}

/** Popular (most-popular sort). */
export async function popular(type: AniListType, page = 1): Promise<AniListMedia[]> {
  const data = await gql<{ Page: { media: AniListMedia[] } }>(
    `query ($page: Int, $type: MediaType) {
      Page(perPage: ${PAGE_PER}, page: $page) {
        media(type: $type, sort: POPULARITY_DESC) {
          ${MEDIA_FIELDS}
        }
      }
    }`,
    { page, type }
  );
  return data.Page.media;
}

/**
 * AniList's TRENDING_DESC sort — AniList's own "what's hot right now"
 * ranking (different from POPULARITY_DESC, which is all-time favourite).
 * Used by the Media hub's "Trending now" preview row.
 */
export async function trending(type: AniListType, page = 1): Promise<AniListMedia[]> {
  const data = await gql<{ Page: { media: AniListMedia[] } }>(
    `query ($page: Int, $type: MediaType) {
      Page(perPage: ${PAGE_PER}, page: $page) {
        media(type: $type, sort: TRENDING_DESC) {
          ${MEDIA_FIELDS}
        }
      }
    }`,
    { page, type }
  );
  return data.Page.media;
}

/** Top-rated (highest mean score). */
export async function topRated(type: AniListType, page = 1): Promise<AniListMedia[]> {
  const data = await gql<{ Page: { media: AniListMedia[] } }>(
    `query ($page: Int, $type: MediaType) {
      Page(perPage: ${PAGE_PER}, page: $page) {
        media(type: $type, sort: SCORE_DESC) {
          ${MEDIA_FIELDS}
        }
      }
    }`,
    { page, type }
  );
  return data.Page.media;
}

/** Airing this season (or most recent season). */
export async function seasonal(
  type: AniListType,
  season: "WINTER" | "SPRING" | "SUMMER" | "FALL",
  year: number,
  page = 1
): Promise<AniListMedia[]> {
  const data = await gql<{ Page: { media: AniListMedia[] } }>(
    `query ($page: Int, $type: MediaType, $season: MediaSeason, $year: Int) {
      Page(perPage: ${PAGE_PER}, page: $page) {
        media(type: $type, season: $season, seasonYear: $year, sort: POPULARITY_DESC) {
          ${MEDIA_FIELDS}
        }
      }
    }`,
    { page, type, season, year }
  );
  return data.Page.media;
}

// --- Normalizers ------------------------------------------------------------

/** Compute the current season based on the calendar month. */
export function currentSeason(now: Date = new Date()): {
  season: "WINTER" | "SPRING" | "SUMMER" | "FALL";
  year: number;
} {
  const m = now.getUTCMonth(); // 0..11
  const year = now.getUTCFullYear();
  if (m <= 1) return { season: "WINTER", year };
  if (m <= 4) return { season: "SPRING", year };
  if (m <= 7) return { season: "SUMMER", year };
  if (m <= 10) return { season: "FALL", year };
  return { season: "WINTER", year: year + 1 };
}

/** HTML stripped from AniList description. */
export function cleanDescription(raw: string | null): string | null {
  if (!raw) return null;
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim() || null;
}

function dateToISO(d: { year: number | null; month: number | null; day: number | null } | null): string | null {
  if (!d?.year) return null;
  const y = d.year;
  const m = String(d.month ?? 1).padStart(2, "0");
  const day = String(d.day ?? 1).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function normalizeAniList(media: AniListMedia, kind: "anime" | "manga") {
  const title =
    media.title.english ?? media.title.userPreferred ?? media.title.romaji ?? "Untitled";
  return {
    anilistId: media.id,
    mediaType: kind as "anime" | "manga",
    title,
    originalTitle: media.title.romaji ?? media.title.native ?? null,
    overview: cleanDescription(media.description),
    posterPath: media.coverImage.large ?? media.coverImage.extraLarge ?? null,
    backdropPath: media.bannerImage ?? null,
    releaseDate: dateToISO(media.startDate),
    year: media.startDate?.year ?? media.seasonYear ?? null,
    runtime: kind === "anime" ? (media.duration ?? null) : null, // minutes per episode
    episodes: kind === "anime" ? media.episodes ?? null : null,
    chapters: kind === "manga" ? media.chapters ?? null : null,
    volumes: kind === "manga" ? media.volumes ?? null : null,
    rating: media.meanScore != null ? media.meanScore / 10 : null, // AniList is 0-100
    voteCount: null,
    popularity: media.popularity ?? null,
    genres: media.genres ?? [],
    status: media.status ?? null,
    format: media.format ?? null,
    season: media.season ?? null,
    seasonYear: media.seasonYear ?? null,
    studios: media.studios?.nodes?.map((s) => s.name) ?? [],
    synonyms: media.synonyms ?? [],
  };
}
