import Link from "next/link";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { TypeTabsBar, type TypeTabsActive } from "@/components/nav/type-tabs";
import {
  PosterCard,
  type PosterCardData,
} from "@/components/poster/poster-card";
import { DirectorCompletionRowView } from "@/components/home/director-completion-row";
import { HomeSection } from "@/components/home/home-section";
import { getUnifiedFeed, getUnifiedUpNext, getUnifiedAnticipated } from "@/lib/feed";
import { getAnticipatedAvailability } from "@/lib/feed-availability";
import { JellyfinPosterBadge } from "@/components/jellyfin/jellyfin-poster-badge";
import { getCachedRecommendations, type DiscoverItem } from "@/lib/recommend";
import { getDirectorCompletions } from "@/lib/director-completion";
import { backfillUserMovieCredits } from "@/lib/completion";
import { computeStats } from "@/lib/stats";
import { tmdbImage } from "@/lib/utils";
import { resolveActiveType } from "@/lib/active-type";
import type { MediaKind } from "@/lib/media";
import { excludeInProgressStatus } from "@/lib/status";
import { enrichWithRatings } from "@/lib/ratings";
import { PosterRatingOverlay } from "@/components/ratings/source-badge";

export const dynamic = "force-dynamic";

const ALLOWED: ReadonlyArray<MediaKind> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

function parseType(value: string | undefined): TypeTabsActive {
  if (!value) return "all";
  return (ALLOWED as ReadonlyArray<string>).includes(value)
    ? (value as MediaKind)
    : "all";
}

function HomeSectionSkeleton({ title }: { title: string }) {
  return (
    <HomeSection title={title} href={null}>
      <div className="flex w-full min-w-0 max-w-full gap-3 overflow-hidden pb-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="poster-aspect w-[140px] flex-none animate-pulse rounded-md bg-muted/40 sm:w-[160px] md:w-[180px]"
          />
        ))}
      </div>
    </HomeSection>
  );
}

/** Deferred Recommended row — uses cached recs + OMDb enrich. */
async function RecommendedSection({
  userId,
  active,
  title,
  emptyText,
}: {
  userId: string;
  active: TypeTabsActive;
  title: string;
  emptyText: string;
}) {
  if (active !== "all" && active !== "movie") {
    return (
      <HomeSection title={title} href={null}>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
          {emptyText}
        </div>
      </HomeSection>
    );
  }

  const recsRaw = await getCachedRecommendations(userId, 30).catch(
    () => [] as DiscoverItem[]
  );
  const recs = await Promise.all(
    recsRaw.slice(0, 10).map(toPosterCardData)
  ).then((items) => Promise.all(items.map(enrichWithRatings)));

  return (
    <HomeSection title={title} href={null}>
      {recs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
          {emptyText}
        </div>
      ) : (
        <div className="flex w-full min-w-0 max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-thin">
          {recs.map((it) => (
            <div
              key={`rec-${it.tmdbId}`}
              className="w-[140px] flex-none snap-start sm:w-[160px] md:w-[180px]"
            >
              <PosterCard item={it} />
            </div>
          ))}
        </div>
      )}
    </HomeSection>
  );
}

/**
 * Deferred Top 100 preview. Personal scores only on the cover — no OMDb
 * enrich (that was wasting quota for chips the personal-rating path
 * doesn't show).
 */
