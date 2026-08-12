import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { tmdb } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/utils";
import * as anilist from "@/lib/sources/anilist";
import * as igdb from "@/lib/sources/igdb";
import * as openlibrary from "@/lib/sources/openlibrary";
import { schedulePrewarm } from "@/lib/prewarm";
import { enrichManyWithRatings, type RatingEnrichable } from "@/lib/ratings";

export const dynamic = "force-dynamic";

type MediaKindGroup =
  | "movie"
  | "tv"
  | "anime"
  | "manga"
  | "book"
  | "game";

interface ItemBase {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb";
  sourceId: string;
  title: string;
  year?: number | null;
  posterPath?: string | null;
  subtitle?: string | null;
  href: string;
  /**
   * TMDB 0-10 community score (movie/tv only). The "top" endpoint
   * surfaces trending TMDB rows that may or may not be in the local DB
   * yet (the user may never have added them), so this is usually `null`.
   */
  tmdbRating?: number | null;
  /** IMDb rating string from OMDb (movie/tv only). */
  imdbRating?: string | null;
  /** Rotten Tomatoes string from OMDb (movie/tv only). */
  rottenTomatoes?: string | null;
}

interface Group {
  mediaType: MediaKindGroup;
  label: string;
  items: ItemBase[];
}

/**
 * GET /api/search/top?limit=…
 *
 * "Top search" / default-curated endpoint. Returns popular items per media
 * type in the same `{ query, groups: [{ mediaType, label, items }] }` shape
 * as `/api/search/global`, so the search page can render either response
 * with the same UI.
 *
 * Each source is called via `Promise.allSettled` so one failing provider
 * cannot blank the whole response. Books use the same curated-subjects
 * fan-out as `books-browse.tsx` since OpenLibrary has no native top endpoint.
 *
 * Auth required (NextAuth session).
 */
export async function GET(req: Request) {
  const startedAt = Date.now();
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? 12);
  const limit = Math.max(1, Math.min(20, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 12));

  const [
    movieRes,
    tvRes,
    animeRes,
    mangaRes,
    bookRes,
    gameRes,
  ] = await Promise.allSettled([
    safePopularMovies(limit),
    safePopularTv(limit),
    safePopularAniList("ANIME", limit),
    safePopularAniList("MANGA", limit),
    safePopularBooks(limit),
    safePopularGames(limit),
  ]);

  const groups: Group[] = [
    groupOrEmpty("movie", movieRes, limit),
    groupOrEmpty("tv", tvRes, limit),
    groupOrEmpty("anime", animeRes, limit),
    groupOrEmpty("manga", mangaRes, limit),
    groupOrEmpty("book", bookRes, limit),
    groupOrEmpty("game", gameRes, limit),
  ];

  // Enrich movie/tv groups with IMDb + RT via OMDb. The "top" endpoint
  // surfaces trending TMDB rows the user hasn't necessarily added, so
  // there's no local rating cache to look up — we go straight to OMDb.
  // Capped at 12 items per group, cached 7d, so well within the daily
  // quota. Best-effort: a single failure must not blank the response.
  await Promise.all(
    groups
      .filter((g) => g.mediaType === "movie" || g.mediaType === "tv")
      .map(async (g) => {
        try {
          const slice = g.items.slice(0, 12);
          const enriched = await enrichManyWithRatings(
            slice
              .map((it) => {
                const id = Number(it.sourceId);
                return Number.isFinite(id) && id > 0
                  ? ({
                      tmdbId: id,
                      mediaType: g.mediaType as "movie" | "tv",
                    } as RatingEnrichable)
                  : null;
              })
              .filter((v): v is RatingEnrichable => v !== null)
          );
          enriched.forEach((row, i) => {
            slice[i].imdbRating = row.imdbRating ?? null;
            slice[i].rottenTomatoes = row.rottenTomatoes ?? null;
          });
        } catch {
          /* best-effort */
        }
      })
  );

  // Prewarm: the "top" endpoint is the default render on /search, so
  // cache every surfaced item so its detail page is instant on click.
  schedulePrewarm(buildTopPrewarm(groups), { concurrency: 4 });

  return NextResponse.json({
    query: "",
    groups,
    tookMs: Date.now() - startedAt,
  });
}

// --- Per-source top wrappers --------------------------------------------------

async function safePopularMovies(limit: number): Promise<ItemBase[]> {
  try {
    const res = await tmdb.popularMovies(1);
    return res.results.slice(0, limit).map((m) => ({
      source: "tmdb" as const,
      sourceId: String(m.id),
      title: m.title ?? m.name ?? "Untitled",
      year: Number(((m.release_date ?? m.first_air_date ?? "") as string).slice(0, 4)) || null,
      posterPath: tmdbImage(m.poster_path, "w185"),
      subtitle: null,
      href: `/movies/${m.id}`,
    }));
  } catch {
    return [];
  }
}

