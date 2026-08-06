import { Trash2 } from "lucide-react";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deleteHistoryEntry, deleteReview } from "../actions";
import { FeedRow } from "@/components/feed/feed-row";
import { getUnifiedFeed, type FeedItem } from "@/lib/feed";
import type { MediaKind } from "@/lib/media";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { TypeTabs } from "@/components/nav/type-tabs";
import { Button } from "@/components/ui/button";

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
  return (ALLOWED_TYPES as ReadonlyArray<string>).includes(value ?? "all")
    ? (value as MediaKind | "all")
    : "all";
}

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: { type?: string };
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

  const filterType = normalizeType(searchParams.type);

  const [feedItems, reviews] = await Promise.all([
    getUnifiedFeed(session.user.id, {
      mediaType: filterType,
      limit: 250,
      kinds: ["movie_watched", "tv_episode", "anime_episode", "manga_chapter", "book_progress", "game_progress"],
    }),
    prisma.review.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      include: { mediaItem: true },
      take: 50,
    }),
  ]);

  // Group feed by date (YYYY-MM-DD).
  const grouped: Record<string, typeof feedItems> = {};
  for (const item of feedItems) {
    const key = item.at.toISOString().slice(0, 10);
    grouped[key] ??= [];
    grouped[key].push(item);
  }
  const dateKeys = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  const tType = (key: string) => tc(`kind.${key}`);

  // Map feed-kind → delete strategy. Only `movie_watched` rows live in
  // `prisma.watchHistory` and can be removed via `deleteHistoryEntry`.
  // TV / anime / manga / book / game progress live in their own tables and
  // are intentionally not deletable from this surface.
  const canDeleteFromHistory = (item: FeedItem): item is FeedItem & { kind: "movie_watched" } =>
    item.kind === "movie_watched";
  // The unified feed prefixes the underlying WatchHistory id with "movie-".
  const unwrapWatchHistoryId = (item: FeedItem): string =>
    item.id.startsWith("movie-") ? item.id.slice("movie-".length) : item.id;

  return (
    <div className="space-y-12">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-muted-foreground">
            {t("watched", { count: feedItems.length })} · {t(reviews.length === 1 ? "reviews" : "reviewsPlural", { count: reviews.length })}
          </p>
        </div>
      </header>

      <div className="-mx-1 rounded-md bg-background/85 px-1 py-1 backdrop-blur">
        <TypeTabs basePath="/history" active={filterType} />
      </div>

      {/* Timeline */}
      <section className="space-y-8">
        {dateKeys.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {tFeed("empty")}
          </div>
        ) : (
          dateKeys.map((date) => (
            <div key={date}>
              <h2 className="mb-3 font-serif text-xl">
                {new Date(date).toLocaleDateString(dateLocale(locale), {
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
                    actions={
                      canDeleteFromHistory(item) ? (
                        <form
                          action={async () => {
                            "use server";
                            try {
                              await deleteHistoryEntry({
                                id: unwrapWatchHistoryId(item),
                              });
                            } catch (err) {
                              const message =
                                err instanceof Error ? err.message : "unknown";
                              throw new Error(
                                t("deleteFailed", { error: message }),
                              );
                            }
                          }}
                        >
                          <Button
                            variant="ghost"
                            size="icon"
                            type="submit"
                            aria-label={t("deleteEntry")}
                            title={t("deleteEntry")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </form>
                      ) : null
                    }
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
