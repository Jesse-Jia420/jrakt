import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { tmdbImage } from "@/lib/utils";
import { Plus, Lock, Globe, ListChecks, Filter, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DYNAMIC_LIST_LIMIT, evaluateDynamicList, parseQuery } from "@/lib/dynamic-lists";
import { TypeTabsBar } from "@/components/nav/type-tabs";
import { resolveActiveType } from "@/lib/active-type";
import {
  inferDefaultListKind,
  mediaKindRank,
} from "@/lib/default-lists";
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
  if (!value) return "all";
  return (ALLOWED as ReadonlyArray<string>).includes(value)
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

  const filterType = resolveActiveType(searchParams?.type);

  // Pull all custom lists (including default ones) plus dynamic lists in parallel.
  const [allLists, dynamicLists] = await Promise.all([
    prisma.customList.findMany({
      where: { userId: session.user.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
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
  ]);

  // Split into "default" (one per kind) and "manual" (the user's own lists).
  // The default lists surface above the manual section.
  const defaultLists = allLists.filter((l) => l.isDefault);
  const manualLists = allLists.filter((l) => !l.isDefault);

  // Determine which lists are eligible for the filtered type.
  //
  // Two-part rule:
  //   (a) If a list has mediaType pinned (e.g. "movie"), it must match the
  //       active tab — even if some entries inside don't match.
  //   (b) Otherwise (mediaType === null, legacy mixed list) the list is
  //       eligible only when at least one of its entries is the filtered
  //       type — preserves the previous behavior for legacy lists.
  let lists = manualLists;
  let filteredDefaults = defaultLists;
  if (filterType !== "all") {
    const mixedLists = allLists.filter((l) => l.mediaType === null);
    let allowed = new Set<string>();
    if (mixedLists.length > 0) {
      const listIdsWithType = await prisma.listEntry.findMany({
        where: {
          customListId: { in: mixedLists.map((l) => l.id) },
          mediaItem: { mediaType: filterType },
        },
        select: { customListId: true },
        distinct: ["customListId"],
      });
      allowed = new Set(listIdsWithType.map((r) => r.customListId));
    }
    const pinMatches = (l: { mediaType: string | null; name: string; entries: Array<{ mediaItem: { mediaType: string } }> }) =>
      inferDefaultListKind(l) === filterType;
    lists = manualLists.filter(
      (l) =>
        (l.mediaType !== null && l.mediaType === filterType) || allowed.has(l.id)
    );
    filteredDefaults = defaultLists.filter((l) => pinMatches(l) || allowed.has(l.id));
  }

  // Legacy default lists often have mediaType=null; infer from canonical
  // name / entries so order matches TypeTabs (movie→…→game).
  filteredDefaults = [...filteredDefaults].sort((a, b) => {
    const rankA = mediaKindRank(inferDefaultListKind(a));
    const rankB = mediaKindRank(inferDefaultListKind(b));
    if (rankA !== rankB) return rankA - rankB;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  // Heal pinned mediaType when missing so filters/sort stay cheap later.
  const heal = filteredDefaults
    .map((l) => {
      if (l.mediaType) return null;
      const kind = inferDefaultListKind(l);
      return kind ? { id: l.id, kind } : null;
    })
    .filter((x): x is { id: string; kind: MediaKind } => !!x);
  if (heal.length > 0) {
    void Promise.all(
      heal.map(({ id, kind }) =>
        prisma.customList.update({ where: { id }, data: { mediaType: kind } })
      )
    ).catch(() => {
      /* non-fatal */
    });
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

  const totalCards = lists.length + filteredDynamic.length + filteredDefaults.length;
  const totalLists = lists.length + filteredDynamic.length;
  const subhead =
    totalCards === 0
      ? filterType !== "all"
        ? tl("emptyType")
        : t("firstCollection")
      : t(
          totalLists === 1 ? "listCount" : "listCountPlural",
          { count: totalLists }
        );

  return (
    <div className="min-w-0 space-y-6 overflow-x-clip">
      <TypeTabsBar basePath="/lists" active={filterType} />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subhead}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/lists/dynamic/new" className="inline-flex items-center gap-2">
              <Filter className="h-4 w-4" /> {td("new")}
            </Link>
          </Button>
          <Button asChild>
            <Link
              href={
                filterType === "all"
                  ? "/lists/new"
                  : `/lists/new?type=${encodeURIComponent(filterType)}`
              }
              className="inline-flex items-center gap-2"
            >
              <Plus className="h-4 w-4" /> {t("newList")}
            </Link>
          </Button>
        </div>
      </header>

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

      {lists.length === 0 && filteredDefaults.length === 0 ? (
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
          {filteredDefaults.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-serif text-2xl">{t("defaultListTitle")}</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredDefaults.map((l) => (
                  <li key={l.id}>
                    <DefaultListCard
                      id={l.id}
                      name={l.name}
                      description={l.description}
                      count={l._count.entries}
                      previews={l.entries.map((e) => ({
                        posterPath: e.mediaItem.posterPath,
                        title: e.mediaItem.title,
                      }))}
                      t={t}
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
                      mediaType={list.mediaType}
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

/**
 * Card for a "default" CustomList (one of the six per-kind lists).
 * Shows the list as a normal CustomList card with a "Default" badge so users
 * can tell it apart from their manual lists. Clicking opens the list page
 * just like a manual list — the badge is informational, not a lock.
 */
function DefaultListCard({
  id,
  name,
  description,
  count,
  previews,
  t,
}: {
  id: string;
  name: string;
  description: string | null;
  count: number;
  previews: Array<{ posterPath: string | null; title: string }>;
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  return (
    <Link
      href={`/lists/${id}`}
      className="group flex h-full flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:bg-card/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-serif text-lg" title={name}>
          {name}
        </h3>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground"
          title={t("defaultBadge")}
        >
          <Eye className="h-3 w-3" />
          {t("defaultBadge")}
        </span>
      </div>
      {description && (
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {description}
        </p>
      )}
      <PosterPreviewStack previews={previews} t={t} />
      <p className="mt-2 text-xs text-muted-foreground">
        {t(count === 1 ? "itemCount" : "itemCountPlural", { count })}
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
  mediaType,
  previewEntries,
  t,
  tc,
}: {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
  mediaType: string | null;
  previewEntries: { posterPath: string | null; title: string }[];
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
}) {
  // When the list is pinned to a media type, we show a small kind
  // badge so users can tell their "movie lists" from their "game lists"
  // at a glance. `null` means the list accepts any kind (legacy).
  const kindLabel = mediaType
    ? tc(`kind.${mediaType}` as "kind.movie")
    : null;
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
        {kindLabel && (
          <span
            className="inline-flex shrink-0 items-center rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary"
            title={t("mediaTypeLabel")}
          >
            {kindLabel}
          </span>
        )}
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
        {t(itemCount === 1 ? "itemCount" : "itemCountPlural", { count: itemCount })}
      </p>
    </Link>
  );
}

/**
 * Responsive poster preview block shared by ListCard + DefaultListCard.
 *
 * Always a single horizontal scroll row. Posters are fixed-width and
 * `flex-none` so the row never expands the card. The scrollbar is
 * hidden via `[scrollbar-width:none]` + `[-ms-overflow-style:none]` +
 * `[&::-webkit-scrollbar]:hidden`, so the row reads as a clean stack
 * until the user swipes/touch-scrolls. A right-edge affordance
 * gradient is rendered only when there is more content than fits
 * (previews.length > 4).
 *
 * The scroll container is a plain `<div>` (not a `<Link>`) so the
 * parent's click-to-open-list behaviour still works — the swipe
 * gesture is captured natively, but pointer-up on a poster falls
 * through to the surrounding `<Link>`.
 */
function PosterPreviewStack({
  previews,
  t,
}: {
  previews: { posterPath: string | null; title: string }[];
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  // Single-item lists render exactly that one poster — no empty placeholders
  // that say "no list yet". Otherwise we keep the 4-up preview (3 placeholders)
  // for a glanceable cover stack.
  const cells =
    previews.length === 1
      ? previews
      : Array.from({ length: 4 }).map((_, i) => previews[i] ?? null);
  const showScrollHint = previews.length > 4;
  const previewImg = (cell: { posterPath: string | null; title: string } | null) =>
    cell ? tmdbImage(cell.posterPath, "w185") : null;

  return (
    <div className="relative mt-3">
      <div
        className={
          previews.length === 1
            ? ""
            : "flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        }
        data-testid="poster-row"
      >
        {cells.map((cell, idx) => {
          const img = previewImg(cell);
          return (
            <div
              key={idx}
              className="relative h-28 w-20 shrink-0 overflow-hidden rounded bg-ink-800 ring-1 ring-white/5 md:h-32 md:w-24"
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
  );
}