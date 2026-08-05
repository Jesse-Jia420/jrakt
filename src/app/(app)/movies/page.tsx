import { tmdb } from "@/lib/tmdb";
import { PosterRow, type PosterCardData } from "@/components/poster/poster-card";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

export const revalidate = 3600;

async function loadPersonalStatus(userId: string | undefined, items: { tmdbId: number; mediaType: "movie" | "tv" }[]) {
  if (!userId) return new Map<string, { inWatchlist: boolean; watched: boolean }>();
  const ids = items.map((i) => `${i.tmdbId}-${i.mediaType}`);
  const localItems = await prisma.mediaItem.findMany({
    where: {
      OR: items.map((i) => ({ tmdbId: i.tmdbId, mediaType: i.mediaType })),
    },
    select: { id: true, tmdbId: true, mediaType: true },
  });
  if (!localItems.length) return new Map();
  const localIds = localItems.map((m) => m.id);
  const [wl, hist] = await Promise.all([
    prisma.watchlistItem.findMany({
      where: { userId, mediaItemId: { in: localIds } },
      select: { mediaItemId: true },
    }),
    prisma.watchHistory.findMany({
      where: { userId, mediaItemId: { in: localIds } },
      select: { mediaItemId: true },
    }),
  ]);
  const wlSet = new Set(wl.map((w) => w.mediaItemId));
  const histSet = new Set(hist.map((h) => h.mediaItemId));
  const out = new Map<string, { inWatchlist: boolean; watched: boolean }>();
  for (const m of localItems) {
    out.set(`${m.tmdbId}-${m.mediaType}`, {
      inWatchlist: wlSet.has(m.id),
      watched: histSet.has(m.id),
    });
  }
  // touch unused
  void ids;
  return out;
}

export default async function MoviesPage() {
  const session = await auth();
  const t = await getTranslations("movies");
  const [popular, top, upcoming, classics] = await Promise.all([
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

  // Personal status (watchlist/watched flags) — decorate posters
  const status = await loadPersonalStatus(session?.user?.id, [
    ...popularItems,
    ...topItems,
    ...upcomingItems,
    ...classicsItems,
  ]);
  const decorate = (arr: PosterCardData[]) =>
    arr.map((i) => {
      const s = status.get(`${i.tmdbId}-${i.mediaType}`);
      return { ...i, inWatchlist: !!s?.inWatchlist, watched: !!s?.watched };
    });

  return (
    <div className="space-y-10">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">
          {t("subtitle")}
        </p>
      </header>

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
            items={decorate(popularItems)}
            showStatus
          />
        </TabsContent>
        <TabsContent value="top" className="mt-6">
          <PosterRow
            title={t("topRated")}
            subtitle={t("topRatedSubtitle")}
            items={decorate(topItems)}
            showStatus
          />
        </TabsContent>
        <TabsContent value="classics" className="mt-6">
          <PosterRow
            title={t("classics")}
            subtitle={t("classicsSubtitle")}
            items={decorate(classicsItems)}
            showStatus
          />
        </TabsContent>
        <TabsContent value="upcoming" className="mt-6">
          <PosterRow
            title={t("upcoming")}
            subtitle={t("upcomingSubtitle")}
            items={decorate(upcomingItems)}
            showStatus
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}