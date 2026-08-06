import { NextResponse } from "next/server";
import { hashToken } from "@/lib/sync";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";
import { tmdb } from "@/lib/tmdb";

/**
 * GET /api/lists/[id]/radarr
 *
 * Passive endpoint that exposes a jrakt custom list so Radarr can poll it
 * (Settings → Lists → Add List → **Custom Lists**). jrakt never calls
 * Radarr — Radarr polls jrakt.
 *
 * Auth: one of the user's existing SyncTokens, supplied as either
 *   ?token=jkt_xxx    (URL query param, easiest to paste into Radarr)
 *   Authorization: Bearer jkt_xxx   (cleaner; recommended behind a proxy)
 *
 * Ownership: the resolved token's user MUST own the list — otherwise 403.
 *
 * Response format — dual-compatible:
 *
 * 1. Radarr "Custom Lists" (RadarrListImport / RadarrListParser) reads
 *    TMDB MovieResultResource and keeps entries where `id > 0`:
 *      { "id": 550, "title": "Fight Club", "release_date": "…", … }
 *
 * 2. Radarr "StevenLu Custom" (StevenLuParser) reads:
 *      { "title": "…", "imdb_id": "tt0137523", "poster_url": "…" }
 *
 * We emit BOTH shapes in each object so either list type works. Without
 * a numeric `id`, Custom Lists returns zero movies and Radarr shows
 * "No results were returned from your import list".
 *
 * Only mediaType === "movie" entries are included. TV is skipped.
 * Movies whose IMDb id cannot be resolved still appear (with id/title)
 * so Custom Lists keeps working; StevenLu would drop those.
 *
 * Rate limited: 60 req/min/user.
 * Docs: docs/radarr-sync.md
 */

export const dynamic = "force-dynamic";

async function resolveToken(raw: string) {
  if (!raw) return null;
  const hash = hashToken(raw);
  return prisma.syncToken.findUnique({
    where: { tokenHash: hash },
    select: { id: true, userId: true },
  });
}

/** Resolve IMDb id for a TMDB movie. Cached by Next fetch revalidate. */
async function resolveImdbId(tmdbId: number): Promise<string | null> {
  try {
    const detail = await tmdb.movieDetail(tmdbId);
    const id = detail.imdb_id?.trim();
    return id && id.startsWith("tt") ? id : null;
  } catch {
    return null;
  }
}

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  const url = new URL(req.url);
  const headerToken = (req.headers.get("authorization") ?? "").match(
    /^Bearer\s+(.+)$/i,
  )?.[1]?.trim();
  const queryToken = url.searchParams.get("token")?.trim() ?? null;
  const raw = headerToken || queryToken;

  if (!raw) {
    return NextResponse.json({ error: "missing_token" }, { status: 401 });
  }

  const token = await resolveToken(raw);
  if (!token) {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  if (!rateLimit(token.userId, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  prisma.syncToken
    .update({ where: { id: token.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  const list = await prisma.customList.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      userId: true,
      entries: {
        orderBy: { position: "asc" },
        select: {
          mediaItem: {
            select: {
              tmdbId: true,
              mediaType: true,
              title: true,
              originalTitle: true,
              overview: true,
              releaseDate: true,
              posterPath: true,
              backdropPath: true,
              popularity: true,
              rating: true,
              voteCount: true,
            },
          },
        },
      },
    },
  });

  if (!list) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (list.userId !== token.userId) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  /**
   * Dual shape:
   * - `id`           → Custom Lists (RadarrListParser → MovieResultResource.Id)
   * - `imdb_id`      → StevenLu Custom (StevenLuParser)
   * - `poster_url`   → StevenLu
   * - `poster_path`  → TMDB-style relative path for Custom Lists
   * - `release_date` → TMDB-style
   */
  type RadarrItem = {
    id: number;
    title: string;
    original_title: string | null;
    overview: string | null;
    release_date: string | null;
    poster_path: string | null;
    backdrop_path: string | null;
    adult: boolean;
    genre_ids: number[];
    original_language: string;
    popularity: number;
    vote_count: number;
    video: boolean;
    vote_average: number;
    imdb_id: string | null;
    poster_url: string | null;
    tmdb: string;
    tmdb_id: number;
  };

  const movieEntries = list.entries.filter((e) => e.mediaItem.mediaType === "movie");

  const CONCURRENCY = 8;
  const items: RadarrItem[] = [];
  let skippedNoImdb = 0;

  for (let i = 0; i < movieEntries.length; i += CONCURRENCY) {
    const chunk = movieEntries.slice(i, i + CONCURRENCY);
    const resolved = await Promise.all(
      chunk.map(async (entry) => {
        const m = entry.mediaItem;
        const imdbId = await resolveImdbId(m.tmdbId);
        if (!imdbId) skippedNoImdb += 1;
        return {
          // Custom Lists (required)
          id: m.tmdbId,
          title: m.title,
          original_title: m.originalTitle ?? m.title,
          overview: m.overview ?? null,
          release_date: m.releaseDate ?? null,
          poster_path: m.posterPath ?? null,
          backdrop_path: m.backdropPath ?? null,
          adult: false,
          genre_ids: [],
          original_language: "en",
          popularity: m.popularity ?? 0,
          vote_count: m.voteCount ?? 0,
          video: false,
          vote_average: m.rating ?? 0,
          // StevenLu Custom
          imdb_id: imdbId,
          poster_url: tmdbImage(m.posterPath, "original"),
          // extras
          tmdb: String(m.tmdbId),
          tmdb_id: m.tmdbId,
        } satisfies RadarrItem;
      }),
    );
    items.push(...resolved);
  }

  return NextResponse.json(items, {
    headers: {
      "Cache-Control": "no-store",
      "X-Jrakt-Movies": String(movieEntries.length),
      "X-Jrakt-Returned": String(items.length),
      "X-Jrakt-Skipped-No-Imdb": String(skippedNoImdb),
    },
  });
}