async function Top100Section({
  userId,
  active,
  title,
}: {
  userId: string;
  active: TypeTabsActive;
  title: string;
}) {
  const filterType = (kind: MediaKind | string) =>
    active === "all" ? true : kind === active;

  const topRatingsRaw = await prisma.rating.findMany({
    where: { userId },
    orderBy: [{ score: "desc" }, { ratedAt: "desc" }],
    take: 16,
    include: {
      mediaItem: {
        select: {
          tmdbId: true,
          mediaType: true,
          title: true,
          posterPath: true,
          localPosterPath: true,
          releaseDate: true,
        },
      },
    },
  });

  const wallItems = topRatingsRaw
    .filter((r) => {
      const mt = r.mediaItem.mediaType as MediaKind;
      return filterType(mt);
    })
    .filter((r) => r.mediaItem.tmdbId != null)
    .map(
      (r): PosterCardData => ({
        tmdbId: r.mediaItem.tmdbId!,
        mediaType: r.mediaItem.mediaType === "tv" ? "tv" : "movie",
        title: r.mediaItem.title,
        posterPath: r.mediaItem.posterPath,
        localPosterPath: r.mediaItem.localPosterPath ?? null,
        releaseDate: r.mediaItem.releaseDate,
        rating: r.score,
        isPersonalRating: true,
      })
    );

  if (wallItems.length === 0) return null;

  return (
    <HomeSection title={title} href="/me/top100">
      <div className="flex w-full min-w-0 max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-thin">
        {wallItems.map((it, idx) => (
          <div
            key={`wall-${idx}-${it.tmdbId}`}
            className="w-[140px] flex-none snap-start sm:w-[160px] md:w-[180px]"
          >
            <PosterCard item={it} />
          </div>
        ))}
      </div>
    </HomeSection>
  );
}

