import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { tmdb } from "@/lib/tmdb";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { EpisodeCard } from "@/components/shows/episode-card";
import { SeasonActions } from "@/components/shows/season-actions";
import { tmdbImage, mediaImage } from "@/lib/utils";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { getLocale } from "next-intl/server";

export const dynamic = "force-dynamic";

export default async function SeasonPage({
  params,
  searchParams,
}: {
  params: { id: string; n: string };
  searchParams: { highlight?: string };
}) {
  const tvId = Number(params.id);
  const seasonNumber = Number(params.n);
  if (!Number.isFinite(tvId) || !Number.isFinite(seasonNumber)) notFound();

  // Local-first: ensure the TV row is in the cache. On hit we read from
  // the row; on miss the dispatcher fetches + caches and we use the
  // metadata we already have. Either way no direct cacheMediaItem() call.
  const showResult = await getOrFetchMediaItem("tmdb", String(tvId), "tv");
  const local = showResult.item;
  if (!local) notFound();

  // Season/episode data is always fetched fresh from TMDB — it isn't
  // part of the local-first surface (changes weekly). The dispatcher's
  // job is the show row, not its episodes.
  let season;
  try {
    season = await tmdb.tvSeason(tvId, seasonNumber);
  } catch {
    notFound();
  }

  const session = await auth();

  // Load user's progress + ratings for this season.
  const watchedSet = new Set<string>();
  const ratings = new Map<string, number>();
  if (session?.user?.id && local) {
    const [progress, ratingsRows] = await Promise.all([
      prisma.episodeProgress.findMany({
        where: {
          userId: session.user.id,
          mediaItemId: local.id,
          seasonNumber,
        },
        select: { episodeNumber: true },
      }),
      prisma.episodeRating.findMany({
        where: {
          userId: session.user.id,
          mediaItemId: local.id,
          seasonNumber,
        },
        select: { episodeNumber: true, score: true },
      }),
    ]);
    for (const p of progress) watchedSet.add(String(p.episodeNumber));
    for (const r of ratingsRows) ratings.set(String(r.episodeNumber), r.score);
  }

  const t = await getTranslations("shows");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;

  const totalEpisodes = season.episodes.length;
  const watchedCount = watchedSet.size;
  const allWatched = totalEpisodes > 0 && watchedCount === totalEpisodes;
  const highlightEp = searchParams.highlight ? Number(searchParams.highlight) : null;

  const backdrop = mediaImage(local, "backdrop", "w780");

  return (
    <article className="space-y-8">
      <div className="relative -mx-4 sm:mx-0 sm:rounded-lg">
        {backdrop && (
          <div className="absolute inset-0 overflow-hidden sm:rounded-lg">
            <Image src={backdrop} alt="" fill sizes="100vw" className="object-cover opacity-30" />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
          </div>
        )}
        <div className="relative space-y-4 p-4 sm:p-6 md:p-10">
          <Link
            href={`/shows/${tvId}`}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            {t("backToShow")}
          </Link>
          <div>
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              <Link href={`/shows/${tvId}`} className="hover:text-foreground">
                {local.title}
              </Link>
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">
              {season.name || t("seasonN", { n: seasonNumber })}
            </h1>
            {season.overview && (
              <p className="mt-3 max-w-3xl leading-relaxed text-muted-foreground">
                {season.overview}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {season.air_date && (
                <span>{new Date(season.air_date).toLocaleDateString(dateLocale(locale), { year: "numeric", month: "long", day: "numeric" })}</span>
              )}
              <span>
                {t("episodesCount", { count: totalEpisodes })}
              </span>
              {session?.user?.id && local && (
                <span
                  className={
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium " +
                    (allWatched
                      ? "bg-leaf/20 text-leaf"
                      : watchedCount > 0
                      ? "bg-primary/20 text-primary"
                      : "bg-muted text-muted-foreground")
                  }
                >
                  {allWatched
                    ? t("allWatched")
                    : t("episodeCount", { watched: watchedCount, total: totalEpisodes })}
                </span>
              )}
            </div>
            {session?.user?.id && local && totalEpisodes > 0 && (
              <div className="mt-5">
                <SeasonActions
                  tmdbId={tvId}
                  seasonNumber={seasonNumber}
                  totalEpisodes={totalEpisodes}
                  watchedCount={watchedCount}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <section>
        {totalEpisodes === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {t("noEpisodes")}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
            {season.episodes.map((ep) => (
              <EpisodeCard
                key={ep.id}
                tmdbId={tvId}
                seasonNumber={ep.season_number}
                episodeNumber={ep.episode_number}
                name={ep.name}
                overview={ep.overview}
                stillPath={ep.still_path}
                airDate={ep.air_date}
                runtime={ep.runtime}
                watched={watchedSet.has(String(ep.episode_number))}
                rating={ratings.get(String(ep.episode_number)) ?? null}
                highlight={
                  highlightEp != null && Number.isFinite(highlightEp) && highlightEp === ep.episode_number
                }
              />
            ))}
          </div>
        )}
      </section>

      {!session?.user && (
        <p className="text-sm text-muted-foreground">
          <Link href="/sign-in" className="text-primary underline">
            {tc("signIn")}
          </Link>{" "}
          to track which episodes you have watched.
        </p>
      )}
    </article>
  );
}
