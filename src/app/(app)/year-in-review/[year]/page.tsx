import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeYearInReview } from "@/lib/year-in-review";
import { tmdbImage } from "@/lib/utils";
import { getTranslations } from "next-intl/server";
import { excludeInProgressStatus } from "@/lib/status";

export const dynamic = "force-dynamic";

export default async function YearInReviewPage({
  params,
}: {
  params: { year: string };
}) {
  const year = Number(params.year);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) notFound();

  const session = await auth();
  const t = await getTranslations("yearInReview");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const [history, ratings] = await Promise.all([
    prisma.watchHistory.findMany({
      where: {
        userId: session.user.id,
        status: excludeInProgressStatus(),
        watchedAt: {
          gte: new Date(Date.UTC(year, 0, 1)),
          lt: new Date(Date.UTC(year + 1, 0, 1)),
        },
      },
      include: { mediaItem: true },
    }),
    prisma.rating.findMany({
      where: { userId: session.user.id },
      include: { mediaItem: true },
    }),
  ]);

  const review = computeYearInReview(
    year,
    history.map((h) => ({
      watchedAt: h.watchedAt,
      mediaItem: {
        id: h.mediaItem.id,
        tmdbId: h.mediaItem.tmdbId,
        mediaType: h.mediaItem.mediaType,
        title: h.mediaItem.title,
        posterPath: h.mediaItem.posterPath,
        genres: h.mediaItem.genres,
        year: h.mediaItem.year,
        releaseDate: h.mediaItem.releaseDate,
      },
    })),
    ratings.map((r) => ({
      score: r.score,
      mediaItemId: r.mediaItemId,
      mediaItem: {
        id: r.mediaItem.id,
        tmdbId: r.mediaItem.tmdbId,
        mediaType: r.mediaItem.mediaType,
        title: r.mediaItem.title,
        posterPath: r.mediaItem.posterPath,
        year: r.mediaItem.year,
      },
    }))
  );

  const poster = review.numberOne
    ? tmdbImage(review.numberOne.posterPath, "w500")
    : null;

  return (
    <div className="-mx-4 md:mx-0">
      <Story
        kicker={t("kicker")}
        title={t("title", { year })}
        body={t("intro", { name: session.user.name ?? t("you") })}
      />

      <Story
        kicker={t("totalKicker")}
        title={String(review.totalWatched)}
        body={t("totalBody", {
          unique: review.uniqueTitles,
          avg: review.avgRating?.toFixed(1) ?? "—",
        })}
      />

      <Story
        kicker={t("busiestKicker")}
        title={review.busiestMonth?.label ?? "—"}
        body={
          review.busiestMonth
            ? t("busiestBody", { count: review.busiestMonth.count })
            : t("emptySection")
        }
      />

      <Story
        kicker={t("streakKicker")}
        title={t("streakTitle", { days: review.longestStreak })}
        body={t("streakBody")}
      />

      <Story
        kicker={t("genresKicker")}
        title={review.topGenres[0]?.genre ?? "—"}
        body={
          review.topGenres.length
            ? review.topGenres.map((g) => `${g.genre} (${g.count})`).join(" · ")
            : t("emptySection")
        }
      />

      <Story
        kicker={t("decadesKicker")}
        title={review.decadeBalance[0]?.decade ?? "—"}
        body={
          review.decadeBalance.length
            ? review.decadeBalance.map((d) => `${d.decade}: ${d.count}`).join(" · ")
            : t("emptySection")
        }
      />

      <section className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-ink-900 via-background to-background px-6 py-16 text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">
          {t("numberOneKicker")}
        </p>
        {review.numberOne ? (
          <>
            {poster && (
              <div className="relative mt-8 h-72 w-48 overflow-hidden rounded-md shadow-2xl ring-1 ring-white/10">
                <Image src={poster} alt="" fill sizes="192px" className="object-cover" />
              </div>
            )}
            <h2 className="mt-8 font-serif text-4xl sm:text-5xl">{review.numberOne.title}</h2>
            <p className="mt-3 text-muted-foreground">
              {t("numberOneBody", {
                score: review.numberOne.score,
                year: review.numberOne.year ?? "—",
              })}
            </p>
            <Link
              href={
                review.numberOne.mediaType === "tv"
                  ? `/shows/${review.numberOne.tmdbId}`
                  : `/movies/${review.numberOne.tmdbId}`
              }
              className="mt-8 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
            >
              {t("openTitle")}
            </Link>
          </>
        ) : (
          <p className="mt-6 max-w-md text-muted-foreground">{t("noNumberOne")}</p>
        )}
        <Link href="/stats" className="mt-10 text-sm text-muted-foreground underline">
          {t("backToStats")}
        </Link>
      </section>
    </div>
  );
}

function Story({
  kicker,
  title,
  body,
}: {
  kicker: string;
  title: string;
  body: string;
}) {
  return (
    <section className="flex min-h-[100dvh] flex-col items-center justify-center bg-gradient-to-b from-background via-card/30 to-background px-6 py-16 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">{kicker}</p>
      <h2 className="mt-6 max-w-3xl font-serif text-5xl leading-tight sm:text-6xl">{title}</h2>
      <p className="mt-6 max-w-xl text-base text-muted-foreground sm:text-lg">{body}</p>
    </section>
  );
}
