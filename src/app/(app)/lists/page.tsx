import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { tmdbImage } from "@/lib/utils";
import { Plus, Lock, Globe, ListChecks, Filter, Film, Tv, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DYNAMIC_LIST_LIMIT, evaluateDynamicList, parseQuery } from "@/lib/dynamic-lists";
import { TypeTabs } from "@/components/nav/type-tabs";
import type { MediaKind } from "@/lib/media";

export const dynamic = "force-dynamic";

const ALLOWED: ReadonlyArray<MediaKind> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

function parseType(value: string | undefined): MediaKind | "all" {
  return (ALLOWED as ReadonlyArray<string>).includes(value ?? "all")
    ? (value as MediaKind)
    : "all";
}

export default async function ListsIndexPage({
  searchParams,
}: {
  searchParams?: { type?: string };
}) {
  const session = await auth();
  const t = await getTranslations("lists");
  const td = await getTranslations("dynamicLists");
  const tc = await getTranslations("common");
  const tl = await getTranslations("library");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("signInDescription")}
        </p>
        <Link
          href="/sign-in"
          className="mt-6 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {tc("signIn")}
        </Link>
      </div>
    );
  }

  const filterType = parseType(searchParams?.type);

  const [allLists, dynamicLists, movieWatchlistCount, tvWatchlistCount] =
    await Promise.all([
      prisma.customList.findMany({
        where: { userId: session.user.id },
        orderBy: { createdAt: "desc" },
        include: {
          entries: {
            orderBy: { position: "asc" },
            take: 4,
            include: { mediaItem: true },
          },
          _count: { select: { entries: true } },
        },
      }),
      prisma.dynamicList.findMany({
        where: { userId: session.user.id },
        orderBy: { createdAt: "desc" },
      }),
      prisma.watchlistItem.count({
        where: { userId: session.user.id, mediaItem: { mediaType: "movie" } },
      }),
      prisma.watchlistItem.count({
        where: { userId: session.user.id, mediaItem: { mediaType: "tv" } },
      }),
    ]);

  // Render the default watchlists above (or filtered out) custom lists. The
  // schema has no explicit `Watchlist` table — the default "watchlist" for a
  // media type is the implicit collection of `WatchlistItem` rows for that
  // user where `mediaItem.mediaType` matches. We surface both movie + tv as
  // non-deletable system rows.
  const defaultWatchlists: Array<{
    key: "movie" | "tv";
    href: string;
    icon: typeof Film;
    labelKey: "movieWatchlist" | "tvWatchlist";
    count: number;
    previews: Array<{ posterPath: string | null; title: string }>;
  }> = [];
  if (filterType === "all" || filterType === "movie") {
    const previews = await prisma.watchlistItem.findMany({
      where: { userId: session.user.id, mediaItem: { mediaType: "movie" } },
      orderBy: { addedAt: "desc" },
      take: 4,
      include: { mediaItem: true },
    });
    defaultWatchlists.push({
      key: "movie",
      href: "/watchlist?type=movie",
      icon: Film,
      labelKey: "movieWatchlist",
      count: movieWatchlistCount,
      previews: previews.map((p) => ({
        posterPath: p.mediaItem.posterPath,
        title: p.mediaItem.title,
      })),
    });
  }
  if (filterType === "all" || filterType === "tv") {
    const previews = await prisma.watchlistItem.findMany({
      where: { userId: session.user.id, mediaItem: { mediaType: "tv" } },
      orderBy: { addedAt: "desc" },
      take: 4,
      include: { mediaItem: true },
    });
    defaultWatchlists.push({
      key: "tv",
      href: "/watchlist?type=tv",
      icon: Tv,
      labelKey: "tvWatchlist",
      count: tvWatchlistCount,
      previews: previews.map((p) => ({
        posterPath: p.mediaItem.posterPath,
        title: p.mediaItem.title,
      })),
    });
  }

  // Determine which lists contain an entry of the filtered type.
  // Cheap: filter `entries.mediaItem.mediaType === filterType` via $queryRaw
  // would be ideal, but a per-list "does it have at least one entry of this type"
  // is answerable with a targeted findMany: gather the list of list ids whose
  // ANY entry has that mediaType.
  let lists = allLists;
  if (filterType !== "all") {
    const listIdsWithType = await prisma.listEntry.findMany({
      where: {
        customListId: { in: allLists.map((l) => l.id) },
        mediaItem: { mediaType: filterType },
      },
      select: { customListId: true },
      distinct: ["customListId"],
    });
    const allowed = new Set(listIdsWithType.map((r) => r.customListId));
    lists = allLists.filter((l) => allowed.has(l.id));
  }

  const dynamicPreviews = await Promise.all(
    dynamicLists.map(async (dl) => {
      let count = 0;
      let posters: (string | null)[] = [];
      let matchesFilter = filterType === "all";
      try {
        const query = parseQuery(dl.query);
        // Drop dynamic lists that don't target the filtered type.
        if (filterType !== "all") {
          // Dynamic lists are scoped to movie|tv only. So the only
          // applicable filterTypes are "movie" or "tv" — anything else hides them.
          if (filterType !== "movie" && filterType !== "tv") {
            matchesFilter = false;
          } else if (query.mediaType !== "any" && query.mediaType !== filterType) {
            matchesFilter = false;
          }
        }
        if (matchesFilter) {
          const results = await evaluateDynamicList(session.user!.id!, query, 120);
          count = results.length;
          posters = results.slice(0, 4).map((r) => r.posterPath);
        }
      } catch {
        /* ignore bad query */
      }
      return { ...dl, count, posters, _matches: matchesFilter };
    })
  );
  const filteredDynamic = dynamicPreviews.filter((d) => d._matches);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {lists.length === 0 && filteredDynamic.length === 0 && defaultWatchlists.length === 0 && filterType !== "all"
              ? tl("emptyType")
              : lists.length === 0 && filteredDynamic.length === 0 && defaultWatchlists.length === 0
                ? t("firstCollection")
                : t(
                    lists.length + filteredDynamic.length + defaultWatchlists.length === 1 ? "listCount" : "listCountPlural",
                    { count: lists.length + filteredDynamic.length + defaultWatchlists.length }
                  )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/lists/dynamic/new" className="inline-flex items-center gap-2">
              <Filter className="h-4 w-4" /> {td("new")}
            </Link>
          </Button>
          <Button asChild>
            <Link href="/lists/new" className="inline-flex items-center gap-2">
              <Plus className="h-4 w-4" /> {t("newList")}
            </Link>
          </Button>
        </div>
      </header>

      <div className="-mx-1 rounded-md bg-background/85 px-1 py-1 backdrop-blur">
        <TypeTabs basePath="/lists" active={filterType} />
      </div>

      {filteredDynamic.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-serif text-2xl">{td("sectionTitle")}</h2>
            <p className="text-xs text-muted-foreground">
              {td("quota", { used: dynamicLists.length, limit: DYNAMIC_LIST_LIMIT })}
            </p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredDynamic.map((list) => (
              <li key={list.id}>
                <Link
                  href={`/lists/dynamic/${list.id}`}
                  className="group block h-full rounded-lg border border-border bg-card p-4 transition-colors hover:bg-card/70"
                >
                  <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
                    <Filter className="h-3.5 w-3.5" />
                    {td("badge")}
                  </div>
                  <h3 className="mt-2 truncate font-serif text-lg">{list.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {td("resultCount", { count: list.count })}
                  </p>
                  <div className="mt-3 flex gap-1">
                    {Array.from({ length: 4 }).map((_, i) => {
                      const img = list.posters[i] ? tmdbImage(list.posters[i], "w185") : null;
                      return (
                        <div key={i} className="relative h-14 w-10 overflow-hidden rounded bg-ink-800">
                          {img && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt="" className="h-full w-full object-cover" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lists.length === 0 && defaultWatchlists.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <ListChecks className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 font-serif text-xl">{t("noLists")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("groupFavorites")}
          </p>
          <Button asChild className="mt-4">
            <Link href="/lists/new">{t("createFirst")}</Link>
          </Button>
        </div>
      ) : (
        <>
          {defaultWatchlists.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-serif text-2xl">{t("defaultWatchlistTitle")}</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {defaultWatchlists.map((wl) => (
                  <li key={wl.key}>
                    <DefaultWatchlistCard
                      href={wl.href}
                      icon={wl.icon}
                      name={t(wl.labelKey)}
                      count={wl.count}
                      previews={wl.previews}
                      t={t}
                      tc={tc}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {lists.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-serif text-2xl">{t("manualSection")}</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {lists.map((list) => (
                  <li key={list.id}>
                    <ListCard
                      id={list.id}
                      name={list.name}
                      description={list.description}
                      isPublic={list.isPublic}
                      itemCount={list._count.entries}
                      previewEntries={list.entries.map((e) => ({
                        posterPath: e.mediaItem.posterPath,
                        title: e.mediaItem.title,
                      }))}
                      t={t}
                      tc={tc}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function DefaultWatchlistCard({
  href,
  icon: Icon,
  name,
  count,
  previews,
  t,
  tc,
}: {
  href: string;
  icon: typeof Film;
  name: string;
  count: number;
  previews: Array<{ posterPath: string | null; title: string }>;
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
}) {
  return (
    <Link
      href={href}
      className="group flex h-full flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:bg-card/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <h3
          className="min-w-0 flex-1 truncate font-serif text-lg"
          title={name}
        >
          {name}
        </h3>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground"
          title={t("systemBadge")}
        >
          <Eye className="h-3 w-3" />
          {t("systemBadge")}
        </span>
      </div>
      <PosterPreviewStack previews={previews} t={t} />
      <p className="mt-2 text-xs text-muted-foreground">
        {t(count === 1 ? "itemCount" : "itemCountPlural", { count: count })}{" "}
        · <span className="text-primary group-hover:underline">{tc("view")}</span>
      </p>
    </Link>
  );
}

function ListCard({
  id,
  name,
  description,
  isPublic,
  itemCount,
  previewEntries,
  t,
  tc,
}: {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
  previewEntries: { posterPath: string | null; title: string }[];
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
}) {
  return (
    <Link
      href={`/lists/${id}`}
      className="group flex h-full flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:bg-card/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="flex items-center gap-2">
        <h3
          className="min-w-0 flex-1 truncate font-serif text-lg"
          title={name}
        >
          {name}
        </h3>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground"
          title={isPublic ? t("publicShare") : t("privateLabel")}
        >
          {isPublic ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
          {isPublic ? t("publicLabel") : t("privateLabel")}
        </span>
      </div>
      <PosterPreviewStack previews={previewEntries} t={t} />
      {description && (
        <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
          {description}
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {t(itemCount === 1 ? "itemCount" : "itemCountPlural", { count: itemCount })} ·{" "}
        <span className="text-primary group-hover:underline">{tc("view")}</span>
      </p>
    </Link>
  );
}

/**
 * Responsive poster preview block shared by ListCard + DefaultWatchlistCard.
 *
 * - Mobile (<md): horizontal scroll row, 4 posters visible with snap.
 *   Affordance gradient on the right edge only when there is overflow
 *   (previews.length > 4) — otherwise the affordance is hidden so cards
 *   with few entries don't render a fake scroll cue.
 * - Desktop (md+): 2x2 grid of up to 4 posters.
 */
function PosterPreviewStack({
  previews,
  t,
}: {
  previews: { posterPath: string | null; title: string }[];
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  const cells = Array.from({ length: 4 }).map((_, i) => previews[i] ?? null);
  const showScrollHint = previews.length > 4;
  const previewImg = (cell: { posterPath: string | null; title: string } | null) =>
    cell ? tmdbImage(cell.posterPath, "w185") : null;

  return (
    <div className="relative mt-3">
      {/* Mobile: horizontal scroll row */}
      <div
        className="relative -mx-1 md:hidden"
        data-testid="poster-row-mobile"
      >
        <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1">
          {cells.map((cell, idx) => {
            const img = previewImg(cell);
            return (
              <div
                key={idx}
                className="relative h-24 w-24 shrink-0 snap-start overflow-hidden rounded bg-ink-800 ring-1 ring-white/5"
              >
                {img ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={img}
                    alt={cell?.title ?? ""}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
                    {t("empty")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {showScrollHint && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-r from-transparent to-black/40"
          />
        )}
      </div>

      {/* Desktop: 2x2 grid */}
      <div
        className="hidden grid-cols-2 gap-1 overflow-hidden rounded-md md:grid"
        data-testid="poster-grid-desktop"
      >
        {cells.map((cell, idx) => {
          const img = previewImg(cell);
          return (
            <div
              key={idx}
              className="poster-aspect relative overflow-hidden bg-ink-800 ring-1 ring-white/5"
            >
              {img ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={img}
                  alt={cell?.title ?? ""}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
                  {t("empty")}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
