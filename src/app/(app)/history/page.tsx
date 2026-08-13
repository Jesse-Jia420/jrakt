import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  deleteHistoryEntry,
  deleteReview,
  deleteEpisodeProgress,
  deleteMangaProgress,
  deleteBookProgress,
  deleteGameProgress,
} from "../actions";
import { getUnifiedFeed, type FeedItem } from "@/lib/feed";
import type { MediaKind } from "@/lib/media";
import { getLocale, getTranslations } from "next-intl/server";
import { type Locale } from "@/i18n/config";
import { TypeTabsBar } from "@/components/nav/type-tabs";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { resolveActiveType } from "@/lib/active-type";
import { enrichManyWithRatings, backfillTmdbCommunityRatings } from "@/lib/ratings";
import {
  HistoryLayout,
  type HistoryLabels,
} from "@/components/history/history-layout";
import {
  type HistoryMonthGroup,
  type HistoryYearGroup,
} from "@/components/history/history-groups";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES: ReadonlyArray<MediaKind | "all"> = [
  "all",
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

function normalizeType(value: string | undefined): MediaKind | "all" {
  if (!value) return "all";
  return (ALLOWED_TYPES as ReadonlyArray<string>).includes(value)
    ? (value as MediaKind | "all")
    : "all";
}

/**
 * Strip a kind-prefix from a feed row id. Module-scope (NOT a local arrow
 * inside `HistoryPage`) so it's never captured by the inline server
 * actions rendered below — see the long comment above
 * `renderDeleteAction` for the full rationale.
 */
function stripPrefix(prefix: string, id: string): string {
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: { type?: string; range?: string };
}) {
  const session = await auth();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("history");
  const tc = await getTranslations("common");
  const tFeed = await getTranslations("feed");
  const tFeedKind = await getTranslations("feed.kinds");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const filterType = resolveActiveType(searchParams.type);

  // Range filter — drives the home-page "Watched this month" drill-down.
  //   ?range=month → entries since the start of the current calendar month
  //   otherwise     → all-time (default; matches legacy behavior)
  const range = searchParams.range === "month" ? "month" : "all";
  const since = range === "month" ? startOfThisMonth() : null;

  const [feedRaw, reviews] = await Promise.all([
    getUnifiedFeed(session.user.id, {
      mediaType: filterType,
      since: since ?? undefined,
      limit: 500,
      kinds: ["movie_watched", "tv_episode", "anime_episode", "manga_chapter", "book_progress", "game_progress"],
    }),
    prisma.review.findMany({
      where: {
        userId: session.user.id,
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: { mediaItem: true },
      take: 50,
    }),
  ]);

  // History = finished consumption only.
  // Books: only `finished` (want / reading / dnf stay on Anticipated / Continue).
  // Games: only `completed` (want / playing / backlog / dropped do not belong here).
  // Must apply on the "全部" tab too — previously these filters only ran when
  // `filterType` was book/game, so Zelda want-to-play and Klara reading leaked
  // into the default 观看记录 list.
  const feedItems = feedRaw.filter((it) => {
    if (it.kind === "book_progress") return it.bookStatus === "finished";
    if (it.kind === "game_progress") return it.gameStatus === "completed";
    return true;
  });

  // Look up the per-mediaItem TMDB rating so we can render the TMDB pill
  // inline. Cheap: 1 SELECT keyed on the set of mediaItem ids we already
  // have in `feedItems`. IMDb + RT are enriched separately below for
  // movie/tv rows only (per the OMDB-quota-aware guidance).
  const mediaItemIds = Array.from(new Set(feedItems.map((it) => it.mediaItemId)));
  const mediaItemMap = mediaItemIds.length
    ? new Map(
        (
          await prisma.mediaItem.findMany({
            where: { id: { in: mediaItemIds } },
            select: {
              id: true,
              tmdbId: true,
              mediaType: true,
              rating: true,
            },
          })
        ).map((row) => [row.id, row])
      )
    : new Map<string, { id: string; tmdbId: number | null; mediaType: string; rating: number | null }>();

  // Enrich the most-recent movie/tv rows for IMDb + Rotten Tomatoes.
  // Cap at 20 to stay well within OMDB's 1000/day quota even when a
  // power-user refreshes the page repeatedly. The TMDB pill itself is
  // pulled from the DB above and costs nothing.
  const MOVIE_TV_ENRICH_CAP = 20;
  const recentMovieTv = feedItems
    .filter((it) => {
      const mi = mediaItemMap.get(it.mediaItemId);
      return (
        mi != null &&
        (mi.mediaType === "movie" || mi.mediaType === "tv") &&
        mi.tmdbId != null
      );
    })
    .slice(0, MOVIE_TV_ENRICH_CAP);
  const ratingsByMediaItem = new Map<
    string,
    {
      tmdbRating: number | null;
      imdbRating: string | null;
      rottenTomatoes: string | null;
      personalScore: number | null;
    }
  >();

  const personalByMediaItem = new Map<string, number>();
  if (mediaItemIds.length > 0) {
    const personalRows = await prisma.rating.findMany({
      where: {
        userId: session.user.id,
        mediaItemId: { in: mediaItemIds },
      },
      select: { mediaItemId: true, score: true },
    });
    for (const row of personalRows) {
      if (row.score > 0) personalByMediaItem.set(row.mediaItemId, row.score);
    }
  }

  for (const item of feedItems) {
    const mi = mediaItemMap.get(item.mediaItemId);
    const personalScore = personalByMediaItem.get(item.mediaItemId) ?? null;
    if (
      mi != null &&
      (mi.mediaType === "movie" || mi.mediaType === "tv")
    ) {
      ratingsByMediaItem.set(item.mediaItemId, {
        tmdbRating: mi.rating != null && mi.rating > 0 ? mi.rating : null,
        imdbRating: null,
        rottenTomatoes: null,
        personalScore,
      });
    } else if (personalScore != null) {
      ratingsByMediaItem.set(item.mediaItemId, {
        tmdbRating: null,
        imdbRating: null,
        rottenTomatoes: null,
        personalScore,
      });
    }
  }

  // Filmography stubs often left rating=0. Refresh community scores from
  // TMDB for the same recent movie/tv window we already enrich for OMDb.
  if (recentMovieTv.length > 0) {
    const backfilled = await backfillTmdbCommunityRatings(
      recentMovieTv.map((it) => {
        const mi = mediaItemMap.get(it.mediaItemId)!;
        return {
          mediaItemId: it.mediaItemId,
          tmdbId: mi.tmdbId!,
          mediaType: mi.mediaType as "movie" | "tv",
          rating: mi.rating,
        };
      }),
      MOVIE_TV_ENRICH_CAP
    );
    for (const [mediaItemId, score] of backfilled) {
      const prev = ratingsByMediaItem.get(mediaItemId);
      ratingsByMediaItem.set(mediaItemId, {
        tmdbRating: score,
        imdbRating: prev?.imdbRating ?? null,
        rottenTomatoes: prev?.rottenTomatoes ?? null,
        personalScore: prev?.personalScore ?? personalByMediaItem.get(mediaItemId) ?? null,
      });
      const mi = mediaItemMap.get(mediaItemId);
      if (mi) mi.rating = score;
    }
  }

  if (recentMovieTv.length > 0) {
    const enriched = await enrichManyWithRatings(
      recentMovieTv.map((it) => {
        const mi = mediaItemMap.get(it.mediaItemId)!;
        return {
          tmdbId: mi.tmdbId!,
          mediaType: mi.mediaType as "movie" | "tv",
          rating: mi.rating != null && mi.rating > 0 ? mi.rating : null,
          imdbRating: null,
          rottenTomatoes: null,
        };
      })
    );
    enriched.forEach((row, i) => {
      const it = recentMovieTv[i];
      const mi = mediaItemMap.get(it.mediaItemId);
      const prev = ratingsByMediaItem.get(it.mediaItemId);
      const tmdbRating =
        mi?.rating != null && mi.rating > 0
          ? mi.rating
          : prev?.tmdbRating ?? null;
      ratingsByMediaItem.set(it.mediaItemId, {
        tmdbRating,
        imdbRating: row.imdbRating ?? null,
        rottenTomatoes: row.rottenTomatoes ?? null,
        personalScore: prev?.personalScore ?? personalByMediaItem.get(it.mediaItemId) ?? null,
      });
    });
  }

  // Build the year → month → items two-level tree used by the sidebar
  // and the right-side floating scrollnav. Years and months are sorted
  // descending (newest first) so the most recent activity is on top.
  const yearMap = new Map<number, Map<number, FeedItem[]>>();
  for (const item of feedItems) {
    const y = item.at.getFullYear();
    const m = item.at.getMonth();
    let monthMap = yearMap.get(y);
    if (!monthMap) {
      monthMap = new Map();
      yearMap.set(y, monthMap);
    }
    let bucket = monthMap.get(m);
    if (!bucket) {
      bucket = [];
      monthMap.set(m, bucket);
    }
    bucket.push(item);
  }
  const yearGroups: HistoryYearGroup[] = Array.from(yearMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, monthMap]) => {
      const months: HistoryMonthGroup[] = Array.from(monthMap.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([month, items]) => ({
          month,
          anchor: `y${year}-m${String(month).padStart(2, "0")}`,
          items,
          count: items.length,
        }));
      const count = months.reduce((sum, m) => sum + m.count, 0);
      return {
        year,
        anchor: `y${year}`,
        months,
        count,
      };
    });

  // Per-kind delete wiring. The unified feed prefixes every row id with a
  // kind tag ("movie-", "tv-", "anime-", "manga-", "book-", "game-"); we
  // strip that here so each server action receives the raw row id. Each
  // kind maps to a different delete action because the underlying tables
  // differ (`movie-` is `watchHistory`, `tv-`/`anime-` share
  // `episodeProgress`, and `manga-`/`book-`/`game-` each have their own
  // progress table).
  //
  // We render the forms up-front (one per item) and stash the resulting
  // ReactNode in a map keyed by the unified feed id. The client island
  // receives that map so it can splice the matching node next to each
  // row without ever importing a server action itself.
  const deleteLabel = t("deleteEntry");
  const actionsByItemId: Record<string, React.ReactNode> = {};
  for (const item of feedItems) {
    actionsByItemId[item.id] = renderDeleteAction(item, deleteLabel);
  }

  const labels: HistoryLabels = {
    sidebarTitle: t("sidebarTitle"),
    // Pass format patterns (not functions) — client components cannot
    // receive functions across the RSC boundary (causes a 500).
    collapseYear: String(t.raw("collapseYear")),
    expandYear: String(t.raw("expandYear")),
    collapseMonth: String(t.raw("collapseMonth")),
    expandMonth: String(t.raw("expandMonth")),
    jumpTo: t("jumpTo"),
  };

  // Pre-resolve kind/type labels as plain string maps (same RSC rule).
  const KIND_KEYS = [
    "movie_watched",
    "tv_episode",
    "anime_episode",
    "manga_chapter",
    "book_progress_reading",
    "book_progress_finished",
    "book_progress_dnf",
    "book_progress_want",
    "game_progress_want",
    "game_progress_playing",
    "game_progress_completed",
    "game_progress_backlog",
    "game_progress_dropped",
    "rating",
  ] as const;
  const kindLabels: Record<string, string> = {};
  for (const k of KIND_KEYS) {
    try {
      kindLabels[k] = tFeedKind(k);
    } catch {
      kindLabels[k] = k;
    }
  }
  const TYPE_KEYS = ["movie", "tv", "anime", "manga", "book", "game"] as const;
  const typeLabels: Record<string, string> = {};
  for (const k of TYPE_KEYS) {
    typeLabels[k] = tc(`kind.${k}`);
  }

  const emptyText =
    filterType === "all" ? tFeed("empty") : t(`emptyByKind.${filterType}`);

  return (
    <div className="min-w-0 space-y-6 overflow-x-clip">
      <TypeTabsBar basePath="/history" active={filterType} />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">
            {filterType === "all"
              ? t("title")
              : t(`titleByKind.${filterType}`)}
          </h1>
          <p className="mt-1 text-muted-foreground">
            {t("watched", { count: feedItems.length })} · {t(reviews.length === 1 ? "reviews" : "reviewsPlural", { count: reviews.length })}
          </p>
        </div>
      </header>

      {range === "month" && (
        <p className="rounded-md border border-border bg-card/50 px-3 py-2 text-xs text-muted-foreground">
          {t("rangeMonthBanner")}
        </p>
      )}

      {/* Timeline with left sidebar (year/month tree) and right scrollnav. */}
      <HistoryLayout
        groups={yearGroups}
        locale={locale}
        labels={labels}
        ratingsByMediaItem={Object.fromEntries(ratingsByMediaItem)}
        actionsByItemId={actionsByItemId}
        kindLabels={kindLabels}
        typeLabels={typeLabels}
        emptyText={emptyText}
      />

      {/* Reviews */}
      <section className="space-y-4">
        <h2 className="font-serif text-2xl">{t("yourReviews")}</h2>
        {reviews.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
            {t("noReviews")}
          </div>
        ) : (
          <ul className="space-y-4">
            {reviews.map((r) => {
              const href =
                r.mediaItem.mediaType === "tv"
                  ? `/shows/${r.mediaItem.tmdbId}`
                  : r.mediaItem.mediaType === "anime"
                    ? `/anime/${r.mediaItem.sourceId ?? r.mediaItem.tmdbId}`
                    : r.mediaItem.mediaType === "manga"
                      ? `/manga/${r.mediaItem.sourceId ?? r.mediaItem.tmdbId}`
                      : r.mediaItem.mediaType === "book"
                        ? `/books/${encodeURIComponent(r.mediaItem.sourceId ?? "")}`
                        : r.mediaItem.mediaType === "game"
                          ? `/games/${r.mediaItem.sourceId ?? r.mediaItem.tmdbId}`
                          : `/movies/${r.mediaItem.tmdbId}`;
              return (
                <li key={r.id} className="rounded-lg border border-border bg-card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={href} className="font-serif text-lg hover:text-primary">
                      {r.mediaItem.title}
                    </Link>
                    <form
                      action={async () => {
                        "use server";
                        await deleteReview({ reviewId: r.id });
                      }}
                    >
                      <Button variant="ghost" size="icon" type="submit">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </form>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                    {r.body}
                  </p>
                  <p className="mt-3 text-xs text-muted-foreground">
                    {r.createdAt.toLocaleString()}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function renderDeleteAction(item: FeedItem, label: string): React.ReactNode {
  // The strip logic is intentionally a module-level helper, not a local
  // arrow inside this component: any function captured (directly OR
  // transitively) by an inline `"use server"` closure is treated as a
  // client function by Next.js's RSC serializer, which throws
  // "Functions cannot be passed directly to Client Components" at the
  // first render of the page. By keeping `stripPrefix` at module scope
  // the inline action only sees the pre-resolved string (`rawId`),
  // which doesn't require serialization of a function reference.
  switch (item.kind) {
    case "movie_watched": {
      const rawId = stripPrefix("movie-", item.id);
      return (
        <form
          action={async () => {
            "use server";
            try {
              await deleteHistoryEntry({ id: rawId });
            } catch (err) {
              throw err;
            }
          }}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            aria-label={label}
            title={label}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      );
    }
    case "tv_episode": {
      const rawId = stripPrefix("tv-", item.id);
      return (
        <form
          action={async () => {
            "use server";
            try {
              await deleteEpisodeProgress({ id: rawId });
            } catch (err) {
              throw err;
            }
          }}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            aria-label={label}
            title={label}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      );
    }
    case "anime_episode": {
      const rawId = stripPrefix("anime-", item.id);
      return (
        <form
          action={async () => {
            "use server";
            try {
              await deleteEpisodeProgress({ id: rawId });
            } catch (err) {
              throw err;
            }
          }}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            aria-label={label}
            title={label}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      );
    }
    case "manga_chapter": {
      const rawId = stripPrefix("manga-", item.id);
      return (
        <form
          action={async () => {
            "use server";
            try {
              await deleteMangaProgress({ id: rawId });
            } catch (err) {
              throw err;
            }
          }}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            aria-label={label}
            title={label}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      );
    }
    case "book_progress": {
      const rawId = stripPrefix("book-", item.id);
      return (
        <form
          action={async () => {
            "use server";
            try {
              await deleteBookProgress({ id: rawId });
            } catch (err) {
              throw err;
            }
          }}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            aria-label={label}
            title={label}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      );
    }
    case "game_progress": {
      const rawId = stripPrefix("game-", item.id);
      return (
        <form
          action={async () => {
            "use server";
            try {
              await deleteGameProgress({ id: rawId });
            } catch (err) {
              throw err;
            }
          }}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            aria-label={label}
            title={label}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      );
    }
    case "rating":
      // Ratings live on the `Rating` table and aren't part of the
      // "delete this progress row" surface. Surfacing a delete here
      // would conflict with `deleteRating` (a separate flow).
      return null;
  }
}

/** Start of the current calendar month, local time. */
function startOfThisMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
}