export default async function HomePage({
  searchParams,
}: {
  searchParams?: { type?: string };
}) {
  const active = resolveActiveType(searchParams?.type) as TypeTabsActive;
  const session = await auth();
  const t = await getTranslations("home");
  const tTop100 = await getTranslations("meTop100");

  if (!session?.user?.id) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="font-serif text-3xl">{t("title")}</h1>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <p className="text-muted-foreground">{t("signIn")}</p>
          <Link
            href="/sign-in"
            className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            {t("openApp")}
          </Link>
        </div>
      </div>
    );
  }

  // Pull fast-path data sources in parallel; cap each. Director completion
  // is gated to "all" / "movie" — nothing to do with anime/manga/etc.
  // Recommended + Top100 are deferred via Suspense (see below).
  const directorCompletionEnabled = active === "all" || active === "movie";

  // PR-C: the director completion section is now pure-SQL over the local
  // Credit cache. Make sure the cache is at least primed for the user's
  // watched movies before we query — this is a one-time backfill per
  // user (idempotent), and runs in the background after the page
  // responds if it errors.
  if (directorCompletionEnabled) {
    void backfillUserMovieCredits(session.user.id).catch(() => {
      /* swallow: home feed should never break on backfill errors */
    });
  }

  const [upNextRaw, feedRaw, anticipatedRaw, directorRowsRaw, historyForStats, ratingsForStats] = await Promise.all([
    getUnifiedUpNext(session.user.id, 30),
    getUnifiedFeed(session.user.id, { limit: 30 }),
    getUnifiedAnticipated(session.user.id, 30),
    directorCompletionEnabled
      ? getDirectorCompletions(session.user.id, 80).catch(() => [])
      : Promise.resolve([]),
    prisma.watchHistory.findMany({
      where: { userId: session.user.id, status: excludeInProgressStatus() },
      include: {
        mediaItem: { select: { title: true, genres: true, year: true, releaseDate: true } },
      },
      orderBy: { watchedAt: "desc" },
      take: 200,
    }),
    prisma.rating.findMany({
      where: { userId: session.user.id },
      include: {
        mediaItem: { select: { title: true, genres: true, year: true } },
      },
      orderBy: { ratedAt: "desc" },
      take: 200,
    }),
  ]);

  // --- Stats summary (KPIs) ---
  const stats = computeStats(historyForStats, ratingsForStats);

  // Filter by selected type if not "all".
  const filterType = (kind: MediaKind | string) =>
    active === "all" ? true : kind === active;

  // --- Up Next row (mixed types) ---
  const upNextFiltered = upNextRaw.filter((it) => filterType(it.mediaType));
  const upNextItems = upNextFiltered.slice(0, 12).map((it) => ({
    kind: it.mediaType,
    entry: it,
  }));

  // --- Recently watched row (FeedItem; only show movie/tv/anime/manga/book/game) ---
  // FeedItem kinds like `movie_watched`, `tv_episode` etc. We collapse to the mediaType.
  const feedFiltered = feedRaw
    .map((f) => feedItemToMedia(f))
    .filter(
      (
        f
      ): f is {
        mediaType: MediaKind;
        tmdbId?: number;
        sourceId: string;
        mediaItemId: string;
        title: string;
        posterPath: string | null;
      } => {
        if (!f) return false;
        return filterType(f.mediaType);
      }
    )
    .slice(0, 12);

  const recentPersonalScores = new Map<string, number>();
  if (feedFiltered.length > 0) {
    const scoreRows = await prisma.rating.findMany({
      where: {
        userId: session.user.id,
        mediaItemId: { in: feedFiltered.map((f) => f.mediaItemId) },
      },
      select: { mediaItemId: true, score: true },
    });
    for (const row of scoreRows) {
      if (row.score > 0) recentPersonalScores.set(row.mediaItemId, row.score);
    }
  }

  // --- Anticipated / want row (watchlist + status=want) ---
  const anticipatedItems = anticipatedRaw
    .filter((it) => filterType(it.mediaType))
    .slice(0, 12);

  const anticipatedAvailability = await getAnticipatedAvailability(
    session.user.id,
    anticipatedItems
  );

  // Home shows the 5 highest incomplete completion % rows. Fully complete
  // (100%) directors stay on /completion. Fetch a wide pool first so a
  // thin filmography cache's false-100% rows cannot crowd out real
  // incompletes before we filter + re-rank by percent.
  const directorRows = directorRowsRaw
    .filter((row) => row.percent < 100)
    .sort((a, b) => {
      if (b.percent !== a.percent) return b.percent - a.percent;
      if (b.watched !== a.watched) return b.watched - a.watched;
      return b.total - a.total;
    })
    .slice(0, 5);

  const recommendedTitle = t("recommended");
  const recommendedEmpty = t("emptyRecommended");
  const top100Title = tTop100("title");

  return (
    <div className="min-w-0 space-y-6">
      {/* Stick under the h-14 app header. Do not wrap in overflow-x-hidden —
          that forces overflow-y:auto and offsets sticky top-14 even at rest.
          Also avoid overflow-x-clip here — it can prevent nested
          overflow-x-auto poster rows from receiving horizontal scroll. */}
      <TypeTabsBar basePath="/home" active={active} />

      <HomeSection title={t("continueWatching")} href={null}>
        {upNextItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
            {t("emptyContinue")}
          </div>
        ) : (
          <div className="flex w-full min-w-0 max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-thin">
            {upNextItems.map((it) => (
              <div
                key={`up-${it.entry.mediaItemId}`}
                className="w-[140px] flex-none snap-start sm:w-[160px] md:w-[180px]"
              >
                {renderUpNext(it.entry)}
              </div>
            ))}
          </div>
        )}
      </HomeSection>

      <HomeSection title={t("recentlyWatched")} href="/history">
        {feedFiltered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
            {t("emptyRecent")}
          </div>
        ) : (
          <div className="flex w-full min-w-0 max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-thin">
            {feedFiltered.map((f, idx) => (
              <div
                key={`feed-${idx}-${f.sourceId}`}
                className="w-[140px] flex-none snap-start sm:w-[160px] md:w-[180px]"
              >
                {renderFeed(f, recentPersonalScores.get(f.mediaItemId) ?? null)}
              </div>
            ))}
          </div>
        )}
      </HomeSection>

      <HomeSection title={t("anticipated")} href="/anticipated">
        {anticipatedItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
            {t("emptyAnticipated")}
          </div>
        ) : (
          <div className="flex w-full min-w-0 max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-thin">
            {anticipatedItems.map((it) => (
              <div
                key={`want-${it.mediaItemId}`}
                className="w-[140px] flex-none snap-start sm:w-[160px] md:w-[180px]"
              >
                {renderAnticipated(it, !!anticipatedAvailability.get(it.mediaItemId)?.jellyfin)}
              </div>
            ))}
          </div>
        )}
      </HomeSection>

      <HomeSection title={t("completion")} href="/completion">
        {directorRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
            {t("emptyCompletion")}
          </div>
        ) : (
          <div className="min-w-0 space-y-5">
            {directorRows.map((row) => (
              <DirectorCompletionRowView key={row.id} row={row} />
            ))}
          </div>
        )}
      </HomeSection>

      <Suspense fallback={<HomeSectionSkeleton title={recommendedTitle} />}>
        <RecommendedSection
          userId={session.user.id}
          active={active}
          title={recommendedTitle}
          emptyText={recommendedEmpty}
        />
      </Suspense>

      <Suspense fallback={<HomeSectionSkeleton title={top100Title} />}>
        <Top100Section
          userId={session.user.id}
          active={active}
          title={top100Title}
        />
      </Suspense>

      {/* Stats summary — mirrors /stats KPIs */}
      {stats.total > 0 && (
        <HomeSection title={t("stats")} href="/stats">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi label={t("kpiTotal")} value={String(stats.total)} />
            <Kpi label={t("kpiThisYear")} value={String(stats.thisYear)} />
            <Link
              href="/history?range=month"
              className="block rounded-lg border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-card/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={t("kpiThisMonth")}
            >
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{t("kpiThisMonth")}</p>
              <p className="mt-2 font-serif text-3xl">{String(stats.thisMonth)}</p>
              <p className="mt-1 text-[11px] text-primary">View →</p>
            </Link>
            <Kpi label={t("kpiAvgRating")} value={stats.avgRating?.toFixed(2) ?? "—"} />
            <Kpi label={t("kpiFavoriteDecade")} value={stats.favoriteDecade ?? "—"} />
          </div>
        </HomeSection>
      )}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 font-serif text-3xl">{value}</p>
    </div>
  );
}

