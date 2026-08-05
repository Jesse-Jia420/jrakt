import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { tmdb } from "@/lib/tmdb";

const QuerySchema = z.object({
  q: z.string().min(1),
  mediaType: z.enum(["movie", "tv"]).optional(),
});

/**
 * GET /api/sync/search?q=...&mediaType=...
 *
 * Proxies TMDB's multi-search (or movie/tv search when mediaType is set)
 * and returns a flat list suitable for MCP clients. Title and year are
 * normalized so the response is self-describing.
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

  let results: Array<{
    tmdbId: number;
    title: string;
    mediaType: string;
    year: number | null;
    posterPath: string | null;
    overview: string;
  }> = [];

  if (mediaType === "movie") {
    const res = await tmdbFetchPage("/search/movie", { query: q });
    results = res.results.map((r) => ({
      tmdbId: r.id,
      title: r.title ?? "Untitled",
      mediaType: "movie",
      year: r.release_date ? Number(r.release_date.slice(0, 4)) || null : null,
      posterPath: r.poster_path ?? null,
      overview: r.overview ?? "",
    }));
  } else if (mediaType === "tv") {
    const res = await tmdbFetchPage("/search/tv", { query: q });
    results = res.results.map((r) => ({
      tmdbId: r.id,
      title: r.name ?? "Untitled",
      mediaType: "tv",
      year: r.first_air_date ? Number(r.first_air_date.slice(0, 4)) || null : null,
      posterPath: r.poster_path ?? null,
      overview: r.overview ?? "",
    }));
  } else {
    const res = await tmdb.search(q);
    results = res.results.map((r) => ({
      tmdbId: r.id,
      title: r.title ?? r.name ?? "Untitled",
      mediaType: r.media_type ?? (r.title !== undefined ? "movie" : "tv"),
      year: Number(((r.release_date ?? r.first_air_date ?? "") as string).slice(0, 4)) || null,
      posterPath: r.poster_path ?? null,
      overview: r.overview ?? "",
    }));
  }

  return NextResponse.json({ items: results });
}

// --- helpers --------------------------------------------------------------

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