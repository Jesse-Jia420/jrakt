import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { rateLimit } from "@/lib/sync";
import { tmdb } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/utils";
import * as anilist from "@/lib/sources/anilist";
import * as openlibrary from "@/lib/sources/openlibrary";
import * as igdb from "@/lib/sources/igdb";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1, "q_required")
    .max(200, "q_too_long"),
  limit: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 4))
    .pipe(z.number().int().min(1).max(20)),
});

type MediaKindGroup = "movie" | "tv" | "anime" | "manga" | "book" | "game";

interface ItemBase {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb";
  sourceId: string;
  title: string;
  year?: number | null;
  posterPath?: string | null;
  subtitle?: string | null;
  href: string;
}

interface Group {
  mediaType: MediaKindGroup;
  label: string;
  items: ItemBase[];
}

/**
 * GET /api/search/global?q=...&limit=...
 *
 * Cross-source search across all six media types. Each source is called
 * via `Promise.allSettled` so one failing provider cannot break the others.
 * Auth required (NextAuth session).
 */
export async function GET(req: Request) {
  const startedAt = Date.now();
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!rateLimit(`global-search:${userId}`, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    q: url.searchParams.get("q") ?? "",
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_query", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { q, limit } = parsed.data;
  const trimmed = q.trim();

  const [movieRes, tvRes, animeRes, mangaRes, bookRes, gameRes] =
    await Promise.allSettled([
      safeTmdbMulti(trimmed, "movie", limit),
      safeTmdbMulti(trimmed, "tv", limit),
      safeAniList(trimmed, "ANIME", limit),
      safeAniList(trimmed, "MANGA", limit),
      safeOpenLibrary(trimmed, limit),
      safeIgdb(trimmed, limit),
    ]);

  const groups: Group[] = [
    groupOrEmpty("movie", movieRes, limit),
    groupOrEmpty("tv", tvRes, limit),
    groupOrEmpty("anime", animeRes, limit),
    groupOrEmpty("manga", mangaRes, limit),
    groupOrEmpty("book", bookRes, limit),
    groupOrEmpty("game", gameRes, limit),
  ];

  return NextResponse.json({
    query: trimmed,
    groups,
    tookMs: Date.now() - startedAt,
  });
}

// --- Wrappers per source -----------------------------------------------------

async function safeTmdbMulti(
  q: string,
  mediaType: "movie" | "tv",
  limit: number
): Promise<ItemBase[]> {
  try {
    const res = await tmdb.search(q, 1);
    return res.results
      .filter((r) => (r.media_type ?? (r.title !== undefined ? "movie" : "tv")) === mediaType)
      .slice(0, limit)
      .map((r) => ({
        source: "tmdb" as const,
        sourceId: String(r.id),
        title: r.title ?? r.name ?? "Untitled",
        year: Number(((r.release_date ?? r.first_air_date ?? "") as string).slice(0, 4)) || null,
        posterPath: tmdbImage(r.poster_path, "w185"),
        subtitle: null,
        href: mediaType === "movie" ? `/movies/${r.id}` : `/shows/${r.id}`,
      }));
  } catch {
    return [];
  }
}

async function safeAniList(
  q: string,
  kind: "ANIME" | "MANGA",
  limit: number
): Promise<ItemBase[]> {
  try {
    const rows = await anilist.search(q, kind);
    return rows.slice(0, limit).map((m) => {
      const mediaType: MediaKindGroup = kind === "ANIME" ? "anime" : "manga";
      return {
        source: "anilist" as const,
        sourceId: String(m.id),
        title: m.title.english ?? m.title.userPreferred ?? m.title.romaji ?? "Untitled",
        year: m.startDate?.year ?? m.seasonYear ?? null,
        posterPath: m.coverImage.large ?? m.coverImage.extraLarge ?? null,
        subtitle: null,
        href: mediaType === "anime" ? `/anime/${m.id}` : `/manga/${m.id}`,
      };
    });
  } catch {
    return [];
  }
}

async function safeOpenLibrary(q: string, limit: number): Promise<ItemBase[]> {
  try {
    const docs = await openlibrary.search(q, limit);
    return docs.slice(0, limit).map((d) => {
      const sourceId = openlibrary.stripWorkPrefix(d.key);
      return {
        source: "openlibrary" as const,
        sourceId,
        title: d.title,
        year: d.first_publish_year ?? null,
        posterPath: d.cover_i != null ? openlibrary.coverUrl(d.cover_i, "M") : null,
        subtitle: d.author_name?.join(", ") ?? null,
        href: `/books/${encodeURIComponent(sourceId)}`,
      };
    });
  } catch {
    return [];
  }
}

async function safeIgdb(q: string, limit: number): Promise<ItemBase[]> {
  try {
    const rows = await igdb.search(q, limit);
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
  } catch (e) {
    // IGDBNotConfiguredError or upstream failure — empty list rather than 500.
    if (e instanceof igdb.IGDBNotConfiguredError) return [];
    return [];
  }
}

function groupOrEmpty(
  mediaType: MediaKindGroup,
  res: PromiseSettledResult<ItemBase[]>,
  limit: number
): Group {
  const items = res.status === "fulfilled" ? res.value : [];
  return {
    mediaType,
    label: mediaType,
    items: items.slice(0, limit),
  };
}