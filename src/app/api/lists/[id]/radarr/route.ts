import { NextResponse } from "next/server";
import { hashToken } from "@/lib/sync";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";

/**
 * GET /api/lists/[id]/radarr
 *
 * Passive endpoint that exposes a jrakt custom list in a Radarr-compatible
 * shape so Radarr can poll it as an import list (Settings → Lists →
 * Add List → Custom Lists). jrakt never calls Radarr — Radarr polls jrakt.
 *
 * Auth: one of the user's existing SyncTokens, supplied as either
 *   ?token=jkt_xxx    (URL query param, easiest to paste into Radarr)
 *   Authorization: Bearer jkt_xxx   (cleaner; recommended behind a proxy)
 *
 * Ownership: the resolved token's user MUST own the list — otherwise 403.
 *
 * Response format (array of objects, sorted by position):
 *   [
 *     { "title": "Movie Title",
 *       "tmdb": 550,
 *       "releaseDate": "1999-10-15",
 *       "year": 1999,
 *       "imdb": null,
 *       "poster_path": "https://image.tmdb.org/t/p/original/xxx.jpg" },
 *     ...
 *   ]
 *
 * Only mediaType === "movie" entries are included (Radarr only handles movies).
 * TV entries in mixed lists are silently skipped.
 *
 * Rate limited: 60 req/min/user (same bucket as /api/sync/*).
 *
 * Radarr consumption: Settings → Lists → Add List → Custom Lists → paste URL.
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
              releaseDate: true,
              year: true,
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

  type RadarrItem = {
    title: string;
    tmdb: number;
    releaseDate: string | null;
    year: number | null;
    imdb: string | null;
    poster_path: string | null;
  };

  const items: RadarrItem[] = [];
  for (const entry of list.entries) {
    const m = entry.mediaItem;
    // Radarr only handles movies. Silently skip TV entries.
    if (m.mediaType !== "movie") continue;
    items.push({
      title: m.title,
      tmdb: m.tmdbId,
      releaseDate: m.releaseDate ?? null,
      year: m.year ?? null,
      imdb: null, // jrakt doesn't store IMDb ids; Radarr falls back to TMDB lookup.
      poster_path: tmdbImage(m.posterPath, "original"),
    });
  }

  return NextResponse.json(items, {
    headers: {
      // Tell Radarr (and any intermediate cache) this is fresh per-request.
      "Cache-Control": "no-store",
    },
  });
}