async function safePopularTv(limit: number): Promise<ItemBase[]> {
  try {
    const res = await tmdb.popularTv(1);
    return res.results.slice(0, limit).map((m) => ({
      source: "tmdb" as const,
      sourceId: String(m.id),
      title: m.name ?? m.title ?? "Untitled",
      year: Number(((m.first_air_date ?? m.release_date ?? "") as string).slice(0, 4)) || null,
      posterPath: tmdbImage(m.poster_path, "w185"),
      subtitle: null,
      href: `/shows/${m.id}`,
    }));
  } catch {
    return [];
  }
}

async function safePopularAniList(
  kind: "ANIME" | "MANGA",
  limit: number
): Promise<ItemBase[]> {
  try {
    const rows = await anilist.popular(kind, 1);
    const mediaType: MediaKindGroup = kind === "ANIME" ? "anime" : "manga";
    return rows.slice(0, limit).map((m) => ({
      source: "anilist" as const,
      sourceId: String(m.id),
      title: m.title.english ?? m.title.userPreferred ?? m.title.romaji ?? "Untitled",
      year: m.startDate?.year ?? m.seasonYear ?? null,
      posterPath: m.coverImage.large ?? m.coverImage.extraLarge ?? null,
      subtitle: null,
      href: mediaType === "anime" ? `/anime/${m.id}` : `/manga/${m.id}`,
    }));
  } catch {
    return [];
  }
}

// OpenLibrary has no "top" endpoint — reuse the same fan-out strategy as
// `books-browse.tsx`: query a few popular subjects and dedupe across them.
async function safePopularBooks(limit: number): Promise<ItemBase[]> {
  const subjects = ["fiction", "science_fiction", "fantasy", "mystery", "history"];
  const seen = new Set<string>();
  const out: ItemBase[] = [];
  try {
    for (const subj of subjects) {
      if (out.length >= limit) break;
      const docs = await openlibrary.search(`subject:${subj}`, Math.max(10, limit)).catch(() => []);
      for (const d of docs) {
        const id = openlibrary.stripWorkPrefix(d.key);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
          source: "openlibrary" as const,
          sourceId: id,
          title: d.title,
          year: d.first_publish_year ?? null,
          posterPath: d.cover_i != null ? openlibrary.coverUrl(d.cover_i, "M") : null,
          subtitle: d.author_name?.join(", ") ?? null,
          href: `/books/${encodeURIComponent(id)}`,
        });
        if (out.length >= limit) break;
      }
    }
  } catch {
    /* swallow — empty array is fine */
  }
  return out;
}

async function safePopularGames(limit: number): Promise<ItemBase[]> {
  try {
    const rows = await igdb.popular(limit);
    return rows.slice(0, limit).map((g) => ({
      source: "igdb" as const,
      sourceId: String(g.id),
      title: g.name,
      year: g.first_release_date
        ? new Date(g.first_release_date * 1000).getUTCFullYear()
        : null,
      posterPath: igdb.imageUrl(g.cover?.url, "t_cover_big") ?? null,
      subtitle: null,
      href: `/games/${g.id}`,
    }));
  } catch {
    return [];
  }
}

// --- Helpers ------------------------------------------------------------------

function groupOrEmpty(
  mediaType: MediaKindGroup,
  res: PromiseSettledResult<ItemBase[]>,
  limit: number
): Group {
  return {
    mediaType,
    label: mediaType,
    items: res.status === "fulfilled" ? res.value.slice(0, limit) : [],
  };
}

function buildTopPrewarm(
  groups: Group[]
): {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb";
  sourceId: string;
  kind: "movie" | "tv" | "anime" | "manga" | "book" | "game";
}[] {
  const out: {
    source: "tmdb" | "anilist" | "openlibrary" | "igdb";
    sourceId: string;
    kind: "movie" | "tv" | "anime" | "manga" | "book" | "game";
  }[] = [];
  for (const g of groups) {
    for (const it of g.items) {
      if (it.source === "tmdb") {
        out.push({
          source: "tmdb",
          sourceId: it.sourceId,
          kind: g.mediaType === "tv" ? "tv" : "movie",
        });
      } else if (it.source === "anilist") {
        out.push({
          source: "anilist",
          sourceId: it.sourceId,
          kind: g.mediaType === "manga" ? "manga" : "anime",
        });
      } else if (it.source === "openlibrary") {
        out.push({ source: "openlibrary", sourceId: it.sourceId, kind: "book" });
      } else if (it.source === "igdb") {
        out.push({ source: "igdb", sourceId: it.sourceId, kind: "game" });
      }
    }
  }
  return out;
}
