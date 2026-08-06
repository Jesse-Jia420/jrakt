import { tmdb } from "@/lib/tmdb";
import { PosterRow, type PosterCardData } from "@/components/poster/poster-card";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { FilterPill } from "@/components/library/filter-pill";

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
  return out;
}

export default async function ShowsBrowseView({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  const session = await auth();
  const t = await getTranslations("shows");
  const query = searchParams?.q?.trim() ?? "";
  const [popular, top, onAir] = await Promise.all([
    tmdb.popularTv(1).catch(() => ({ results: [] } as any)),
    tmdb.topRatedTv(1).catch(() => ({ results: [] } as any)),
    tmdb.onTheAirTv(1).catch(() => ({ results: [] } as any)),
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

  const status = await loadPersonalStatus(session?.user?.id, [
    ...popularItems,
    ...topItems,
    ...onAirItems,
  ]);
  const decorate = (arr: PosterCardData[]) =>
    arr.map((i) => {
      const s = status.get(`${i.tmdbId}-${i.mediaType}`);
      return { ...i, inWatchlist: !!s?.inWatchlist, watched: !!s?.watched };
    });

  const matches = (it: PosterCardData, q: string) =>
    q.length === 0 || (it.title ?? "").toLowerCase().includes(q.toLowerCase());

  return (
    <div className="space-y-10">
      <header>
        <h2 className="font-serif text-3xl">{t("title")}</h2>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <FilterPill q={query} clearHref="/library?type=tv" />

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
