import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { tmdb } from "@/lib/tmdb";

const QuerySchema = z.object({
  tmdbId: z.coerce.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
});

/**
 * GET /api/sync/detail?tmdbId=...&mediaType=movie|tv
 *
 * Returns the TMDB detail object for the requested item. The shape is
 * whatever TMDB returns (movies and shows have slightly different fields);
 * we don't normalize so callers see the full metadata. The MCP server is
 * expected to pass this through verbatim.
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
    mediaType: url.searchParams.get("mediaType") ?? undefined,
  });
  if (!parse.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parse.error.flatten() },
      { status: 400 }
    );
  }
  const { tmdbId, mediaType } = parse.data;

  const detail =
    mediaType === "tv" ? await tmdb.tvDetail(tmdbId) : await tmdb.movieDetail(tmdbId);

  return NextResponse.json(detail);
}