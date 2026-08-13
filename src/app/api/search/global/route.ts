import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { rateLimit } from "@/lib/sync";
import { tmdb } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/utils";
import * as anilist from "@/lib/sources/anilist";
import * as openlibrary from "@/lib/sources/openlibrary";
import * as igdb from "@/lib/sources/igdb";
import {
  upsertTmdbPersonShallow,
  upsertAniListStaff,
  upsertOpenLibraryAuthor,
} from "@/lib/person-cache";
import { schedulePrewarm } from "@/lib/prewarm";
import { enrichManyWithRatings } from "@/lib/ratings";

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

type MediaKindGroup =
  | "movie"
  | "tv"
  | "anime"
  | "manga"
  | "book"
  | "game"
  | "music";

interface ItemBase {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb" | "itunes";
  sourceId: string;
  title: string;
  year?: number | null;
  posterPath?: string | null;
  subtitle?: string | null;
  href: string;
  /**
   * Optional circular avatar path — only set on author/person rows. When
   * present, the search UI renders a round avatar instead of a poster.
   */
  avatarPath?: string | null;
  /** Optional secondary line under the title — e.g. "Director · 12 films". */
  detail?: string | null;
  /**
   * TMDB 0-10 community score (movie/tv only). Read from the local DB at
   * response time so it's free (no extra TMDB calls).
   */
  tmdbRating?: number | null;
  /**
   * IMDb rating string ("8.8") — movie/tv only, fetched via OMDb for the
   * top-N most visible items per group. OMDB free tier is 1000/day; see
   * the search quota note in lib/ratings.ts.
   */
  imdbRating?: string | null;
  /**
   * Rotten Tomatoes string ("92%") — movie/tv only, same OMDb path as
   * `imdbRating`.
   */
  rottenTomatoes?: string | null;
}

interface Group {
  mediaType: MediaKindGroup | "person";
  label: string;
  items: ItemBase[];
}

