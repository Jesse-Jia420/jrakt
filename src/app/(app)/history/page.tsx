import { redirect } from "next/navigation";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deleteReview } from "../actions";
import { Button } from "@/components/ui/button";
import { FeedRow } from "@/components/feed/feed-row";
import { getUnifiedFeed } from "@/lib/feed";
import type { MediaKind } from "@/lib/media";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";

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

async function filterAction(formData: FormData) {
  "use server";
  const type = String(formData.get("type") ?? "all");
  if (type === "all") {
    redirect("/history");
  } else {
    redirect(`/history?type=${encodeURIComponent(type)}`);
  }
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
  const tCommon = await getTranslations("common");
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

  const tType = (key: string) => tCommon(`kind.${key}`);

  return (
    <div className="space-y-12">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-muted-foreground">
            {t("watched", { count: feedItems.length })} · {t(reviews.length === 1 ? "reviews" : "reviewsPlural", { count: reviews.length })}
          </p>
        </div>
        <form action={filterAction} className="flex flex-wrap items-center gap-2 text-sm">
          <label className="text-muted-foreground">{tFeed("filterLabel")}:</label>
          <select
            name="type"
            defaultValue={filterType}
            className="h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            {ALLOWED_TYPES.map((opt) => (
              <option key={opt} value={opt}>
                {opt === "all" ? tFeed("filterAll") : tType(opt)}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" variant="outline">
            {tc("save")}
          </Button>
        </form>
      </header>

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