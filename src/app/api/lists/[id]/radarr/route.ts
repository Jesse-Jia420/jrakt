import { NextResponse } from "next/server";
import { hashToken } from "@/lib/sync";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";
import { tmdb } from "@/lib/tmdb";

/**
 * GET /api/lists/[id]/radarr
 *
 * Passive endpoint that exposes a jrakt custom list in a Radarr-compatible
 * shape so Radarr can poll it as an import list (Settings → Lists →
 * Add List → StevenLu Custom / Custom Lists). jrakt never calls Radarr —
 * Radarr polls jrakt.
 *
 * Auth: one of the user's existing SyncTokens, supplied as either
 *   ?token=jkt_xxx    (URL query param, easiest to paste into Radarr)
 *   Authorization: Bearer jkt_xxx   (cleaner; recommended behind a proxy)
 *
 * Ownership: the resolved token's user MUST own the list — otherwise 403.
 *
 * Response format — MUST match Radarr's StevenLuResponse schema
 * (src/NzbDrone.Core/ImportLists/StevenLu/StevenLuAPI.cs):
 *   [
 *     { "title": "Movie Title",
 *       "imdb_id": "tt0137523",
 *       "poster_url": "https://image.tmdb.org/t/p/original/xxx.jpg",
 *       "tmdb": "550" },
 *     ...
 *   ]
 *
 * Radarr's StevenLuParser only reads `title` + `imdb_id`. Without a
 * non-empty `imdb_id` every entry is dropped and Radarr reports
 * "No results were returned from your import list".
 *
 * Only mediaType === "movie" entries are included (Radarr only handles movies).
 * TV entries in mixed lists are silently skipped. Movies whose IMDb id
 * cannot be resolved from TMDB are also skipped (logged via response
 * header X-Jrakt-Skipped).
 *
 * Rate limited: 60 req/min/user (same bucket as /api/sync/*).
 *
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
  // Accept token via Authorization header OR ?token= query param.
  const url = new URL(req.url);
  const headerToken = (req.headers.get("authorization") ?? "").match(
    /^Bearer\s+(.+)$/i,
  )?.[1]?.trim();
  const queryToken = url.searchParams.get("token")?.trim() ?? null;
  const raw = headerToken || queryToken;

  if (!raw) {
    return NextResponse.json(
      { error: "missing_token" },
      { status: 401 },
    );
  }

  const token = await resolveToken(raw);
  if (!token) {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  // Defense-in-depth: Radarr polls every few hours, but a buggy client or
  // a runaway loop should still hit a wall.
  if (!rateLimit(token.userId, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  // Touch lastUsedAt (fire-and-forget).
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
              posterPath: true,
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

  // Shape required by Radarr StevenLuParser / StevenLuResponse.
  type RadarrItem = {
    title: string;
    imdb_id: string;
    poster_url: string | null;
    /** Extra: string TMDB id for tools that read it (ignored by StevenLu). */
    tmdb: string;
  };

  const movieEntries = list.entries.filter((e) => e.mediaItem.mediaType === "movie");

  // Resolve IMDb ids with bounded concurrency so a 200-item list doesn't
  // stampede TMDB. Next fetch cache (revalidate: 86400 on movieDetail)
  // makes repeat Radarr polls cheap.
  const CONCURRENCY = 8;
  const items: RadarrItem[] = [];
  let skippedNoImdb = 0;

  for (let i = 0; i < movieEntries.length; i += CONCURRENCY) {
    const chunk = movieEntries.slice(i, i + CONCURRENCY);
    const resolved = await Promise.all(
      chunk.map(async (entry) => {
        const m = entry.mediaItem;
        const imdbId = await resolveImdbId(m.tmdbId);
        if (!imdbId) return null;
        return {
          title: m.title,
          imdb_id: imdbId,
          poster_url: tmdbImage(m.posterPath, "original"),
          tmdb: String(m.tmdbId),
        } satisfies RadarrItem;
      }),
    );
    for (const item of resolved) {
      if (item) items.push(item);
      else skippedNoImdb += 1;
    }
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
