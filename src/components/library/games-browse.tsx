import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { popular, search, topRated, trending, upcoming, type IGDBGame } from "@/lib/sources/igdb";
import { FilterPill } from "@/components/library/filter-pill";
import { TrendingRow } from "@/components/library/trending-row";
import { GamePosterGrid, type GameCard } from "@/components/games/game-poster-grid";
import { GamePosterCard } from "@/components/games/game-poster-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Link from "next/link";
import { schedulePrewarm } from "@/lib/prewarm";

export const dynamic = "force-dynamic";

export type { GameCard };

function card(game: IGDBGame): GameCard {
  return {
    igdbId: game.id,
    title: game.name,
    coverUrl: game.cover?.url ?? null,
    releaseDate: game.first_release_date
      ? new Date(game.first_release_date * 1000).toISOString().slice(0, 10)
      : null,
    rating: game.total_rating != null ? game.total_rating / 10 : null,
  };
}

export default async function GamesBrowseView({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  const t = await getTranslations("games");
  const tc = await getTranslations("common");
  const tLib = await getTranslations("library");
  const session = await auth();
  const query = searchParams?.q?.trim() ?? "";
  let popularGames: IGDBGame[] = [];
  let topGames: IGDBGame[] = [];
  let upcomingGames: IGDBGame[] = [];
  let trendingGames: IGDBGame[] = [];
  let results: IGDBGame[] = [];
  let error: string | null = null;
  try {
    if (query) results = await search(query);
    else
      [popularGames, topGames, upcomingGames, trendingGames] = await Promise.all([
        popular().catch(() => []),
        topRated().catch(() => []),
        upcoming().catch(() => []),
        trending(10).catch(() => []),
      ]);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  const ids = [...popularGames, ...topGames, ...upcomingGames, ...trendingGames, ...results].map((game) =>
    String(game.id)
  );

  // Fire-and-forget prewarm: cache every surfaced game MediaItem.
  schedulePrewarm(
    [...popularGames, ...topGames, ...upcomingGames, ...trendingGames, ...results]
      .filter((g) => g.id > 0)
      .map((g) => ({ source: "igdb" as const, sourceId: String(g.id), kind: "game" as const })),
    { concurrency: 4 }
  );
  const statuses = new Map<number, string>();
  if (session?.user?.id && ids.length) {
    const rows = await prisma.gameProgress.findMany({
      where: {
        userId: session.user.id,
        mediaItem: { source: "igdb", sourceId: { in: ids } },
      },
      include: { mediaItem: { select: { sourceId: true } } },
    });
    rows.forEach((row) => statuses.set(Number(row.mediaItem.sourceId), t(`status.${row.status}`)));
  }
  return (
    <div className="space-y-10">
      <header>
        <h2 className="font-serif text-3xl">{t("title")}</h2>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>
      <FilterPill q={query} clearHref="/library?type=game" />
      {!query && (
        <TrendingRow
          title={tLib("trendingTitle")}
          subtitle={tLib("trendingSubtitle", { source: "IGDB" })}
          emptyHint={tLib("trendingEmpty")}
          items={trendingGames.map(card)}
          action={
            <Link
              href="/library?type=game"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {tLib("browseAll", { kind: t("title") })}
            </Link>
          }
          renderItem={(item) => (
            <GamePosterCard
              item={item}
              status={statuses.get(item.igdbId)}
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
        <GamePosterGrid
          items={results.map(card)}
          status={statuses}
          emptyHint={t("noResults")}
        />
      ) : (
        <Tabs defaultValue="popular">
          <TabsList>
            <TabsTrigger value="popular">{t("popularTab")}</TabsTrigger>
            <TabsTrigger value="top">{t("topRatedTab")}</TabsTrigger>
            <TabsTrigger value="upcoming">{t("upcomingTab")}</TabsTrigger>
          </TabsList>
          <TabsContent value="popular" className="mt-6">
            <GamePosterGrid
              items={popularGames.map(card)}
              status={statuses}
              title={t("popular")}
              subtitle={t("popularSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
          <TabsContent value="top" className="mt-6">
            <GamePosterGrid
              items={topGames.map(card)}
              status={statuses}
              title={t("topRated")}
              subtitle={t("topRatedSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
          <TabsContent value="upcoming" className="mt-6">
            <GamePosterGrid
              items={upcomingGames.map(card)}
              status={statuses}
              title={t("upcoming")}
              subtitle={t("upcomingSubtitle")}
              emptyHint={tc("empty")}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
