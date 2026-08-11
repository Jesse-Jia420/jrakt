import { notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { parseMediaItemExtras } from "@/lib/cache/media-item-extras";
import { loadMediaItemCredits } from "@/lib/person-cache";
import { AnimeActions } from "@/components/anime/anime-actions";
import { AnimeProgressPanel } from "@/components/anime/anime-progress-panel";
import { AuthorRow } from "@/components/media/author-row";
import { isInDefaultList } from "@/lib/default-lists";
import { BackButton } from "@/components/nav/back-button";

export const dynamic = "force-dynamic";

export default async function AnimeDetailPage({ params }: { params: { id: string } }) {
  const anilistId = Number(params.id);
  if (!Number.isFinite(anilistId)) notFound();
  const t = await getTranslations("anime");
  const tc = await getTranslations("common");

  // Local-first read: prefer the cached MediaItem; only hit AniList on miss.
  // All AniList-specific extras (studios, episodes, status, format, season…)
  // live in MediaItem.metadata as JSON — parsed via parseMediaItemExtras().
  const { item: local } = await getOrFetchMediaItem("anilist", String(anilistId), "anime");
  if (!local) notFound();
  const extras = parseMediaItemExtras(local);

  const session = await auth();
  let inWatchlist = false;
  let watched = false;
  let watchedEpisodes = 0;
  let rating: number | null = null;
  let status: string = "planning";
  let note: string | null = null;

  // Pull cast & crew from local Credit cache. Best-effort: a Credit fetch
  // failure shouldn't break the page render.
  let credits: Awaited<ReturnType<typeof loadMediaItemCredits>> = [];
  try {
    credits = await loadMediaItemCredits(local.id);
  } catch {
    credits = [];
  }

  if (session?.user?.id) {
    const [inDefault, rate, ss, noteRow] = await Promise.all([
      isInDefaultList({ userId: session.user.id, kind: "anime", mediaItemId: local.id }),
      prisma.rating.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.showStatus.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.mediaItemNote.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
    ]);
    inWatchlist = inDefault;
    watchedEpisodes = await prisma.episodeProgress.count({
      where: { userId: session.user.id, mediaItemId: local.id, seasonNumber: 0 },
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
        {local.backdropPath && (
          <div className="absolute inset-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={local.backdropPath}
              alt=""
              className="h-full w-full object-cover opacity-40"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
          </div>
        )}
        <div className="relative grid gap-6 p-4 sm:p-6 md:grid-cols-[200px_1fr] md:gap-8 md:p-10">
          <div className="poster-aspect relative mx-auto w-40 overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/10 poster-shadow sm:mx-0 sm:w-48 md:w-full">
            {local.posterPath && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={local.posterPath}
                alt={local.title}
                className="h-full w-50 full object-cover"
              />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("kind")} · {local.releaseDate?.slice(0, 4) ?? "—"}
              {extras.episodes != null ? ` · ${extras.episodes} ${t("episodes")}` : ""}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">
              {local.title}
            </h1>
            {local.originalTitle && local.originalTitle !== local.title && (
              <p className="mt-1 italic text-muted-foreground">{local.originalTitle}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {local.rating != null && local.rating > 0 && (
                <span>★ {local.rating.toFixed(1)}</span>
              )}
              {extras.studios.length > 0 && (
                <span>{extras.studios.join(", ")}</span>
              )}
              {extras.genres.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {extras.genres.slice(0, 4).map((g) => (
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
                  anilistId={anilistId}
                  inWatchlist={inWatchlist}
                  watched={watched}
                  rating={rating}
                  status={status}
                  episodes={extras.episodes ?? null}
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

      {local.overview && (
        <section>
          <h2 className="font-serif text-xl">{tc("overview")}</h2>
          <p className="mt-2 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
            {local.overview}
          </p>
        </section>
      )}

      {credits.length > 0 && (
        <AuthorRow
          credits={credits}
          labels={{
            sectionTitle: tc("castAndCrew"),
            director: tc("director"),
            actor: tc("actor"),
            writer: tc("writer"),
            more: tc("more"),
          }}
        />
      )}

      {session?.user?.id && (
        <AnimeProgressPanel
          anilistId={anilistId}
          episodes={extras.episodes ?? null}
          watchedEpisodes={watchedEpisodes}
        />
      )}
    </article>
  );
}