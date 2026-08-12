import { Trash2 } from "lucide-react";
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
import { FeedRow } from "@/components/feed/feed-row";
import { getUnifiedFeed, type FeedItem } from "@/lib/feed";
import type { MediaKind } from "@/lib/media";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { TypeTabsBar } from "@/components/nav/type-tabs";
import { Button } from "@/components/ui/button";
import { resolveActiveType } from "@/lib/active-type";
import { localDateKey, parseLocalDateKey } from "@/lib/utils";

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

// Game history is "玩过" not "想过" — only show completed games. Adding
  // a game to your backlog / want list isn't history yet. Other types don't
  // need this: movies/tv use watchHistory.status (already excluded via
  // markScrobbleWatched's filtering), books use `finished` semantics in
  // /history by virtue of how book_progress rows are written, manga uses
  // chapter reads.
  const feedItems = filterType === "game"
    ? feedRaw.filter((it) => it.kind !== "game_progress" || it.gameStatus === "completed")
    : feedRaw;

  // Group feed by local calendar date (YYYY-MM-DD). Using UTC ISO slice
  // shifts evening/midnight local watches onto the previous day.
  const grouped: Record<string, typeof feedItems> = {};
  for (const item of feedItems) {
    const key = localDateKey(item.at);
    grouped[key] ??= [];
    grouped[key].push(item);
  }
  const dateKeys = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  const tType = (key: string) => tc(`kind.${key}`);

  // Per-kind delete wiring. The unified feed prefixes every row id with a
  // kind tag ("movie-", "tv-", "anime-", "manga-", "book-", "game-"); we
  // strip that here so each server action receives the raw row id. Each
  // kind maps to a different delete action because the underlying tables
  // differ (`movie-` is `watchHistory`, `tv-`/`anime-` share
  // `episodeProgress`, and `manga-`/`book-`/`game-` each have their own
  // progress table).
  //
  // The strip logic is intentionally a module-level helper, not a local
  // arrow inside this component: any function captured (directly OR
  // transitively) by an inline `"use server"` closure is treated as a
  // client function by Next.js's RSC serializer, which throws
  // "Functions cannot be passed directly to Client Components" at the
  // first render of the page. By keeping `stripPrefix` at module scope
  // the inline action only sees the pre-resolved string (`rawId`) and
  // the error message template (`failedMsgTemplate`), neither of which
  // require serialization of a function reference.

  const renderDeleteAction = (item: FeedItem): React.ReactNode => {
    const label = t("deleteEntry");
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
                const message =
                  err instanceof Error ? err.message : "unknown";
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
                const message =
                  err instanceof Error ? err.message : "unknown";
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
                const message =
                  err instanceof Error ? err.message : "unknown";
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
                const message =
                  err instanceof Error ? err.message : "unknown";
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
                const message =
                  err instanceof Error ? err.message : "unknown";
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
                const message =
                  err instanceof Error ? err.message : "unknown";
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
  };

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

      {/* Timeline */}
      <section className="space-y-8">
        {dateKeys.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {filterType === "all"
              ? tFeed("empty")
              : t(`emptyByKind.${filterType}`)}
          </div>
        ) : (
          dateKeys.map((date) => (
            <div key={date}>
              <h2 className="mb-3 font-serif text-xl">
                {parseLocalDateKey(date).toLocaleDateString(dateLocale(locale), {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </h2>
              <ul className="space-y-2">
                {grouped[date].map((item) => (
                  <FeedRow
                    key={item.id}
                    item={item}
                    locale={locale === "zh" ? "zh" : "en"}
                    tKind={(k) => tFeedKind(k)}
                    tType={tType}
                    actions={renderDeleteAction(item)}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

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

/** Start of the current calendar month, local time. */
function startOfThisMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
}