/**
 * GET /api/search/global?q=...&limit=...
 *
 * Cross-source search across all media types. Each source is called via
 * `Promise.allSettled` so one failing provider cannot break the others.
 * Supports queries beyond titles: person names, TMDB IDs, ISBNs, authors,
 * singers (via iTunes artist search).
 *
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
  const isbnCandidate = trimmed.replace(/[^0-9Xx]/g, "");
  const isISBN = /^\d{10}$|^\d{13}$/.test(isbnCandidate);
  const tmdbIdMatch = trimmed.match(/^tmdb:(\d+)$/i);
  const imdbIdMatch = trimmed.match(/^tt(\d+)$/i);
  const tmdbId = tmdbIdMatch ? Number(tmdbIdMatch[1]) : null;
  const skipPersonLookup = isISBN || tmdbId != null || imdbIdMatch != null;

  // ---- Fans out across all providers ----------------------------------------

  const moviePromise = (async (): Promise<ItemBase[]> => {
    if (isISBN) return [];
    if (tmdbId != null) return safeTmdbById(tmdbId, "movie", limit);
    if (imdbIdMatch) return safeTmdbByExternalId(imdbIdMatch[1], "movie", limit);
    return safeTmdbMulti(trimmed, "movie", limit);
  })();

  const tvPromise = (async (): Promise<ItemBase[]> => {
    if (isISBN) return [];
    if (tmdbId != null) return safeTmdbById(tmdbId, "tv", limit);
    if (imdbIdMatch) return safeTmdbByExternalId(imdbIdMatch[1], "tv", limit);
    return safeTmdbMulti(trimmed, "tv", limit);
  })();

  const animePromise = (async (): Promise<ItemBase[]> => {
    if (isISBN) return [];
    return safeAniList(trimmed, "ANIME", limit);
  })();
  const mangaPromise = (async (): Promise<ItemBase[]> => {
    if (isISBN) return [];
    return safeAniList(trimmed, "MANGA", limit);
  })();

  const bookPromise = (async (): Promise<ItemBase[]> => {
    if (isISBN) {
      const doc = await safeIsbnLookup(isbnCandidate);
      return doc ? [doc] : [];
    }
    return safeOpenLibrary(trimmed, limit);
  })();

  const gamePromise = (async (): Promise<ItemBase[]> => {
    if (isISBN) return [];
    return safeIgdb(trimmed, limit);
  })();

  const [
    movieRes,
    tvRes,
    animeRes,
    mangaRes,
    bookRes,
    gameRes,
    bookAuthorRes,
    anilistStaffRes,
    igdbPeopleRes,
    tmdbPeopleRes,
  ] = await Promise.allSettled([
    moviePromise,
    tvPromise,
    animePromise,
    mangaPromise,
    bookPromise,
    gamePromise,
    isISBN ? Promise.resolve<ItemBase[]>([]) : safeOpenLibraryAuthor(trimmed, limit),
    skipPersonLookup ? Promise.resolve<{ anime: ItemBase[]; manga: ItemBase[] }>({ anime: [], manga: [] }) : safeAniListStaff(trimmed, limit),
    skipPersonLookup ? Promise.resolve<Array<{ id: number; name: string }>>([]) : safeIgdbPeople(trimmed, 3),
    skipPersonLookup ? Promise.resolve<Array<{ id: number; name: string }>>([]) : safeTmdbPersonSearch(trimmed, 3),
  ]);

  // ---- People (top-level group) ---------------------------------------------
  // The 4 person sources are fanned out into a separate "people" group that
  // sits at the top of the search page. We re-fetch the TMDB person detail
  // for the few visible items to pick up `profile_path` and the right
  // `known_for_department` (TMDB's search endpoint returns coarse data).
  const tmdbPeople =
    tmdbPeopleRes.status === "fulfilled" ? tmdbPeopleRes.value : [];
  const anilistStaff =
    anilistStaffRes.status === "fulfilled" ? anilistStaffRes.value : null;
  const igdbPeople =
    igdbPeopleRes.status === "fulfilled" ? igdbPeopleRes.value : [];
  const bookAuthors = dedupe(
    bookRes.status === "fulfilled" ? bookRes.value : [],
    limit
  )
    .map((b) => b.subtitle?.split(",")[0]?.trim())
    .filter((name): name is string => !!name);
  const openLibAuthors = dedupe(
    bookAuthorRes.status === "fulfilled" ? bookAuthorRes.value : [],
    limit
  )
    .map((b) => b.subtitle?.split(",")[0]?.trim())
    .filter((name): name is string => !!name);
  const peopleItems: ItemBase[] = await mergePeople(
    tmdbPeople,
    anilistStaff,
    igdbPeople,
    [...new Set([...bookAuthors, ...openLibAuthors])],
    12
  );

  // Fire-and-forget: persist the people we surfaced so the next search
  // hit (or the user clicking into /people/[id]) has a local row to
  // pull from instead of going back to TMDB. We don't await — the search
  // response should never block on cache writes.
  void persistSearchPeople(tmdbPeople, anilistStaff, openLibAuthors);

  // ---- Stitch person-derived results into movie/tv groups -------------------
  const movieItems = await mergeWithTmdbPerson(
    movieRes.status === "fulfilled" ? movieRes.value : [],
    tmdbPeopleRes.status === "fulfilled" ? tmdbPeopleRes.value : null,
    "movie",
    limit
  );
  const tvItems = await mergeWithTmdbPerson(
    tvRes.status === "fulfilled" ? tvRes.value : [],
    tmdbPeopleRes.status === "fulfilled" ? tmdbPeopleRes.value : null,
    "tv",
    limit
  );

  const bookItems = dedupe(
    [
      ...(bookRes.status === "fulfilled" ? bookRes.value : []),
      ...(bookAuthorRes.status === "fulfilled" ? bookAuthorRes.value : []),
    ],
    limit
  );

  const animeMerged = dedupe(
    [
      ...(animeRes.status === "fulfilled" ? animeRes.value : []),
      ...(anilistStaff?.anime ?? []),
    ],
    limit
  );
  const mangaMerged = dedupe(
    [
      ...(mangaRes.status === "fulfilled" ? mangaRes.value : []),
      ...(anilistStaff?.manga ?? []),
    ],
    limit
  );

  // IGDB person match → use the person name to do a second game search;
  // since `igdb.searchPeople` doesn't surface their games directly, we
  // re-run a `search(query)` against the person's name as a soft attribution.
  const igdbPeopleItems =
    igdbPeopleRes.status === "fulfilled" ? igdbPeopleRes.value : null;
  let gameMerged: ItemBase[] =
    gameRes.status === "fulfilled" ? gameRes.value : [];
  if (igdbPeopleItems && igdbPeopleItems.length > 0) {
    const names = igdbPeopleItems.map((p) => p.name).join(" ");
    const more = await safeIgdb(names, limit);
    gameMerged = dedupe(
      [
        ...gameMerged,
        ...more.map((g) => ({ ...g, subtitle: igdbPeopleItems[0].name })),
      ],
      limit
    );
  }

  // ---- Music: iTunes artist search as a fallback when no other source hits --
  const otherHits =
    movieItems.length +
    tvItems.length +
    animeMerged.length +
    mangaMerged.length +
    bookItems.length +
    gameMerged.length;
  const looksLikePersonName = !isISBN && !/\d/.test(trimmed) && trimmed.length > 1;
  let musicItems: ItemBase[] = [];
  if (otherHits === 0 && !looksLikePersonName) {
    musicItems = await safeItunesArtists(trimmed, limit);
  }

  const groups: Group[] = [
    ...(peopleItems.length > 0 ? [{ mediaType: "person" as const, label: "person", items: peopleItems }] : []),
    groupOrEmpty("movie", movieItems, limit),
    groupOrEmpty("tv", tvItems, limit),
    groupOrEmpty("anime", animeMerged, limit),
    groupOrEmpty("manga", mangaMerged, limit),
    groupOrEmpty("book", bookItems, limit),
    groupOrEmpty("game", gameMerged, limit),
    groupOrEmpty("music", musicItems, limit),
  ];

  // Pull TMDB community scores from the local cache for every movie/tv
  // row we surfaced, then enrich the top 12 per group with IMDb + RT
  // via OMDb. The local lookup is a single indexed SELECT; the OMDb
  // calls are bounded (≤12 per group, cached 7d) so we stay well under
  // the 1000/day quota even with aggressive searching.
  await Promise.all(
    groups
      .filter((g): g is Group & { mediaType: "movie" | "tv" } => g.mediaType === "movie" || g.mediaType === "tv")
      .map(async (g) => {
        try {
          const ids = g.items
            .map((it) => Number(it.sourceId))
            .filter((n) => Number.isFinite(n) && n > 0);
          if (ids.length === 0) return;
          const { prisma } = await import("@/lib/db");
          const cached = await prisma.mediaItem.findMany({
            where: { tmdbId: { in: ids }, mediaType: g.mediaType },
            select: { tmdbId: true, rating: true },
          });
          const byTmdb = new Map(cached.map((r) => [r.tmdbId, r.rating ?? null]));
          g.items.forEach((it) => {
            const id = Number(it.sourceId);
            if (Number.isFinite(id) && id > 0) {
              it.tmdbRating = byTmdb.get(id) ?? null;
            }
          });
          // OMDb IMDb + RT for the first 12 visible items only.
          const topSlice = g.items.slice(0, 12);
          const enrichedInput: { tmdbId: number; mediaType: "movie" | "tv" }[] = [];
          for (const it of topSlice) {
            const id = Number(it.sourceId);
            if (Number.isFinite(id) && id > 0) {
              enrichedInput.push({ tmdbId: id, mediaType: g.mediaType });
            }
          }
          const enriched = (await enrichManyWithRatings(enrichedInput)) as Array<{
            tmdbId: number;
            mediaType: "movie" | "tv";
            imdbRating: string | null;
            rottenTomatoes: string | null;
          }>;
          enriched.forEach((row, i) => {
            topSlice[i].imdbRating = row.imdbRating ?? null;
            topSlice[i].rottenTomatoes = row.rottenTomatoes ?? null;
          });
        } catch {
          /* best-effort enrichment; never break the search */
        }
      })
  );

  // Prewarm: cache the surfaced media items (and their credits) so the
  // detail page renders from the local DB on the first click. Best-effort,
  // deduped, bounded concurrency.
  schedulePrewarm(buildSearchPrewarm(groups), { concurrency: 4 });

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