// --- helpers ---

function detailHref(item: { mediaType: MediaKind; tmdbId?: number; sourceId: string }) {
  if (item.mediaType === "movie") return `/movies/${item.tmdbId ?? item.sourceId}`;
  if (item.mediaType === "tv") return `/shows/${item.tmdbId ?? item.sourceId}`;
  if (item.mediaType === "anime") return `/anime/${item.sourceId}`;
  if (item.mediaType === "manga") return `/manga/${item.sourceId}`;
  if (item.mediaType === "book") return `/books/${encodeURIComponent(item.sourceId)}`;
  if (item.mediaType === "game") return `/games/${item.sourceId}`;
  return "/";
}

function renderUpNext(it: {
  mediaType: MediaKind;
  sourceId: string;
  tmdbId?: number;
  title: string;
  posterPath: string | null;
}) {
  const href = detailHref(it);
  const cover = tmdbImage(it.posterPath, "w342");
  return (
    <Link
      href={href}
      className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        {cover ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={cover}
            alt={it.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {it.title}
          </div>
        )}
        <span className="absolute left-1.5 top-1.5 rounded-full bg-primary/90 px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground">
          ▶
        </span>
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={it.title}>
          {it.title}
        </h3>
      </div>
    </Link>
  );
}

function renderFeed(
  f: {
    mediaType: MediaKind;
    tmdbId?: number;
    sourceId: string;
    mediaItemId: string;
    title: string;
    posterPath: string | null;
  },
  personalScore: number | null
) {
  const href = detailHref(f);
  const cover = tmdbImage(f.posterPath, "w342");
  return (
    <Link
      href={href}
      className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        {cover ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={cover}
            alt={f.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {f.title}
          </div>
        )}
        {personalScore != null && personalScore > 0 ? (
          <PosterRatingOverlay personalScore={personalScore} size="sm" />
        ) : null}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={f.title}>
          {f.title}
        </h3>
      </div>
    </Link>
  );
}

function renderAnticipated(
  it: {
    mediaType: MediaKind;
    sourceId: string;
    tmdbId?: number;
    title: string;
    posterPath: string | null;
  },
  inJellyfin = false
) {
  const href = detailHref(it);
  const cover = tmdbImage(it.posterPath, "w342");
  return (
    <Link
      href={href}
      className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        {cover ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={cover}
            alt={it.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {it.title}
          </div>
        )}
        {inJellyfin ? <JellyfinPosterBadge /> : null}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={it.title}>
          {it.title}
        </h3>
      </div>
    </Link>
  );
}

