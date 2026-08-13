import Link from "next/link";
import Image from "next/image";
import { Sparkles, Star } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeStats } from "@/lib/stats";
import { getCachedRecommendations, type DiscoverItem } from "@/lib/recommend";
import { tmdb, type TmdbMovie } from "@/lib/tmdb";
import * as anilist from "@/lib/sources/anilist";
import * as igdb from "@/lib/sources/igdb";
import * as openlibrary from "@/lib/sources/openlibrary";
import {
  TrendingRow,
  detailHref,
  type TrendingCardData,
  type TrendingMediaKind,
} from "@/components/discover/trending-card";
import { enrichManyWithRatings } from "@/lib/ratings";
import { omdbConfigured } from "@/lib/omdb";
import { Button } from "@/components/ui/button";
import { tmdbImage, formatYear } from "@/lib/utils";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

const TRENDING_LIMIT = 12;

export default async function DiscoverPage() {
  const session = await auth();
  const t = await getTranslations("discover");
  if (!session?.user?.id) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="flex items-center gap-2 font-serif text-4xl">
            <Sparkles className="h-7 w-7 text-primary" />
            {t("title")}
          </h1>
          <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <h2 className="font-serif text-2xl">Sign in to see your Discover feed</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            We'll match films against the movies you've rated 8 or higher.
          </p>
          <Button asChild className="mt-6">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </div>
      </div>
    );
  }

  const userId = session.user.id;

  // Fire 6 trending feeds + personal recs + history/ratings in parallel.
  // Each per-source helper is independently try/catch'd so one upstream
  // outage can't blank the whole page (mirrors the strategy used by
  // /api/search/top).
  const [
    movieTrendRes,
    tvTrendRes,
    animeTrendRes,
    mangaTrendRes,
    bookTrendRes,
    gameTrendRes,
    itemsRes,
    history,
    ratings,
  ] = await Promise.allSettled([
    safeTrendingTmdb("movie"),
    safeTrendingTmdb("tv"),
    safeTrendingAniList("ANIME"),
    safeTrendingAniList("MANGA"),
    safeTrendingBooks(),
    safeTrendingGames(),
    getCachedRecommendations(userId, 30).catch(() => [] as DiscoverItem[]),
    prisma.watchHistory.findMany({
      where: { userId },
      select: {
        watchedAt: true,
        mediaItem: { select: { tmdbId: true, mediaType: true, title: true, genres: true, year: true, releaseDate: true } },
      },
      take: 500,
    }),
    prisma.rating.findMany({
      where: { userId },
      select: {
        score: true,
        ratedAt: true,
        mediaItem: { select: { title: true, genres: true, year: true, mediaType: true } },
      },
      take: 500,
    }),
  ]);

  const items = itemsRes.status === "fulfilled" ? itemsRes.value : [];
  const [hero, ...rest] = items;
  const hasPersonal = items.length > 0;

  // --- "By your favorite decade" (kept from before; only meaningful when
  //     we have a personal history). ---
  let decadeItems: TrendingCardData[] = [];
  let favoriteDecade: string | null = null;
  if (history.status === "fulfilled" && ratings.status === "fulfilled") {
    const stats = computeStats(history.value, ratings.value);
    favoriteDecade = stats.favoriteDecade;
    const favoriteYear = favoriteDecade
      ? Number(favoriteDecade.replace(/[^0-9]/g, ""))
      : null;
    const decadeWindow = favoriteYear
      ? { start: `${favoriteYear}-01-01`, end: `${favoriteYear + 9}-12-31` }
      : null;
    if (decadeWindow) {
      try {
        const res = await tmdb.discoverMovies({
          sort_by: "vote_average.desc",
          "vote_count.gte": 200,
          "primary_release_date.gte": decadeWindow.start,
          "primary_release_date.lte": decadeWindow.end,
          page: 1,
        });
        const watchedTmdbIds = new Set<number>();
        for (const h of history.value) {
          if (h.mediaItem.mediaType === "movie") {
            watchedTmdbIds.add(h.mediaItem.tmdbId);
          }
        }
        const seenInFeed = new Set<number>(items.map((i) => i.tmdbId));
        // Build a "base" card first, then enrich with IMDb/RT when OMDB is
      // configured. We do this in parallel for the 20 candidates — each
      // external_ids + OMDb call is short and the whole row is sub-second.
      const decadeCandidates = (res.results as TmdbMovie[])
        .filter(
          (m) =>
            !watchedTmdbIds.has(Number(m.id)) &&
            !seenInFeed.has(Number(m.id))
        )
        .slice(0, 20);
      const baseCards: TrendingCardData[] = decadeCandidates.map((m) => ({
        kind: "movie",
        sourceId: String(m.id),
        title: m.title ?? m.name ?? "Untitled",
        year: Number((m.release_date ?? m.first_air_date ?? "").slice(0, 4)) || null,
        rating: m.vote_average ?? null,
        posterUrl: tmdbImage(m.poster_path, "w342"),
        href: detailHref("movie", m.id),
        tmdbId: Number(m.id),
        mediaType: "movie" as const,
      }));
      decadeItems = omdbConfigured()
        ? ((await enrichManyWithRatings(
            baseCards.map((c) => ({
              ...c,
              tmdbId: Number(c.sourceId),
              mediaType: "movie" as const,
            })),
            baseCards.length
          )) as TrendingCardData[])
        : baseCards;
      } catch {
        // ignore — section will just show empty hint
      }
    }
  }

  const unwrap = <T,>(r: PromiseSettledResult<T>): T =>
    (r.status === "fulfilled" ? r.value : []) as T;

  return (
    <div className="space-y-12">
      <header>
        <h1 className="flex items-center gap-2 font-serif text-4xl">
          <Sparkles className="h-7 w-7 text-primary" />
          {t("title")}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {hasPersonal ? t("subtitle") : t("trending.subtitle")}
        </p>
      </header>

      {/* Personal "because you loved X" hero — only when we have loved
          movies. Otherwise the page reads as a global "trending now" feed. */}
      {hasPersonal && hero && (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">
            {t("becauseYouLoved", {
              title: hero.title.replace(/\s*\(\d{4}\)\s*$/, ""),
            })}
          </h2>
          <HeroCard item={hero} />
        </section>
      )}

      {hasPersonal && (
        <TrendingRow
          kind="movie"
          title={t("moreForYou")}
          items={
            omdbConfigured()
              ? ((await enrichManyWithRatings(
                  rest.map((i) => ({
                    kind: "movie" as TrendingMediaKind,
                    sourceId: String(i.tmdbId),
                    title: i.title,
                    year: Number((i.releaseDate ?? "").slice(0, 4)) || null,
                    rating: i.rating,
                    posterUrl: tmdbImage(i.posterPath, "w342"),
                    href: detailHref("movie", i.tmdbId),
                    tmdbId: i.tmdbId,
                    mediaType: "movie" as const,
                    imdbRating: i.imdbRating ?? null,
                    rottenTomatoes: i.rottenTomatoes ?? null,
                  })),
                  rest.length
                )) as TrendingCardData[])
              : rest.map((i) => ({
                  kind: "movie" as TrendingMediaKind,
                  sourceId: String(i.tmdbId),
                  title: i.title,
                  year: Number((i.releaseDate ?? "").slice(0, 4)) || null,
                  rating: i.rating,
                  posterUrl: tmdbImage(i.posterPath, "w342"),
                  href: detailHref("movie", i.tmdbId),
                  imdbRating: i.imdbRating ?? null,
                  rottenTomatoes: i.rottenTomatoes ?? null,
                }))
          }
        />
      )}

      {favoriteDecade && (
        <TrendingRow
          kind="movie"
          title={t("byDecade")}
          items={decadeItems}
          emptyHint={`No additional titles found in the ${favoriteDecade}.`}
        />
      )}

      {/* Trending now — all 6 media kinds, each independently resilient. */}
      <section className="space-y-8">
        <header className="space-y-1">
          <h2 className="font-serif text-3xl">{t("trending.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("trending.subtitle")}</p>
        </header>

        <TrendingRow
          kind="movie"
          title={t("trending.movie")}
          items={unwrap(movieTrendRes)}
          emptyHint={t("trending.empty")}
        />
        <TrendingRow
          kind="tv"
          title={t("trending.tv")}
          items={unwrap(tvTrendRes)}
          emptyHint={t("trending.empty")}
        />
        <TrendingRow
          kind="anime"
          title={t("trending.anime")}
          items={unwrap(animeTrendRes)}
          emptyHint={t("trending.empty")}
        />
        <TrendingRow
          kind="manga"
          title={t("trending.manga")}
          items={unwrap(mangaTrendRes)}
          emptyHint={t("trending.empty")}
        />
        <TrendingRow
          kind="book"
          title={t("trending.book")}
          items={unwrap(bookTrendRes)}
          emptyHint={t("trending.bookEmpty")}
        />
        <TrendingRow
          kind="game"
          title={t("trending.game")}
          items={unwrap(gameTrendRes)}
          emptyHint={t("trending.empty")}
        />
      </section>
    </div>
  );
}

function HeroCard({ item }: { item: DiscoverItem }) {
  const poster = tmdbImage(item.posterPath, "w500");
  return (
    <div className="grid gap-6 overflow-hidden rounded-lg border border-border bg-card md:grid-cols-[260px_1fr]">
      <div className="poster-aspect relative bg-ink-800 md:min-h-[260px]">
        {poster ? (
          <Image
            src={poster}
            alt={item.title}
            fill
            sizes="(max-width: 768px) 100vw, 260px"
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {item.title}
          </div>
        )}
      </div>
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
            <Sparkles className="h-3 w-3" />
            {item.matchScore}% match
          </span>
          {item.rating > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink-800 px-2.5 py-0.5 text-xs text-muted-foreground">
              <Star className="h-3 w-3 fill-accent text-accent" />
              {item.rating.toFixed(1)}
            </span>
          )}
        </div>
        <h3 className="font-serif text-2xl leading-tight">
          <Link href={`/movies/${item.tmdbId}`} className="hover:text-primary">
            {item.title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">{formatYear(item.releaseDate)}</p>
        {item.reasons.length > 0 && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {item.reasons.map((r, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1 w-1 flex-none rounded-full bg-primary" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="pt-2">
          <Button asChild>
            <Link href={`/movies/${item.tmdbId}`}>See details</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

// --- Per-source trending wrappers -------------------------------------------
// Each returns up to TRENDING_LIMIT cards. Never throws — upstream errors
// surface as an empty array so the discover page still renders.

async function safeTrendingTmdb(
  kind: "movie" | "tv"
): Promise<TrendingCardData[]> {
  try {
    const res =
      kind === "movie"
        ? await tmdb.trendingMovies("week")
        : await tmdb.trendingTv("week");
    const items = (res.results as TmdbMovie[]).slice(0, TRENDING_LIMIT);

    // When OMDB is configured, enrich each movie/TV row with IMDb +
    // Rotten Tomatoes ratings. We fetch TMDB external_ids (to get the
    // imdb_id) and OMDb ratings in parallel per item. Failures silently
    // fall through to a TMDB-only card.
    if (!omdbConfigured()) {
      return items.map((m) => ({
        kind,
        sourceId: String(m.id),
        title: m.title ?? m.name ?? "Untitled",
        year:
          Number(
            ((m.release_date ?? m.first_air_date ?? "") as string).slice(0, 4)
          ) || null,
        rating: m.vote_average ?? null,
        posterUrl: tmdbImage(m.poster_path, "w342"),
        href: detailHref(kind, m.id),
      }));
    }

    const baseCards = items.map((m) => ({
      kind,
      sourceId: String(m.id),
      title: m.title ?? m.name ?? "Untitled",
      year:
        Number(
          ((m.release_date ?? m.first_air_date ?? "") as string).slice(0, 4)
        ) || null,
      rating: m.vote_average ?? null,
      posterUrl: tmdbImage(m.poster_path, "w342"),
      href: detailHref(kind, m.id),
      tmdbId: Number(m.id),
      mediaType: kind as "movie" | "tv",
    }));
    return (await enrichManyWithRatings(
      baseCards,
      baseCards.length
    )) as TrendingCardData[];
  } catch {
    return [];
  }
}

async function safeTrendingAniList(
  kind: "ANIME" | "MANGA"
): Promise<TrendingCardData[]> {
  try {
    const rows = await anilist.trending(kind, 1);
    const mediaKind: TrendingMediaKind = kind === "ANIME" ? "anime" : "manga";
    return rows
      .slice(0, TRENDING_LIMIT)
      .map((m) => ({
        kind: mediaKind,
        sourceId: String(m.id),
        title:
          m.title.english ?? m.title.userPreferred ?? m.title.romaji ?? "Untitled",
        year: m.startDate?.year ?? m.seasonYear ?? null,
        rating: m.averageScore != null ? m.averageScore / 10 : null,
        posterUrl: m.coverImage.large ?? m.coverImage.extraLarge ?? null,
        href: detailHref(mediaKind, m.id),
      }));
  } catch {
    return [];
  }
}

async function safeTrendingBooks(): Promise<TrendingCardData[]> {
  try {
    const docs = await openlibrary.trending(TRENDING_LIMIT);
    return docs.slice(0, TRENDING_LIMIT).map((d) => {
      const id = openlibrary.stripWorkPrefix(d.key);
      return {
        kind: "book",
        sourceId: id,
        title: d.title,
        year: d.first_publish_year ?? null,
        rating: null,
        posterUrl:
          d.cover_i != null ? openlibrary.coverUrl(d.cover_i, "M") : null,
        href: detailHref("book", encodeURIComponent(id)),
      };
    });
  } catch {
    return [];
  }
}

async function safeTrendingGames(): Promise<TrendingCardData[]> {
  try {
    const rows = await igdb.trending(TRENDING_LIMIT);
    return rows
      .slice(0, TRENDING_LIMIT)
      .map((g) => ({
        kind: "game",
        sourceId: String(g.id),
        title: g.name,
        year: g.first_release_date
          ? new Date(g.first_release_date * 1000).getUTCFullYear()
          : null,
        rating: g.total_rating != null ? g.total_rating / 10 : null,
        posterUrl: igdb.imageUrl(g.cover?.url, "t_cover_big") ?? null,
        href: detailHref("game", g.id),
      }));
  } catch {
    return [];
  }
}