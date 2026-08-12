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
    defaultListMembershipSet({ userId, kind: "tv", mediaItemIds: localIds }),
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

export default async function ShowsBrowseView({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  const session = await auth();
  const t = await getTranslations("shows");
  const tLib = await getTranslations("library");
  const query = searchParams?.q?.trim() ?? "";
  const [popular, top, onAir, trending] = await Promise.all([
    tmdb.popularTv(1).catch(() => ({ results: [] } as any)),
    tmdb.topRatedTv(1).catch(() => ({ results: [] } as any)),
    tmdb.onTheAirTv(1).catch(() => ({ results: [] } as any)),
    tmdb.trendingTv("week").catch(() => ({ results: [] } as any)),
  ]);

  const map = (m: any, mediaType: "tv"): PosterCardData => ({
    tmdbId: m.id,
    mediaType,
    title: m.name ?? m.title,
    posterPath: m.poster_path,
    releaseDate: m.first_air_date ?? m.release_date,
    rating: m.vote_average,
  });

  const popularItems = popular.results.map((m: any) => map(m, "tv"));
  const topItems = top.results.map((m: any) => map(m, "tv"));
  const onAirItems = onAir.results.map((m: any) => map(m, "tv"));
  const trendingItems: PosterCardData[] = (trending.results ?? [])
    .slice(0, 10)
    .map((m: any) => map(m, "tv"));

  const status = await loadPersonalStatus(session?.user?.id, [
    ...popularItems,
    ...topItems,
    ...onAirItems,
    ...trendingItems,
  ]);
  const decorate = (arr: PosterCardData[]) =>
    arr.map((i) => {
      const s = status.get(`${i.tmdbId}-${i.mediaType}`);
      return { ...i, inWatchlist: !!s?.inWatchlist, watched: !!s?.watched };
    });

  // Fire-and-forget prewarm: cache every surfaced TV show so /shows/[id]
  // renders from the local cache on the first click.
  schedulePrewarm(
    [
      ...popularItems,
      ...topItems,
      ...onAirItems,
      ...trendingItems,
    ]
      .filter((m) => m.tmdbId > 0)
      .map((m) => ({ source: "tmdb" as const, sourceId: String(m.tmdbId), kind: "tv" as const })),
    { concurrency: 4 }
  );

  const matches = (it: PosterCardData, q: string) =>
    q.length === 0 || (it.title ?? "").toLowerCase().includes(q.toLowerCase());

  return (
    <div className="space-y-10">
      <header>
        <h2 className="font-serif text-3xl">{t("title")}</h2>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <FilterPill q={query} clearHref="/library?type=tv" />

      <TrendingRow
        title={tLib("trendingTitle")}
        subtitle={tLib("trendingSubtitle", { source: "TMDB" })}
        emptyHint={tLib("trendingEmpty")}
        items={decorate(trendingItems)}
        action={
          <Link
            href="/library?type=tv"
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
          <TabsTrigger value="airing">{t("onAirTab")}</TabsTrigger>
        </TabsList>
        <TabsContent value="popular" className="mt-6">
          <PosterRow
            title={t("popular")}
            items={decorate(popularItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
        <TabsContent value="top" className="mt-6">
          <PosterRow
            title={t("topRated")}
            items={decorate(topItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
        <TabsContent value="airing" className="mt-6">
          <PosterRow
            title={t("onAir")}
            subtitle={t("onAirSubtitle")}
            items={decorate(onAirItems).filter((it) => matches(it, query))}
            showStatus
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
