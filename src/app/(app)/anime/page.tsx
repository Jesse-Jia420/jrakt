import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { AnimeSearch } from "@/components/anime/anime-search";
import {
  currentSeason,
  detail as anilistDetail,
  popular,
  seasonal,
  topRated,
  normalizeAniList,
  search,
  type AniListMedia,
} from "@/lib/sources/anilist";
import { cacheAniListItem } from "@/app/(app)/anime/actions";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AnimePosterGrid } from "@/components/anime/anime-poster-grid";

export const dynamic = "force-dynamic";

export interface AniCard {
  anilistId: number;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  rating: number | null;
}

function toCard(media: AniListMedia): AniCard {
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
  const out = new Map<number, { inWatchlist: boolean; watched: boolean }>();
  for (const m of items) {
    out.set(Number(m.sourceId), {
      inWatchlist: wlSet.has(m.id),
      watched: histSet.has(m.id),
    });
  }
  return out;
}

export default async function AnimePage({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  const t = await getTranslations("anime");
  const tc = await getTranslations("common");
  const session = await auth();
  const query = searchParams?.q?.trim() || "";

  let popularItems: AniCard[] = [];
  let topItems: AniCard[] = [];
  let seasonalItems: AniCard[] = [];
  let searchResults: AniCard[] = [];
  let error: string | null = null;

  try {
    if (query) {
      const r = await search(query, "ANIME");
      searchResults = r.map(toCard);
    } else {
      const { season, year } = currentSeason();
      const [p, tr, se] = await Promise.all([
        popular("ANIME", 1).catch(() => [] as AniListMedia[]),
        topRated("ANIME", 1).catch(() => [] as AniListMedia[]),
        seasonal("ANIME", season, year, 1).catch(() => [] as AniListMedia[]),
      ]);
      popularItems = p.map(toCard);
      topItems = tr.map(toCard);
      seasonalItems = se.map(toCard);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const allIds = [
    ...popularItems,
    ...topItems,
    ...seasonalItems,
    ...searchResults,
  ].map((c) => c.anilistId);
  const status = await loadPersonalStatus(session?.user?.id, allIds);

  return (
    <div className="space-y-10">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <AnimeSearch initialQuery={query} />

      {error && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          {t("error", { message: error })}
        </div>
      )}

      {query ? (
        <AnimePosterGrid
          items={searchResults}
          status={status}
          emptyHint={t("noResults")}
        />
      ) : (
        <Tabs defaultValue="popular">
          <TabsList>
            <TabsTrigger value="popular">{t("popularTab")}</TabsTrigger>
            <TabsTrigger value="top">{t("topRatedTab")}</TabsTrigger>
            <TabsTrigger value="seasonal">{t("seasonalTab")}</TabsTrigger>
          </TabsList>
          <TabsContent value="popular" className="mt-6">
            <AnimePosterGrid
              items={popularItems}
              status={status}
              title={t("popular")}
              subtitle={t("popularSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
          <TabsContent value="top" className="mt-6">
            <AnimePosterGrid
              items={topItems}
              status={status}
              title={t("topRated")}
              subtitle={t("topRatedSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
          <TabsContent value="seasonal" className="mt-6">
            <AnimePosterGrid
              items={seasonalItems}
              status={status}
              title={t("seasonal")}
              subtitle={t("seasonalSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
