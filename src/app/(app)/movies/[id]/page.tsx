import Image from "next/image";
import { notFound } from "next/navigation";
import { tmdb } from "@/lib/tmdb";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MediaActions } from "@/components/media/media-actions";
import { NoteEditor } from "@/components/media/note-editor";
import { WatchProviders } from "@/components/media/watch-providers";
import { AuthorRow } from "@/components/media/author-row";
import { PosterRatingOverlay } from "@/components/ratings/source-badge";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { afterCacheTmdbImages } from "@/lib/cache/after-image-cache";
import { isInDefaultList } from "@/lib/default-lists";
import { formatYear, tmdbImage } from "@/lib/utils";
import { loadMediaItemCredits, persistMovieCredits } from "@/lib/person-cache";
import { getOmdbRatingsByImdbId } from "@/lib/omdb";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { Clock } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function MovieDetailPage({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) notFound();

  // Parallelize independent first-wave work: i18n, local cache, auth.
  const [t, localResult, session] = await Promise.all([
    getTranslations("common"),
    getOrFetchMediaItem("tmdb", String(id), "movie"),
    auth(),
  ]);
  const local = localResult.item;
  if (!local) notFound();

  // Fire-and-forget local image cache for this TMDB item.
  afterCacheTmdbImages(local, "movie");

  const imdbId = parseImdbId(local.metadata);
  const userId = session?.user?.id;

  // Second wave: TMDB detail, OMDb, credits, and per-user rows — all independent.
  const [detail, omdbRatings, credits, userBundle] = await Promise.all([
    tmdb.movieDetail(id).catch(() => null),
    imdbId ? getOmdbRatingsByImdbId(imdbId) : Promise.resolve(null),
    loadMediaItemCredits(local.id),
    userId
      ? Promise.all([
          isInDefaultList({ userId, kind: "movie", mediaItemId: local.id }),
          prisma.watchHistory.findFirst({
            where: { userId, mediaItemId: local.id },
            orderBy: { watchedAt: "desc" },
          }),
          prisma.rating.findUnique({
            where: { userId_mediaItemId: { userId, mediaItemId: local.id } },
          }),
          prisma.review.findFirst({
            where: { userId, mediaItemId: local.id },
          }),
          prisma.user.findUnique({
            where: { id: userId },
            select: { watchCountry: true },
          }),
          prisma.mediaItemNote.findUnique({
            where: { userId_mediaItemId: { userId, mediaItemId: local.id } },
          }),
          prisma.jellyfinConnection.findFirst({
            where: { userId, enabled: true },
            select: { serverUrl: true, apiKey: true },
          }),
        ])
      : Promise.resolve(null),
  ]);

  if (!detail) notFound();

  let inWatchlist = false;
  let watched = false;
  let rating: number | null = null;
  let review: string | null = null;
  let note: string | null = null;
  let watchCountry = "US";
  let jellyfinCredentials: { serverUrl: string; apiKey: string } | null = null;

  if (userBundle) {
    const [inDefault, hist, rate, rev, user, mediaNote, jellyfinConn] = userBundle;
    inWatchlist = inDefault;
    watched = !!hist;
    rating = rate?.score ?? null;
    review = rev?.body ?? null;
    note = mediaNote?.body ?? null;
    watchCountry = user?.watchCountry || "US";
    jellyfinCredentials = jellyfinConn
      ? { serverUrl: jellyfinConn.serverUrl, apiKey: jellyfinConn.apiKey }
      : null;
  }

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

  // Image URLs — prefer the local-first resolver (poster+backdrop cached
  // WebP via /api/image/...) and fall back to the TMDB CDN URL on a fresh
  // visit before the background downloader has fired.
  const backdrop = tmdbImage(detail.backdrop_path, "w780");
  const poster = tmdbImage(detail.poster_path, "w500");
  const genres = detail.genres?.map((g) => g.name) ?? [];
  const year = formatYear(detail.release_date);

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
            <PosterRatingOverlay
              tmdbScore={detail.vote_average ?? null}
              imdbRating={omdbRatings?.imdbRating ?? null}
              rottenTomatoes={omdbRatings?.rottenTomatoes ?? null}
              doubanHref={
                detail.title
                  ? `https://movie.douban.com/subject_search?search_text=${encodeURIComponent(detail.title)}&cat=1002`
                  : null
              }
              doubanTitle={detail.title ?? detail.original_title ?? ""}
              size="md"
            />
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

            {/* Scores live on the poster overlay (TMDB / IMDb / RT / 豆瓣). */}

            {session?.user ? (
              <div className="mt-6 space-y-3">
                <MediaActions
                  tmdbId={id}
                  mediaType="movie"
                  inWatchlist={inWatchlist}
                  watched={watched}
                  rating={rating}
                  review={review}
                  releaseDate={detail.release_date || null}
                />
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

      {/* Unified "Where to watch" — Jellyfin + TMDB streaming + trailers. */}
      <WatchProviders
        tmdbId={id}
        mediaType="movie"
        country={watchCountry}
        title={detail.title ?? detail.original_title ?? ""}
        jellyfin={jellyfinCredentials}
      />

      {session?.user?.id && (
        <NoteEditor tmdbId={id} mediaType="movie" initialNote={note} />
      )}

      </article>
  );
}

/**
 * Pull the IMDb id out of `MediaItem.metadata` JSON. TMDB's `movieDetail`
 * returns an `imdb_id` field that the cache layer stores as
 * `{ "imdb_id": "tt2278388" }` — see `cacheMediaItem` in
 * `src/lib/media.ts`. Defensive against malformed / null payloads.
 */
function parseImdbId(metadata: string | null): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata);
    if (parsed && typeof parsed.imdb_id === "string" && parsed.imdb_id) {
      return parsed.imdb_id;
    }
    return null;
  } catch {
    return null;
  }
}