function feedItemToMedia(f: any): {
  mediaType: MediaKind;
  tmdbId?: number;
  sourceId: string;
  mediaItemId: string;
  title: string;
  posterPath: string | null;
} | null {
  if (!f) return null;
  const mediaItemId = String(f.mediaItemId ?? f.id ?? "");
  if (!mediaItemId) return null;
  const kind = f.kind as string;
  if (kind === "movie_watched") {
    return {
      mediaType: "movie",
      tmdbId: f.tmdbId ?? f.mediaItem?.tmdbId,
      sourceId: f.mediaItemId ?? f.id ?? String(f.tmdbId ?? ""),
      mediaItemId,
      title: f.title ?? "",
      posterPath: f.posterPath ?? null,
    };
  }
  if (kind === "tv_episode" || kind === "tv_season_completed" || kind === "tv_show_completed") {
    return {
      mediaType: "tv",
      tmdbId: f.showTmdbId ?? f.tmdbId ?? f.mediaItem?.tmdbId,
      sourceId: f.mediaItemId ?? f.id ?? String(f.showTmdbId ?? f.tmdbId ?? ""),
      mediaItemId,
      title: f.title ?? f.showTitle ?? "",
      posterPath: f.posterPath ?? null,
    };
  }
  if (kind === "anime_episode") {
    return {
      mediaType: "anime",
      tmdbId: undefined,
      sourceId: f.anilistId ?? f.sourceId ?? f.id ?? "",
      mediaItemId,
      title: f.title ?? "",
      posterPath: f.posterPath ?? null,
    };
  }
  if (kind === "manga_chapter") {
    return {
      mediaType: "manga",
      tmdbId: undefined,
      sourceId: f.anilistId ?? f.sourceId ?? f.id ?? "",
      mediaItemId,
      title: f.title ?? "",
      posterPath: f.posterPath ?? null,
    };
  }
  // getUnifiedFeed emits `book_progress` / `game_progress` with a status
  // field. Recently is the "done" shelf — only finished books / completed
  // games belong here. want / reading / playing stay out (Continue covers
  // in-progress; want-to-play is not recent activity).
  if (
    kind === "book_progress" ||
    kind === "book_progress_reading" ||
    kind === "book_progress_finished" ||
    kind === "book_progress_dnf" ||
    kind === "book_progress_want"
  ) {
    const status =
      (f.bookStatus as string | undefined) ??
      (kind === "book_progress" ? undefined : kind.replace("book_progress_", ""));
    if (status !== "finished" && kind !== "book_progress_finished") return null;
    return {
      mediaType: "book",
      tmdbId: undefined,
      sourceId: f.sourceId ?? f.id ?? "",
      mediaItemId,
      title: f.title ?? "",
      posterPath: f.posterPath ?? null,
    };
  }
  if (
    kind === "game_progress" ||
    kind === "game_progress_want" ||
    kind === "game_progress_playing" ||
    kind === "game_progress_completed" ||
    kind === "game_progress_backlog" ||
    kind === "game_progress_dropped"
  ) {
    const status =
      (f.gameStatus as string | undefined) ??
      (kind === "game_progress" ? undefined : kind.replace("game_progress_", ""));
    if (status !== "completed" && kind !== "game_progress_completed") return null;
    return {
      mediaType: "game",
      tmdbId: undefined,
      sourceId: f.sourceId ?? f.id ?? "",
      mediaItemId,
      title: f.title ?? "",
      posterPath: f.posterPath ?? null,
    };
  }
  return null;
}

function toPosterCardData(r: DiscoverItem): PosterCardData {
  return {
    tmdbId: r.tmdbId,
    mediaType: "movie",
    title: r.title,
    posterPath: r.posterPath,
    releaseDate: r.releaseDate,
    rating: r.rating,
  };
}
