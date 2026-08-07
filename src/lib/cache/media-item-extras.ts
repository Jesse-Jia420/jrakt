/**
 * Helpers to read source-specific metadata off a MediaItem row.
 *
 * The MediaItem table stores common identity columns directly (`title`,
 * `overview`, `genres` as JSON, `posterPath`, etc.) and source-specific
 * extras (AniList studios, OpenLibrary authors, IGDB platforms…) in the
 * `metadata` JSON column. These helpers extract those extras safely so
 * detail pages can render entirely from the local cache.
 *
 * Defensive JSON parsing: malformed / missing metadata returns empty
 * defaults rather than throwing — the page should render with what we
 * have, not 500.
 */
import type { MediaItem as PrismaMediaItem } from "@prisma/client";

export interface MediaItemExtras {
  /** AniList "RELEASING" / "FINISHED" / etc. */
  status: string | null;
  /** AniList "TV" / "MOVIE" / "MANGA" / etc. */
  format: string | null;
  /** AniList "WINTER" / "SPRING" / etc. */
  season: string | null;
  /** The calendar year paired with `season`. */
  seasonYear: number | null;
  /** AniList studio names. */
  studios: string[];
  /** AniList synonym / alt-title list. */
  synonyms: string[];
  /** AniList episode count (anime). */
  episodes: number | null;
  /** AniList chapter count (manga). */
  chapters: number | null;
  /** AniList volume count (manga). */
  volumes: number | null;
  /** OpenLibrary author names. */
  authors: string[];
  /** OpenLibrary publisher names. */
  publishers: string[];
  /** OpenLibrary ISBN-10 / ISBN-13. */
  isbn: string | null;
  /** OpenLibrary page count. */
  pageCount: number | null;
  /** OpenLibrary cover id (used to rebuild the cover URL on demand). */
  coverId: number | null;
  /** OpenLibrary raw work key (e.g. "/works/OL45804W"). */
  workKey: string | null;
  /** IGDB platforms list. */
  platforms: string[];
  /** IGDB slug. */
  slug: string | null;
  /** IGDB storyline (long-form description). */
  storyline: string | null;
  /** IGDB involved companies (developer/publisher entities). */
  companies: Array<{
    company: { name: string };
    developer?: boolean;
    publisher?: boolean;
  }>;
  /** IGDB screenshot URLs (already pre-resolved by the cache writer). */
  screenshots: string[];
  /** IGDB video embeds (raw id list, callers wrap in iframe). */
  videos: Array<{ video_id: string }>;
  /** Parsed genres (decoded from the JSON column). */
  genres: string[];
  /** The raw JSON metadata blob, if the caller wants to inspect it. */
  raw: Record<string, unknown>;
}

/**
 * Build a defaulted `MediaItemExtras` object — every field has a sensible
 * fallback so consumers can destructure without optional chaining.
 */
function emptyExtras(): MediaItemExtras {
  return {
    status: null,
    format: null,
    season: null,
    seasonYear: null,
    studios: [],
    synonyms: [],
    episodes: null,
    chapters: null,
    volumes: null,
    authors: [],
    publishers: [],
    isbn: null,
    pageCount: null,
    coverId: null,
    workKey: null,
    platforms: [],
    slug: null,
    storyline: null,
    companies: [],
    screenshots: [],
    videos: [],
    genres: [],
    raw: {},
  };
}

/**
 * Parse a `MediaItem`'s `metadata` + `genres` JSON columns into a typed
 * extras object. Returns an empty defaults object on any parse failure.
 */
export function parseMediaItemExtras(
  item: Pick<PrismaMediaItem, "genres" | "metadata">
): MediaItemExtras {
  const out = emptyExtras();

  if (item.genres) {
    try {
      const parsed = JSON.parse(item.genres);
      if (Array.isArray(parsed)) {
        out.genres = parsed.map((g) => String(g));
      }
    } catch {
      /* malformed — leave genres as [] */
    }
  }

  if (item.metadata) {
    try {
      const parsed = JSON.parse(item.metadata);
      if (parsed && typeof parsed === "object") {
        out.raw = parsed as Record<string, unknown>;
        const m = parsed as Record<string, unknown>;

        if (typeof m.status === "string") out.status = m.status;
        if (typeof m.format === "string") out.format = m.format;
        if (typeof m.season === "string") out.season = m.season;
        if (typeof m.seasonYear === "number") out.seasonYear = m.seasonYear;

        if (Array.isArray(m.studios)) out.studios = m.studios.map(String);
        if (Array.isArray(m.synonyms)) out.synonyms = m.synonyms.map(String);

        if (typeof m.episodes === "number") out.episodes = m.episodes;
        if (typeof m.chapters === "number") out.chapters = m.chapters;
        if (typeof m.volumes === "number") out.volumes = m.volumes;

        if (Array.isArray(m.authors)) out.authors = m.authors.map(String);
        if (Array.isArray(m.publishers)) out.publishers = m.publishers.map(String);
        if (typeof m.isbn === "string") out.isbn = m.isbn;
        if (typeof m.pageCount === "number") out.pageCount = m.pageCount;
        if (typeof m.coverId === "number") out.coverId = m.coverId;
        if (typeof m.workKey === "string") out.workKey = m.workKey;

        if (Array.isArray(m.platforms)) out.platforms = m.platforms.map(String);
        if (typeof m.slug === "string") out.slug = m.slug;
        if (typeof m.storyline === "string") out.storyline = m.storyline;
        if (Array.isArray(m.companies)) out.companies = m.companies as MediaItemExtras["companies"];
        if (Array.isArray(m.screenshots)) out.screenshots = m.screenshots.map(String);
        if (Array.isArray(m.videos)) out.videos = m.videos as MediaItemExtras["videos"];
      }
    } catch {
      /* malformed — leave raw as {} */
    }
  }

  return out;
}