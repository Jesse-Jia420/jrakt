import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { tmdb } from "@/lib/tmdb";
import * as anilist from "@/lib/sources/anilist";
import * as openlibrary from "@/lib/sources/openlibrary";
import * as igdb from "@/lib/sources/igdb";

// Unified search-result row. `source` tells the caller which provider the
// id belongs to (and which `jrakt_get_detail` source to pass through);
// `sourceId` is always a string so it can hold TMDB numeric ids, AniList
// numeric ids, OpenLibrary work keys like "OL45804W", or IGDB ids.
type SearchItem = {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb";
  sourceId: string;
  tmdbId?: number; // only populated for source === "tmdb"; kept for back-compat
  title: string;
  mediaType: string;
  year?: number | null;
  posterPath?: string | null;
  overview?: string | null;
};

const QuerySchema = z.object({
  q: z.string().min(1),
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]).optional(),
});

/**
 * GET /api/sync/search?q=...&mediaType=...
 *
 * v2 source-routed search:
 *   movie/tv → TMDB (/search/movie, /search/tv, or /search/multi)
 *   anime    → AniList (ANIME)
 *   manga    → AniList (MANGA)
 *   book     → OpenLibrary
 *   game     → IGDB (returns [] when IGDB env vars aren't set)
 *
 * Each item carries `source` + `sourceId` so the caller can hand the same
 * identifier back to `jrakt_get_detail` without re-running the search.
 * For backwards compatibility, TMDB rows also expose the legacy `tmdbId`
 * numeric field.
 *
 * Auth: Bearer SyncToken (see src/lib/sync-auth).
 */
export async function GET(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const url = new URL(req.url);
  const parse = QuerySchema.safeParse({
    q: url.searchParams.get("q") ?? "",
    mediaType: url.searchParams.get("mediaType") ?? undefined,
  });
  if (!parse.success || !parse.data.q) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error?.flatten() ?? { q: ["required"] } },
      { status: 400 }
    );
  }
  const { q, mediaType } = parse.data;

  let items: SearchItem[] = [];

  if (mediaType === "movie") {
    const res = await tmdbFetchPage("/search/movie", { query: q });
    items = res.results.map((r) => ({
      source: "tmdb",
      sourceId: String(r.id),
      tmdbId: r.id,
      title: r.title ?? "Untitled",
      mediaType: "movie",
      year: r.release_date ? Number(r.release_date.slice(0, 4)) || null : null,
      posterPath: r.poster_path ?? null,
      overview: r.overview ?? "",
    }));
  } else if (mediaType === "tv") {
    const res = await tmdbFetchPage("/search/tv", { query: q });
    items = res.results.map((r) => ({
      source: "tmdb",
      sourceId: String(r.id),
      tmdbId: r.id,
      title: r.name ?? "Untitled",
      mediaType: "tv",
      year: r.first_air_date ? Number(r.first_air_date.slice(0, 4)) || null : null,
      posterPath: r.poster_path ?? null,
      overview: r.overview ?? "",
    }));
  } else if (mediaType === "anime" || mediaType === "manga") {
    const kind = mediaType === "anime" ? "ANIME" : "MANGA";
    const rows = await anilist.search(q, kind);
    items = rows.map((m) => {
      const title =
        m.title.english ?? m.title.userPreferred ?? m.title.romaji ?? "Untitled";
      return {
        source: "anilist" as const,
        sourceId: String(m.id),
        title,
        mediaType: mediaType,
        year: m.startDate?.year ?? m.seasonYear ?? null,
        posterPath: m.coverImage.large ?? m.coverImage.extraLarge ?? null,
        overview: m.description ? stripHtml(m.description) : null,
      };
    });
  } else if (mediaType === "book") {
    const rows = await openlibrary.search(q);
    items = rows.map((d) => ({
      source: "openlibrary" as const,
      sourceId: openlibrary.stripWorkPrefix(d.key),
      title: d.title,
      mediaType: "book",
      year: d.first_publish_year ?? null,
      posterPath: d.cover_i != null ? openlibrary.coverUrl(d.cover_i, "L") : null,
      overview: null,
    }));
  } else if (mediaType === "game") {
    try {
      const rows = await igdb.search(q);
      items = rows.map((g) => ({
        source: "igdb" as const,
        sourceId: String(g.id),
        title: g.name,
        mediaType: "game",
        year: g.first_release_date
          ? new Date(g.first_release_date * 1000).getUTCFullYear()
          : null,
        posterPath: igdb.imageUrl(g.cover?.url) ?? null,
        overview: g.summary ?? null,
      }));
    } catch (e) {
      // IGDBNotConfiguredError or upstream failure — surface as empty
      // list rather than 500ing the whole endpoint.
      if (e instanceof igdb.IGDBNotConfiguredError) {
        items = [];
      } else {
        throw e;
      }
    }
  } else {
    // No mediaType — TMDB multi-search returns a mixed list. We forward
    // the legacy `tmdbId` field for back-compat and add `source` /
    // `sourceId` so v2 clients can identify the row.
    const res = await tmdb.search(q);
    items = res.results.map((r) => ({
      source: "tmdb",
      sourceId: String(r.id),
      tmdbId: r.id,
      title: r.title ?? r.name ?? "Untitled",
      mediaType: r.media_type ?? (r.title !== undefined ? "movie" : "tv"),
      year: Number(((r.release_date ?? r.first_air_date ?? "") as string).slice(0, 4)) || null,
      posterPath: r.poster_path ?? null,
      overview: r.overview ?? "",
    }));
  }

  return NextResponse.json({ items });
}

// --- helpers --------------------------------------------------------------

function stripHtml(raw: string): string {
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
    .trim();
}

interface TmdbPaged {
  page: number;
  total_pages: number;
  total_results: number;
  results: Array<{
    id: number;
    title?: string;
    name?: string;
    overview?: string | null;
    poster_path?: string | null;
    release_date?: string;
    first_air_date?: string;
  }>;
}

async function tmdbFetchPage(path: string, params: Record<string, string | number>): Promise<TmdbPaged> {
  // The shared tmdb client doesn't expose a /search/movie or /search/tv
  // helper, so we call the same endpoint shape directly.
  const API_KEY = process.env.TMDB_API_KEY ?? "";
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  url.searchParams.set("api_key", API_KEY);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, { next: { revalidate: 3600 } });
  if (!res.ok) throw new Error(`TMDB ${path} -> ${res.status}`);
  return (await res.json()) as TmdbPaged;
}