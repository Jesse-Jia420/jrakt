import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { defaultListMembershipSet } from "@/lib/default-lists";
import { getTranslations } from "next-intl/server";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { FilterPill } from "@/components/library/filter-pill";
import { TrendingRow } from "@/components/library/trending-row";
import { MangaPosterGrid, MangaPosterCard, type MangaCard } from "@/components/manga/manga-poster-grid";
import {
  popular,
  topRated,
  trending,
  search,
  type AniListMedia,
} from "@/lib/sources/anilist";
import Link from "next/link";
import { schedulePrewarm } from "@/lib/prewarm";

export const dynamic = "force-dynamic";

export type { MangaCard };

function toCard(media: AniListMedia): MangaCard {
  return {
    anilistId: media.id,
    title: media.title.english ?? media.title.userPreferred ?? media.title.romaji ?? "Untitled",
    posterPath: media.coverImage.large ?? media.coverImage.extraLarge ?? null,
    releaseDate: media.startDate
      ? `${media.startDate.year ?? ""}-${String(media.startDate.month ?? 1).padStart(2, "0")}-${String(media.startDate.day ?? 1).padStart(2, "0")}`
      : null,
    rating: media.meanScore != null ? media.meanScore / 10 : null,
  };
}

async function loadPersonalStatus(
  userId: string | undefined,
  anilistIds: number[]
): Promise<Map<number, { inWatchlist: boolean; watched: boolean }>> {
  if (!userId || anilistIds.length === 0) return new Map();
  const items = await prisma.mediaItem.findMany({
    where: { source: "anilist", sourceId: { in: anilistIds.map(String) } },
    select: { id: true, sourceId: true },
  });
  if (!items.length) return new Map();
  const localIds = items.map((m) => m.id);
  const [wlIds, hist] = await Promise.all([
    defaultListMembershipSet({ userId, kind: "manga", mediaItemIds: localIds }),
    prisma.watchHistory.findMany({
      where: { userId, mediaItemId: { in: localIds } },
      select: { mediaItemId: true },
    }),
  ]);
  const histSet = new Set(hist.map((h) => h.mediaItemId));
  const out = new Map<number, { inWatchlist: boolean; watched: boolean }>();
  for (const m of items) {
    out.set(Number(m.sourceId), {
      inWatchlist: wlIds.has(m.id),
      watched: histSet.has(m.id),
    });
  }
  return out;
}

export default async function MangaBrowseView({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  const t = await getTranslations("manga");
  const tc = await getTranslations("common");
  const tLib = await getTranslations("library");
  const session = await auth();
  const query = searchParams?.q?.trim() || "";

  let popularItems: MangaCard[] = [];
  let topItems: MangaCard[] = [];
  let trendingItems: MangaCard[] = [];
  let searchResults: MangaCard[] = [];
  let error: string | null = null;

  try {
    if (query) {
      const r = await search(query, "MANGA");
      searchResults = r.map(toCard);
    } else {
      const [p, tr, trd] = await Promise.all([
        popular("MANGA", 1).catch(() => [] as AniListMedia[]),
        topRated("MANGA", 1).catch(() => [] as AniListMedia[]),
        trending("MANGA", 1).catch(() => [] as AniListMedia[]),
      ]);
      popularItems = p.map(toCard);
      topItems = tr.map(toCard);
      trendingItems = trd.slice(0, 10).map(toCard);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const allIds = [...popularItems, ...topItems, ...trendingItems, ...searchResults].map((c) => c.anilistId);
  const status = await loadPersonalStatus(session?.user?.id, allIds);

  // Fire-and-forget prewarm: cache every surfaced manga MediaItem.
  schedulePrewarm(
    [...popularItems, ...topItems, ...trendingItems, ...searchResults]
      .filter((m) => m.anilistId > 0)
      .map((m) => ({ source: "anilist" as const, sourceId: String(m.anilistId), kind: "manga" as const })),
    { concurrency: 4 }
  );

  return (
    <div className="space-y-10">
      <header>
        <h2 className="font-serif text-3xl">{t("title")}</h2>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <FilterPill q={query} clearHref="/library?type=manga" />

      {!query && (
        <TrendingRow
          title={tLib("trendingTitle")}
          subtitle={tLib("trendingSubtitle", { source: "AniList" })}
          emptyHint={tLib("trendingEmpty")}
          items={trendingItems}
          action={
            <Link
              href="/library?type=manga"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {tLib("browseAll", { kind: t("title") })}
            </Link>
          }
          renderItem={(item) => (
            <MangaPosterCard
              item={item}
              status={status.get(item.anilistId)}
            />
          )}
        />
      )}

      {error && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          {t("error", { message: error })}
        </div>
      )}

      {query ? (
        <MangaPosterGrid
          items={searchResults}
          status={status}
          emptyHint={t("noResults")}
        />
      ) : (
        <Tabs defaultValue="popular">
          <TabsList>
            <TabsTrigger value="popular">{t("popularTab")}</TabsTrigger>
            <TabsTrigger value="top">{t("topRatedTab")}</TabsTrigger>
          </TabsList>
          <TabsContent value="popular" className="mt-6">
            <MangaPosterGrid
              items={popularItems}
              status={status}
              title={t("popular")}
              subtitle={t("popularSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
          <TabsContent value="top" className="mt-6">
            <MangaPosterGrid
              items={topItems}
              status={status}
              title={t("topRated")}
              subtitle={t("topRatedSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
