import { notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { detail as anilistDetail, normalizeAniList } from "@/lib/sources/anilist";
import { cacheAniListItem } from "@/app/(app)/anime/actions";
import { AnimeActions } from "@/components/anime/anime-actions";
import { AnimeProgressPanel } from "@/components/anime/anime-progress-panel";
import { isInDefaultList } from "@/lib/default-lists";
import { BackButton } from "@/components/nav/back-button";

export const dynamic = "force-dynamic";

export default async function AnimeDetailPage({ params }: { params: { id: string } }) {
  const anilistId = Number(params.id);
  if (!Number.isFinite(anilistId)) notFound();
  const t = await getTranslations("anime");
  const tc = await getTranslations("common");

  let detail;
  try {
    detail = await anilistDetail(anilistId, "ANIME");
  } catch {
    notFound();
  }

  const normalized = normalizeAniList(detail, "anime");
  const cached = await cacheAniListItem({
    anilistId: detail.id,
    mediaType: "anime",
    title: normalized.title,
    originalTitle: normalized.originalTitle,
    overview: normalized.overview,
    posterPath: normalized.posterPath,
    backdropPath: normalized.backdropPath,
    releaseDate: normalized.releaseDate,
    year: normalized.year,
    runtime: normalized.runtime,
    rating: normalized.rating,
    popularity: normalized.popularity,
    genres: normalized.genres,
    metadata: {
      episodes: normalized.episodes,
      duration: normalized.runtime,
      status: normalized.status,
      format: normalized.format,
      season: normalized.season,
      seasonYear: normalized.seasonYear,
      studios: normalized.studios,
      synonyms: normalized.synonyms,
    },
  });

  const session = await auth();
  let inWatchlist = false;
  let watched = false;
  let watchedEpisodes = 0;
  let rating: number | null = null;
  let status: string = "planning";
  let note: string | null = null;

  if (session?.user?.id) {
    const [inDefault, rate, ss, noteRow] = await Promise.all([
      isInDefaultList({ userId: session.user.id, kind: "anime", mediaItemId: cached.id }),
      prisma.rating.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: cached.id } },
      }),
      prisma.showStatus.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: cached.id } },
      }),
      prisma.mediaItemNote.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: cached.id } },
      }),
    ]);
    inWatchlist = inDefault;
    watchedEpisodes = await prisma.episodeProgress.count({
      where: { userId: session.user.id, mediaItemId: cached.id, seasonNumber: 0 },
    });
    watched = watchedEpisodes > 0;
    rating = rate?.score ?? null;
    status = ss?.status ?? "planning";
    note = noteRow?.body ?? null;
  }

  return (
    <article className="space-y-8">
      <div className="sticky top-2 z-10 -mx-1">
        <BackButton fallbackHref="/library?type=anime" />
      </div>
      <div className="relative -mx-4 overflow-hidden sm:mx-0 sm:rounded-lg">
        {normalized.backdropPath && (
          <div className="absolute inset-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={normalized.backdropPath}
              alt=""
              className="h-full w-full object-cover opacity-40"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
          </div>
        )}
        <div className="relative grid gap-6 p-4 sm:p-6 md:grid-cols-[200px_1fr] md:gap-8 md:p-10">
          <div className="poster-aspect relative mx-auto w-40 overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/10 poster-shadow sm:mx-0 sm:w-48 md:w-full">
            {normalized.posterPath && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={normalized.posterPath}
                alt={normalized.title}
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("kind")} · {normalized.releaseDate?.slice(0, 4) ?? "—"}
              {normalized.episodes ? ` · ${normalized.episodes} ${t("episodes")}` : ""}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">
              {normalized.title}
            </h1>
            {normalized.originalTitle && normalized.originalTitle !== normalized.title && (
              <p className="mt-1 italic text-muted-foreground">{normalized.originalTitle}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {normalized.rating != null && normalized.rating > 0 && (
                <span>★ {normalized.rating.toFixed(1)}</span>
              )}
              {normalized.studios.length > 0 && (
                <span>{normalized.studios.join(", ")}</span>
              )}
              {normalized.genres.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {normalized.genres.slice(0, 4).map((g) => (
                    <span key={g} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                      {g}
                    </span>
                  ))}
                </span>
              )}
            </div>

            {session?.user ? (
              <div className="mt-6">
                <AnimeActions
                  anilistId={detail.id}
                  inWatchlist={inWatchlist}
                  watched={watched}
                  rating={rating}
                  status={status}
                  episodes={normalized.episodes ?? null}
                />
              </div>
            ) : (
              <p className="mt-6 text-sm text-muted-foreground">
                <Link href="/sign-in" className="text-primary underline">
                  {tc("signIn")}
                </Link>{" "}
                {t("signInToTrack")}
              </p>
            )}
          </div>
        </div>
      </div>

      {normalized.overview && (
        <section>
          <h2 className="font-serif text-xl">{tc("overview")}</h2>
          <p className="mt-2 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
            {normalized.overview}
          </p>
        </section>
      )}

      {session?.user?.id && (
        <AnimeProgressPanel
          anilistId={detail.id}
          episodes={normalized.episodes ?? null}
          watchedEpisodes={watchedEpisodes}
        />
      )}
    </article>
  );
}
