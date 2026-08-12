import { tmdb } from "@/lib/tmdb";
import { PosterRow, PosterCard, type PosterCardData } from "@/components/poster/poster-card";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { defaultListMembershipSet } from "@/lib/default-lists";
import { getTranslations } from "next-intl/server";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { FilterPill } from "@/components/library/filter-pill";
import { TrendingRow } from "@/components/library/trending-row";
import Link from "next/link";
import { schedulePrewarm } from "@/lib/prewarm";
import { excludeInProgressStatus } from "@/lib/status";

export const revalidate = 3600;

async function loadPersonalStatus(userId: string | undefined, items: { tmdbId: number; mediaType: "movie" | "tv" }[]) {
  if (!userId) return new Map<string, { inWatchlist: boolean; watched: boolean }>();
  const localItems = await prisma.mediaItem.findMany({
    where: {
      OR: items.map((i) => ({ tmdbId: i.tmdbId, mediaType: i.mediaType })),
    },
    select: { id: true, tmdbId: true, mediaType: true },
  });
  if (!localItems.length) return new Map();
  const localIds = localItems.map((m) => m.id);
  const [wlIds, hist] = await Promise.all([
    defaultListMembershipSet({ userId, kind: "movie", mediaItemIds: localIds }),
    prisma.watchHistory.findMany({
      where: {
        userId,
        mediaItemId: { in: localIds },
        status: excludeInProgressStatus(),
      },
      select: { mediaItemId: true },
    }),
  ]);
  const histSet = new Set(hist.map((h) => h.mediaItemId));
  const out = new Map<string, { inWatchlist: boolean; watched: boolean }>();
  for (const m of localItems) {
    out.set(`${m.tmdbId}-${m.mediaType}`, {
      inWatchlist: wlIds.has(m.id),
      watched: histSet.has(m.id),
    });
  }
  return out;
}

export default async function MoviesBrowseView({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  const session = await auth();
  const t = await getTranslations("movies");
  const tLib = await getTranslations("library");
  const query = searchParams?.q?.trim() ?? "";
  const [popular, top, upcoming, classics, trending] = await Promise.all([
    tmdb.popularMovies(1).catch(() => ({ results: [] } as any)),
    tmdb.topRatedMovies(1).catch(() => ({ results: [] } as any)),
    tmdb.upcomingMovies(1).catch(() => ({ results: [] } as any)),
    // "Classics" = oldest top-rated films sorted by year
    tmdb
      .discoverMovies({
        sort_by: "vote_average.desc",
        "vote_count.gte": 500,
        "primary_release_date.lte": "1989-12-31",
        page: 1,
      })
      .catch(() => ({ results: [] } as any)),
    tmdb.trendingMovies("week").catch(() => ({ results: [] } as any)),
  ]);

  const popularItems: PosterCardData[] = popular.results.map((m: any) => ({
    tmdbId: m.id,
    mediaType: "movie",
    title: m.title ?? m.name,
    posterPath: m.poster_path,
    releaseDate: m.release_date ?? m.first_air_date,
    rating: m.vote_average,
  }));

  const topItems: PosterCardData[] = top.results.map((m: any) => ({
    tmdbId: m.id,
    mediaType: "movie",
    title: m.title ?? m.name,
    posterPath: m.poster_path,
    releaseDate: m.release_date ?? m.first_air_date,
    rating: m.vote_average,
  }));

  const upcomingItems: PosterCardData[] = upcoming.results.map((m: any) => ({
    tmdbId: m.id,
    mediaType: "movie",
    title: m.title ?? m.name,
    posterPath: m.poster_path,
    releaseDate: m.release_date ?? m.first_air_date,
  }));

  const classicsRaw = classics.results
    .slice()
    .sort((a: any, b: any) => (a.release_date ?? "").localeCompare(b.release_date ?? ""));
  const classicsItems: PosterCardData[] = classicsRaw.map((m: any) => ({
    tmdbId: m.id,
    mediaType: "movie",
    title: m.title ?? m.name,
    posterPath: m.poster_path,
    releaseDate: m.release_date ?? m.first_air_date,
    rating: m.vote_average,
  }));

  const trendingItems: PosterCardData[] = (trending.results ?? []).slice(0, 10).map((m: any) => ({
    tmdbId: m.id,
    mediaType: "movie",
    title: m.title ?? m.name,
    posterPath: m.poster_path,
    releaseDate: m.release_date ?? m.first_air_date,
    rating: m.vote_average,
  }));

  // Personal status (watchlist/watched flags) — decorate posters
  const status = await loadPersonalStatus(session?.user?.id, [
    ...popularItems,
    ...topItems,
    ...upcomingItems,
    ...classicsItems,
    ...trendingItems,
  ]);

  // Fire-and-forget prewarm: cache every surfaced movie (MediaItem +
  // Director/Writer cast) so the detail pages render instantly on click.
  schedulePrewarm(
    [
      ...popularItems,
      ...topItems,
      ...upcomingItems,
      ...classicsItems,
      ...trendingItems,
    ]
      .filter((m) => m.tmdbId > 0)
      .map((m) => ({ source: "tmdb" as const, sourceId: String(m.tmdbId), kind: "movie" as const })),
    { concurrency: 4 }
  );
  const decorate = (arr: PosterCardData[]) =>
    arr.map((i) => {
      const s = status.get(`${i.tmdbId}-${i.mediaType}`);
      return { ...i, inWatchlist: !!s?.inWatchlist, watched: !!s?.watched };
    });

  // When the user clicked "Show all movies →" with a query, filter each grid
  // client-side. Case-insensitive substring match against title.
  const matches = (it: PosterCardData, q: string) =>
    q.length === 0 || (it.title ?? "").toLowerCase().includes(q.toLowerCase());

  return (
    <div className="space-y-10">
      <header>
        <h2 className="font-serif text-3xl">{t("title")}</h2>
        <p className="mt-1 text-muted-foreground">
          {t("subtitle")}
        </p>
      </header>

      <FilterPill q={query} clearHref="/library?type=movie" />

      <TrendingRow
        title={tLib("trendingTitle")}
        subtitle={tLib("trendingSubtitle", { source: "TMDB" })}
        emptyHint={tLib("trendingEmpty")}
        items={decorate(trendingItems)}
        action={
          <Link
            href="/library?type=movie"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            {tLib("browseAll", { kind: t("title") })}
          </Link>
        }
        renderItem={(item) => (
          <PosterCard item={item} showStatus />
        )}
      />

      <Tabs defaultValue="popular">
        <TabsList>
          <TabsTrigger value="popular">{t("popularTab")}</TabsTrigger>
          <TabsTrigger value="top">{t("topRatedTab")}</TabsTrigger>
          <TabsTrigger value="classics">{t("classics")}</TabsTrigger>
          <TabsTrigger value="upcoming">{t("upcomingTab")}</TabsTrigger>
        </TabsList>
        <TabsContent value="popular" className="mt-6">
          <PosterRow
            title={t("popular")}
            subtitle={t("popularSubtitle")}
            items={decorate(popularItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
        <TabsContent value="top" className="mt-6">
          <PosterRow
            title={t("topRated")}
            subtitle={t("topRatedSubtitle")}
            items={decorate(topItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
        <TabsContent value="classics" className="mt-6">
          <PosterRow
            title={t("classics")}
            subtitle={t("classicsSubtitle")}
            items={decorate(classicsItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
        <TabsContent value="upcoming" className="mt-6">
          <PosterRow
            title={t("upcoming")}
            subtitle={t("upcomingSubtitle")}
            items={decorate(upcomingItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
