import Image from "next/image";
import { notFound } from "next/navigation";
import { tmdb } from "@/lib/tmdb";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MediaActions } from "@/components/media/media-actions";
import { NoteEditor } from "@/components/media/note-editor";
import { WatchProviders } from "@/components/media/watch-providers";
import { StatusPill } from "@/components/media/status-pill";
import { AuthorRow } from "@/components/media/author-row";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { afterCacheTmdbImages } from "@/lib/cache/after-image-cache";
import { isInDefaultList } from "@/lib/default-lists";
import { formatYear, tmdbImage } from "@/lib/utils";
import { DEFAULT_STATUS, isStatus } from "@/lib/status";
import { loadMediaItemCredits, persistMovieCredits } from "@/lib/person-cache";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Star, Clock } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function MovieDetailPage({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) notFound();

  const t = await getTranslations("common");

  // Local-first read: prefer the cached MediaItem; only hit TMDB on miss.
  // `detail` (raw TMDB payload) is still fetched below for fields MediaItem
  // doesn't carry (tagline, runtime, vote_count, release_date). The plan
  // explicitly leaves that "secondary metadata" call in this PR.
  const { item: local } = await getOrFetchMediaItem("tmdb", String(id), "movie");
  if (!local) notFound();

  let detail;
  try {
    detail = await tmdb.movieDetail(id);
  } catch {
    notFound();
  }

  // Fire-and-forget local image cache for this TMDB item.
  afterCacheTmdbImages(local, "movie");

  const session = await auth();

  let inWatchlist = false;
  let watched = false;
  let rating: number | null = null;
  let review: string | null = null;
  let note: string | null = null;
  let watchCountry = "US";
  let status = DEFAULT_STATUS;

  if (session?.user?.id) {
    const [inDefault, hist, rate, rev, user, mediaNote, override, recentHist] = await Promise.all([
      isInDefaultList({ userId: session.user.id, kind: "movie", mediaItemId: local.id }),
      prisma.watchHistory.findFirst({
        where: { userId: session.user.id, mediaItemId: local.id },
        orderBy: { watchedAt: "desc" },
      }),
      prisma.rating.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.review.findFirst({
        where: { userId: session.user.id, mediaItemId: local.id },
      }),
      prisma.user.findUnique({
        where: { id: session.user.id },
        select: { watchCountry: true },
      }),
      prisma.mediaItemNote.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.showStatus.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.watchHistory.findFirst({
        where: { userId: session.user.id, mediaItemId: local.id },
        orderBy: { watchedAt: "desc" },
        select: { status: true },
      }),
    ]);
    inWatchlist = inDefault;
    watched = !!hist;
    rating = rate?.score ?? null;
    review = rev?.body ?? null;
    note = mediaNote?.body ?? null;
    watchCountry = user?.watchCountry || "US";
    if (override && isStatus(override.status)) {
      status = override.status;
    } else if (recentHist && isStatus(recentHist.status)) {
      status = recentHist.status;
    }
  }

  // Image URLs — prefer the local-first resolver (poster+backdrop cached
  // WebP via /api/image/...) and fall back to the TMDB CDN URL on a fresh
  // visit before the background downloader has fired.
  const backdrop = tmdbImage(detail.backdrop_path, "w780");
  const poster = tmdbImage(detail.poster_path, "w500");
  const genres = detail.genres?.map((g) => g.name) ?? [];
  const year = formatYear(detail.release_date);

  // Pull cast & crew from the local Credit cache. If the cache is
  // empty (first visit, never indexed), kick off a one-shot ingest
  // from TMDB in the background — render proceeds immediately with
  // whatever credits are already in the local DB. The user sees an
  // empty AuthorRow for the first request; the next request (or page
  // reload) shows the populated row.
  const credits = await loadMediaItemCredits(local.id);
  if (credits.length === 0) {
    const ingestPromise = persistMovieCredits(local.id, id).catch(() => {
      /* swallow — best-effort ingest */
    });
    // Keep the promise alive past the response via Next's `unstable_after`.
    try {
      const after = (globalThis as { unstable_after?: (cb: () => Promise<unknown>) => void }).unstable_after;
      if (typeof after === "function") after(() => ingestPromise);
      else void ingestPromise;
    } catch {
      void ingestPromise;
    }
  }

  return (
    <article className="space-y-8">
      {/* Hero */}
      <div className="relative -mx-4 sm:mx-0 sm:rounded-lg">
        {backdrop && (
          <div className="absolute inset-0 overflow-hidden sm:rounded-lg">
            <Image
              src={backdrop}
              alt=""
              fill
              sizes="100vw"
              className="object-cover opacity-40"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
          </div>
        )}
        <div className="relative grid gap-6 p-4 sm:p-6 md:grid-cols-[200px_1fr] md:gap-8 md:p-10">
          <div className="poster-aspect relative mx-auto w-40 overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/10 poster-shadow sm:mx-0 sm:w-48 md:w-full">
            {poster && <Image src={poster} alt={detail.title ?? ""} fill sizes="(max-width: 768px) 192px, 200px" className="object-cover" />}
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("movie")} · {year}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">{detail.title}</h1>
            {detail.tagline && (
              <p className="mt-2 italic text-muted-foreground">{`"${detail.tagline}"`}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {detail.vote_average > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Star className="h-4 w-4 fill-accent text-accent" />
                  {detail.vote_average.toFixed(1)} ({detail.vote_count?.toLocaleString() ?? 0})
                </span>
              )}
              {detail.runtime && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-4 w-4" />
                  {Math.floor(detail.runtime / 60)}h {detail.runtime % 60}m
                </span>
              )}
              {genres.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {genres.map((g) => (
                    <span key={g} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                      {g}
                    </span>
                  ))}
                </span>
              )}
            </div>

            {session?.user ? (
              <div className="mt-6 space-y-3">
                <MediaActions
                  tmdbId={id}
                  mediaType="movie"
                  inWatchlist={inWatchlist}
                  watched={watched}
                  rating={rating}
                  review={review}
                />
                <div>
                  <StatusPill
                    tmdbId={id}
                    mediaType="movie"
                    current={status}
                    scope="movie"
                  />
                </div>
              </div>
            ) : (
              <p className="mt-6 text-sm text-muted-foreground">
                <Link href="/sign-in" className="text-primary underline">{t("signIn")}</Link> to track this film.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Overview */}
      {detail.overview && (
        <section>
          <h2 className="font-serif text-xl">{t("overview")}</h2>
          <p className="mt-2 max-w-3xl leading-relaxed text-muted-foreground">{detail.overview}</p>
        </section>
      )}

      {/* Cast & Crew */}
      {credits.length > 0 && (
        <AuthorRow
          credits={credits}
          labels={{
            sectionTitle: t("castAndCrew"),
            director: t("director"),
            actor: t("actor"),
            writer: t("writer"),
            more: t("more"),
          }}
        />
      )}

      <WatchProviders tmdbId={id} mediaType="movie" country={watchCountry} />

      {session?.user?.id && (
        <NoteEditor tmdbId={id} mediaType="movie" initialNote={note} />
      )}

      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">{t("debug")}</summary>
        <pre className="mt-2 overflow-auto rounded bg-card p-3 text-[10px]">
          {JSON.stringify(
            {
              id: local.id,
              title: local.title,
              posterPath: local.posterPath,
              backdropPath: local.backdropPath,
              year: local.year,
              rating: local.rating,
              freshnessUntil: local.freshnessUntil,
              localPosterPath: local.localPosterPath,
              localBackdropPath: local.localBackdropPath,
            },
            null,
            2
          )}
        </pre>
      </details>
    </article>
  );
}