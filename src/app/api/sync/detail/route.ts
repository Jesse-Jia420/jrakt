import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { tmdb } from "@/lib/tmdb";
import * as anilist from "@/lib/sources/anilist";
import * as openlibrary from "@/lib/sources/openlibrary";
import * as igdb from "@/lib/sources/igdb";

// v2 detail accepts either the legacy `tmdbId` (number, for movie/tv
// backward-compat) or the new `id` string (for anime/manga/book/game).
// We resolve to a single `sourceId` string per request and dispatch.
const QuerySchema = z
  .object({
    tmdbId: z.coerce.number().int().positive().optional(),
    id: z.string().min(1).optional(),
    mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
  })
  .refine((q) => Boolean(q.tmdbId) || Boolean(q.id), {
    message: "Provide either tmdbId (movie/tv) or id (any source-agnostic media type).",
  });

/**
 * GET /api/sync/detail?id=...&mediaType=...
 *
 * v2 source-routed detail lookup:
 *   movie/tv → tmdb.movieDetail / tmdb.tvDetail (legacy `tmdbId` query
 *              param still works)
 *   anime    → AniList detail (ANIME)
 *   manga    → AniList detail (MANGA)
 *   book     → OpenLibrary work lookup (accepts 'OL45804W' or '/works/OL45804W')
 *   game     → IGDB detail (returns 501 if env vars aren't set)
 *
 * We don't try to normalize the response shapes — movie/tv returns
 * TMDB-shaped data, anime/manga return AniList-shaped data, books return
 * OpenLibrary-shaped data, and games return IGDB-shaped data. The wrapper
 * adds `{ mediaType, source, sourceId, ...detail }` so callers can
 * identify the row.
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
    tmdbId: url.searchParams.get("tmdbId") ?? undefined,
    id: url.searchParams.get("id") ?? undefined,
    mediaType: url.searchParams.get("mediaType") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { mediaType } = parse.data;

  if (mediaType === "movie" || mediaType === "tv") {
    const tmdbId = parse.data.tmdbId ?? Number(parse.data.id);
    if (!Number.isFinite(tmdbId)) {
      return NextResponse.json(
        { error: "invalid_query", details: { tmdbId: ["required"] } },
        { status: 400 }
      );
    }
    const detail =
      mediaType === "tv" ? await tmdb.tvDetail(tmdbId) : await tmdb.movieDetail(tmdbId);
    return NextResponse.json({
      mediaType,
      source: "tmdb",
      sourceId: String(tmdbId),
      tmdbId,
      ...detail,
    });
  }

  if (mediaType === "anime" || mediaType === "manga") {
    const idStr = parse.data.id ?? String(parse.data.tmdbId);
    const id = Number(idStr);
    if (!Number.isFinite(id)) {
      return NextResponse.json(
        { error: "invalid_query", details: { id: ["numeric id required for anime/manga"] } },
        { status: 400 }
      );
    }
    const kind = mediaType === "anime" ? "ANIME" : "MANGA";
    const detail = await anilist.detail(id, kind);
    return NextResponse.json({
      mediaType,
      source: "anilist",
      sourceId: String(id),
      ...detail,
    });
  }

  if (mediaType === "book") {
    if (!parse.data.id) {
      return NextResponse.json(
        { error: "invalid_query", details: { id: ["required for books"] } },
        { status: 400 }
      );
    }
    const detail = await openlibrary.work(parse.data.id);
    if (!detail) {
      return NextResponse.json(
        { error: "not_found", mediaType, source: "openlibrary", sourceId: parse.data.id },
        { status: 404 }
      );
    }
    return NextResponse.json({
      mediaType,
      source: "openlibrary",
      sourceId: openlibrary.stripWorkPrefix(detail.key),
      ...detail,
    });
  }

  if (mediaType === "game") {
    const idStr = parse.data.id ?? String(parse.data.tmdbId);
    const id = Number(idStr);
    if (!Number.isFinite(id)) {
      return NextResponse.json(
        { error: "invalid_query", details: { id: ["numeric id required for game"] } },
        { status: 400 }
      );
    }
    try {
      const detail = await igdb.detail(id);
      return NextResponse.json({
        mediaType,
        source: "igdb",
        sourceId: String(id),
        ...detail,
      });
    } catch (e) {
      if (e instanceof igdb.IGDBNotConfiguredError) {
        return NextResponse.json(
          { error: "not_configured", message: e.message },
          { status: 501 }
        );
      }
      throw e;
    }
  }

  // Exhaustive — TS narrows `mediaType` to `never` here, but zod's enum
  // is structural so we still need a runtime guard.
  return NextResponse.json(
    { error: "unsupported_media_type", mediaType },
    { status: 400 }
  );
}