import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Star, Trash2 } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deleteReview } from "../actions";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { tmdbImage } from "@/lib/utils";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";

export default async function HistoryPage() {
  const session = await auth();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("history");
  const tc = await getTranslations("common");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const [history, reviews] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId: session.user.id },
      orderBy: { watchedAt: "desc" },
      include: { mediaItem: true },
      take: 200,
    }),
    prisma.review.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      include: { mediaItem: true },
      take: 50,
    }),
  ]);

  // Group history by date (YYYY-MM-DD)
  const grouped: Record<string, typeof history> = {};
  for (const h of history) {
    const key = h.watchedAt.toISOString().slice(0, 10);
    grouped[key] ??= [];
    grouped[key].push(h);
  }
  const dateKeys = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  return (
    <div className="space-y-12">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">
          {t("watched", { count: history.length })} · {t(history.length === 1 ? "reviews" : "reviewsPlural", { count: reviews.length })}
        </p>
      </header>

      {/* Timeline */}
      <section className="space-y-8">
        {dateKeys.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            Nothing watched yet. Mark a movie as watched on its detail page.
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
                {grouped[date].map((h) => {
                  const href =
                    h.mediaItem.mediaType === "tv"
                      ? `/shows/${h.mediaItem.tmdbId}`
                      : `/movies/${h.mediaItem.tmdbId}`;
                  const poster = tmdbImage(h.mediaItem.posterPath, "w185");
                  return (
                    <li
                      key={h.id}
                      className="flex items-center gap-4 rounded-lg border border-border bg-card p-3"
                    >
                      <Link href={href} className="flex items-center gap-4 flex-1 min-w-0">
                        <div className="relative h-20 w-14 flex-none overflow-hidden rounded bg-ink-800">
                          {poster && (
                            <Image
                              src={poster}
                              alt={h.mediaItem.title}
                              fill
                              sizes="56px"
                              className="object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate font-medium">{h.mediaItem.title}</h3>
                          <p className="text-xs text-muted-foreground">
                            {h.mediaItem.mediaType === "tv" ? "TV" : "Movie"} · {h.mediaItem.releaseDate?.slice(0, 4) ?? "—"}
                          </p>
                        </div>
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {formatDistanceToNow(h.watchedAt, { addSuffix: true })}
                      </span>
                    </li>
                  );
                })}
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