/** Lookup a TMDB item directly by numeric id. */
async function safeTmdbById(
  id: number,
  mediaType: "movie" | "tv",
  limit: number
): Promise<ItemBase[]> {
  try {
    const detail = mediaType === "movie" ? await tmdb.movieDetail(id) : await tmdb.tvDetail(id);
    const title = detail.title ?? detail.name ?? "Untitled";
    return [
      {
        source: "tmdb" as const,
        sourceId: String(detail.id),
        title,
        year: Number(((detail.release_date ?? detail.first_air_date ?? "") as string).slice(0, 4)) || null,
        posterPath: tmdbImage(detail.poster_path, "w185"),
        subtitle: null,
        href: mediaType === "movie" ? `/movies/${detail.id}` : `/shows/${detail.id}`,
      },
    ].slice(0, limit);
  } catch {
    return [];
  }
}

/**
 * Resolve an IMDb `ttXXXXXXX` id to a TMDB item via TMDB's `find` endpoint.
 * Falls back to an empty array on failure.
 */
async function safeTmdbByExternalId(
  imdbId: string,
  mediaType: "movie" | "tv",
  limit: number
): Promise<ItemBase[]> {
  try {
    const json = (await tmdb.findByExternalId(imdbId, mediaType)) as {
      movie_results?: Array<{ id: number; title?: string; name?: string; release_date?: string; first_air_date?: string; poster_path: string | null }>;
      tv_results?: Array<{ id: number; title?: string; name?: string; release_date?: string; first_air_date?: string; poster_path: string | null }>;
    } | null;
    if (!json) return [];
    const rows =
      mediaType === "movie" ? json.movie_results ?? [] : json.tv_results ?? [];
    return rows.slice(0, limit).map((r) => ({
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

async function safeTmdbPersonSearch(
  q: string,
  limit: number
): Promise<Array<{ id: number; name: string; known_for_department?: string; profile_path?: string | null }>> {
  try {
    const res = await tmdb.searchPerson(q, 1);
    return res.results
      .slice(0, Math.max(1, Math.min(8, limit)))
      .map((p) => ({
        id: p.id,
        name: p.name,
        known_for_department: p.known_for_department,
        profile_path: p.profile_path ?? null,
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

/**
 * AniList staff search → derive anime/manga items from `staffMedia.edges`.
 * Always sets the person's name as the subtitle so users can see why a hit
 * was returned. Titles are resolved via `anilist.detail` only for the few
 * visible ids so we don't fan out into dozens of detail queries.
 */
async function safeAniListStaff(
  q: string,
  limit: number
): Promise<{ anime: ItemBase[]; manga: ItemBase[] }> {
  try {
    const staff = await anilist.searchStaff(q, 3);
    if (staff.length === 0) return { anime: [], manga: [] };
    const animeIds = new Map<number, string>(); // anilistId -> staffName
    const mangaIds = new Map<number, string>();
    for (const s of staff) {
      for (const edge of s.staffMedia.edges ?? []) {
        const node = edge.node;
        if (node.type === "ANIME") animeIds.set(node.id, s.name.full);
        else if (node.type === "MANGA") mangaIds.set(node.id, s.name.full);
      }
    }
    const resolve = async (
      kind: "ANIME" | "MANGA",
      id: number,
      subtitle: string
    ): Promise<ItemBase | null> => {
      try {
        const detail = await anilist.detail(id, kind);
        const title =
          detail.title.english ?? detail.title.userPreferred ?? detail.title.romaji ?? "Untitled";
        return {
          source: "anilist" as const,
          sourceId: String(id),
          title,
          year: detail.startDate?.year ?? detail.seasonYear ?? null,
          posterPath: detail.coverImage.large ?? detail.coverImage.extraLarge ?? null,
          subtitle,
          href: kind === "ANIME" ? `/anime/${id}` : `/manga/${id}`,
        };
      } catch {
        return null;
      }
    };
    const animeEntries = Array.from(animeIds.entries()).slice(0, limit);
    const mangaEntries = Array.from(mangaIds.entries()).slice(0, limit);
    const [anime, manga] = await Promise.all([
      Promise.all(animeEntries.map(([id, name]) => resolve("ANIME", id, name))),
      Promise.all(mangaEntries.map(([id, name]) => resolve("MANGA", id, name))),
    ]);
    return {
      anime: anime.filter((x): x is ItemBase => !!x),
      manga: manga.filter((x): x is ItemBase => !!x),
    };
  } catch {
    return { anime: [], manga: [] };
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

async function safeOpenLibraryAuthor(q: string, limit: number): Promise<ItemBase[]> {
  try {
    const docs = await openlibrary.authorSearch(q, limit);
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

async function safeIsbnLookup(isbn: string): Promise<ItemBase | null> {
  try {
    const doc = await openlibrary.byISBN(isbn);
    if (!doc) return null;
    const sourceId = openlibrary.stripWorkPrefix(doc.key);
    return {
      source: "openlibrary" as const,
      sourceId,
      title: doc.title,
      year: doc.first_publish_year ?? null,
      posterPath: doc.cover_i != null ? openlibrary.coverUrl(doc.cover_i, "M") : null,
      subtitle: doc.author_name?.join(", ") ?? null,
      href: `/books/${encodeURIComponent(sourceId)}`,
    };
  } catch {
    return null;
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
    if (e instanceof igdb.IGDBNotConfiguredError) return [];
    return [];
  }
}

async function safeIgdbPeople(
  q: string,
  limit: number
): Promise<Array<{ id: number; name: string }>> {
  try {
    const res = await igdb.searchPeople(q, limit);
    return res.slice(0, limit).map((p) => ({ id: p.id, name: p.name }));
  } catch {
    return [];
  }
}

/**
 * Fan out the 4 person/author sources into a single deduped list of
 * circular-avatar items. TMDB people come first because they're the most
 * complete (name + department + profile_path + a stable `/people/tmdb/:id`
 * route). AniList staff and OpenLibrary authors come next; IGDB people are
 * noisy so we cap at 3.
 *
 * Each item uses `avatarPath` (not `posterPath`) so the search UI knows
 * to render a round avatar instead of a poster card.
 */
async function mergePeople(
  tmdbPeople: Array<{ id: number; name: string; known_for_department?: string; profile_path?: string | null }>,
  anilistStaff: { anime: ItemBase[]; manga: ItemBase[] } | null,
  igdbPeople: Array<{ id: number; name: string }>,
  openLibraryAuthorNames: string[],
  limit: number
): Promise<ItemBase[]> {
  const items: ItemBase[] = [];
  const seen = new Set<string>();

  // 1) TMDB people — most complete data.
  for (const p of tmdbPeople) {
    const key = `tmdb:${p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      source: "tmdb",
      sourceId: String(p.id),
      title: p.name,
      year: null,
      posterPath: null,
      avatarPath: tmdbImage(p.profile_path, "h632"),
      subtitle: null,
      detail: p.known_for_department ?? null,
      href: `/people/tmdb/${p.id}`,
    });
  }

  // 2) AniList staff — grab the unique staff names from the anime/manga
  //    we already resolved. We only need their name + a flag; AniList
  //    staff ids aren't surfaced in the search response so we link to a
  //    dedicated AniList staff search page.
  const anilistNames = new Set<string>();
  if (anilistStaff) {
    for (const m of [...anilistStaff.anime, ...anilistStaff.manga]) {
      if (m.subtitle) anilistNames.add(m.subtitle);
    }
  }
  for (const name of anilistNames) {
    const key = `anilist:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      source: "anilist",
      sourceId: name,
      title: name,
      year: null,
      posterPath: null,
      avatarPath: null,
      subtitle: null,
      detail: "AniList",
      href: `https://anilist.co/staff/${encodeURIComponent(name)}`,
    });
  }

  // 3) OpenLibrary authors — we only got names (no author key in the
  //    book search result), so we link to OpenLibrary's search-by-author
  //    page. The user can pick from there.
  for (const name of openLibraryAuthorNames) {
    const key = `openlibrary:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      source: "openlibrary",
      sourceId: name,
      title: name,
      year: null,
      posterPath: null,
      avatarPath: null,
      subtitle: null,
      detail: "OpenLibrary",
      href: `https://openlibrary.org/search/authors?q=${encodeURIComponent(name)}`,
    });
  }

  // 4) IGDB people — capped at 3.
  for (const p of igdbPeople) {
    const key = `igdb:${p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      source: "igdb",
      sourceId: String(p.id),
      title: p.name,
      year: null,
      posterPath: null,
      avatarPath: null,
      subtitle: null,
      detail: "IGDB",
      href: `/people/igdb/${p.id}`,
    });
    if (items.filter((i) => i.source === "igdb").length >= 3) break;
  }

  return items.slice(0, limit);
}

/**
 * iTunes Search API artist lookup. Free, no key required. Returns up to
 * `limit` music-artist entries with a "Coming soon" subtitle to set
 * expectations until jrakt wires up music tracking.
 */
async function safeItunesArtists(q: string, limit: number): Promise<ItemBase[]> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=musicArtist&limit=${limit}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "jrakt/2.0 (https://jrakt.local)" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{ artistId: number; artistName: string; artistLinkUrl?: string }>;
    };
    return (json.results ?? []).map((a) => ({
      source: "itunes" as const,
      sourceId: String(a.artistId),
      title: a.artistName,
      year: null,
      posterPath: null,
      subtitle: "Coming soon — music tracking not yet wired",
      href:
        a.artistLinkUrl ??
        `https://music.apple.com/search?term=${encodeURIComponent(a.artistName)}`,
    }));
  } catch {
    return [];
  }
}

// --- Helpers -----------------------------------------------------------------

function groupOrEmpty(
  mediaType: MediaKindGroup,
  items: ItemBase[],
  limit: number
): Group {
  return {
    mediaType,
    label: mediaType,
    items: items.slice(0, limit),
  };
}

/**
 * Walk the assembled search groups and convert each surfaced item into
 * a `PrewarmItem` for the cache layer. Music items (iTunes) are skipped
 * because we don't track music yet. People are skipped here — they're
 * persisted by `persistSearchPeople` above.
 */
function buildSearchPrewarm(
  groups: Group[]
): { source: "tmdb" | "anilist" | "openlibrary" | "igdb"; sourceId: string; kind: "movie" | "tv" | "anime" | "manga" | "book" | "game" }[] {
  const out: {
    source: "tmdb" | "anilist" | "openlibrary" | "igdb";
    sourceId: string;
    kind: "movie" | "tv" | "anime" | "manga" | "book" | "game";
  }[] = [];
  for (const g of groups) {
    if (g.mediaType === "person" || g.mediaType === "music") continue;
    for (const it of g.items) {
      if (it.source === "itunes") continue;
      if (it.source === "tmdb") {
        if (g.mediaType === "movie") {
          out.push({ source: "tmdb", sourceId: it.sourceId, kind: "movie" });
        } else if (g.mediaType === "tv") {
          out.push({ source: "tmdb", sourceId: it.sourceId, kind: "tv" });
        }
      } else if (it.source === "anilist") {
        if (g.mediaType === "anime") {
          out.push({ source: "anilist", sourceId: it.sourceId, kind: "anime" });
        } else if (g.mediaType === "manga") {
          out.push({ source: "anilist", sourceId: it.sourceId, kind: "manga" });
        }
      } else if (it.source === "openlibrary" && g.mediaType === "book") {
        out.push({ source: "openlibrary", sourceId: it.sourceId, kind: "book" });
      } else if (it.source === "igdb" && g.mediaType === "game") {
        out.push({ source: "igdb", sourceId: it.sourceId, kind: "game" });
      }
    }
  }
  return out;
}

function dedupe(items: ItemBase[], limit: number): ItemBase[] {
  const seen = new Set<string>();
  const out: ItemBase[] = [];
  for (const it of items) {
    const k = `${it.source}:${it.sourceId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * For each TMDB person match, fetch that person's credits and merge a few
 * representative titles into the matching media-type group, using the
 * person's name as the subtitle so the user can see why a hit surfaced.
 *
 * Credits fetches are bounded-parallel (concurrency ~5) so a 3-person
 * search doesn't serialize three round-trips.
 */
async function mergeWithTmdbPerson(
  baseItems: ItemBase[],
  people: Array<{ id: number; name: string }> | null,
  mediaType: "movie" | "tv",
  limit: number
): Promise<ItemBase[]> {
  if (!people || people.length === 0) return baseItems;
  const CONCURRENCY = 5;
  const extras: ItemBase[] = [];
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(CONCURRENCY, people.length) },
    async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= people.length) return;
        const p = people[idx];
        try {
          const credits =
            mediaType === "movie"
              ? await tmdb.personMovieCredits(p.id)
              : await tmdb.personTvCredits(p.id);
          const pool = [...(credits.cast ?? []), ...(credits.crew ?? [])];
          // Sort by popularity desc, then dedupe by id.
          const ranked = pool
            .filter((c) => c && c.id != null)
            .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
          const seen = new Set<number>();
          const picked = [];
          for (const c of ranked) {
            if (seen.has(c.id)) continue;
            seen.add(c.id);
            picked.push(c);
            if (picked.length >= 2) break;
          }
          for (const c of picked) {
            const title = c.title ?? c.name ?? "Untitled";
            const year =
              Number(((c.release_date ?? c.first_air_date ?? "") as string).slice(0, 4)) ||
              null;
            extras.push({
              source: "tmdb" as const,
              sourceId: String(c.id),
              title,
              year,
              posterPath: tmdbImage(c.poster_path, "w185"),
              subtitle: p.name,
              href: mediaType === "movie" ? `/movies/${c.id}` : `/shows/${c.id}`,
            });
          }
        } catch {
          /* ignore a single person lookup failure */
        }
      }
    }
  );
  await Promise.all(runners);
  return dedupe([...baseItems, ...extras], limit);
}

/**
 * Fire-and-forget cache writes for the people that surfaced in this
 * search round. Each source has its own shallow-upsert helper that
 * avoids any per-person bio fetch — full bios are only fetched when the
 * user opens the dedicated /people/[id] page.
 *
 * All errors are swallowed: a failed cache write should never surface
 * to the user as a search failure.
 */
async function persistSearchPeople(
  tmdbPeople: Array<{ id: number; name: string; known_for_department?: string; profile_path?: string | null }>,
  anilistStaff: { anime: ItemBase[]; manga: ItemBase[] } | null,
  openLibraryAuthorNames: string[]
): Promise<void> {
  try {
    const tmdbRows = tmdbPeople.slice(0, 12).map((p) => ({
      id: p.id,
      name: p.name,
      known_for_department: p.known_for_department,
      profile_path: p.profile_path ?? null,
    }));
    if (tmdbRows.length > 0) {
      await upsertTmdbPersonShallow(tmdbRows);
    }

    // AniList staff: derive names from the anime/manga results.
    if (anilistStaff) {
      const names = new Set<string>();
      for (const m of [...anilistStaff.anime, ...anilistStaff.manga]) {
        if (m.subtitle) names.add(m.subtitle);
      }
      if (names.size > 0) {
        await upsertAniListStaff(
          Array.from(names).slice(0, 12).map((name) => ({
            id: 0,
            name: { full: name },
          }))
        );
      }
    }

    // OpenLibrary authors: we only have names. Hash the name as the
    // sourceId so each unique author becomes its own Person row.
    for (const name of openLibraryAuthorNames.slice(0, 8)) {
      await upsertOpenLibraryAuthor(`name:${name.toLowerCase()}`, name);
    }
  } catch {
    /* swallowed: cache writes are best-effort */
  }
}
