import Image from "next/image";
import { notFound } from "next/navigation";
import Link from "next/link";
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
import { loadMediaItemCredits, persistTvCredits } from "@/lib/person-cache";
import { getOmdbRatingsByImdbId } from "@/lib/omdb";
import { getTranslations } from "next-intl/server";
import { Tv, ChevronRight, Play } from "lucide-react";

export const dynamic = "force-dynamic";

interface SeasonRow {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  watched: number;
  allWatched: boolean;
  nextEpisode: number | null;
}

export default async function ShowDetailPage({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isFinite(id)) notFound();

  const t = await getTranslations("common");
  const ts = await getTranslations("shows");

  // Local-first read: prefer the cached MediaItem; only hit TMDB on miss.
  // `detail` (raw TMDB payload) is still fetched below for fields MediaItem
  // doesn't carry (tagline, runtime, vote_count, season rollups). The plan
  // explicitly leaves that "secondary metadata" call in this PR.
  const { item: local } = await getOrFetchMediaItem("tmdb", String(id), "tv");
  if (!local) notFound();

  let detail;
  try {
    detail = await tmdb.tvDetail(id);
  } catch {
    notFound();
  }

  // Fire-and-forget local image cache for this TMDB item.
  afterCacheTmdbImages(local, "tv");

  const session = await auth();

  let inWatchlist = false;
  let watched = false;
  let rating: number | null = null;
  let review: string | null = null;
  let note: string | null = null;
  let seasons: SeasonRow[] = [];
  let upNext: { seasonNumber: number; episodeNumber: number } | null = null;
  let watchCountry = "US";
  let jellyfinCredentials: { serverUrl: string; apiKey: string } | null = null;

  if (session?.user?.id) {
    const [inDefault, rate, rev, progress, user, mediaNote, jellyfinConn] = await Promise.all([
      isInDefaultList({ userId: session.user.id, kind: "tv", mediaItemId: local.id }),
      prisma.rating.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.review.findFirst({
        where: { userId: session.user.id, mediaItemId: local.id },
      }),
      prisma.episodeProgress.findMany({
        where: { userId: session.user.id, mediaItemId: local.id },
        orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
      }),
      prisma.user.findUnique({
        where: { id: session.user.id },
        select: { watchCountry: true },
      }),
      prisma.mediaItemNote.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
      }),
      prisma.jellyfinConnection.findFirst({
        where: { userId: session.user.id, enabled: true },
        select: { serverUrl: true, apiKey: true },
      }),
    ]);
    inWatchlist = inDefault;
    watched = progress.length > 0;
    rating = rate?.score ?? null;
    review = rev?.body ?? null;
    note = mediaNote?.body ?? null;
    watchCountry = user?.watchCountry || "US";
    jellyfinCredentials = jellyfinConn
      ? { serverUrl: jellyfinConn.serverUrl, apiKey: jellyfinConn.apiKey }
      : null;

    // Build per-season rollups from TMDB season metadata + local progress.
    const tmdbSeasons = (detail as unknown as { seasons?: { id: number; season_number: number; name: string; episode_count: number }[] }).seasons ?? [];
    const progressBySeason = new Map<number, Set<number>>();
    for (const p of progress) {
      let set = progressBySeason.get(p.seasonNumber);
      if (!set) {
        set = new Set();
        progressBySeason.set(p.seasonNumber, set);
      }
      set.add(p.episodeNumber);
    }

    seasons = tmdbSeasons
      .filter((s) => s.season_number > 0) // skip "Specials" (season 0)
      .map((s) => {
        const watchedSet = progressBySeason.get(s.season_number) ?? new Set<number>();
        const watchedCount = watchedSet.size;
        const total = s.episode_count;
        // Next episode = smallest episode number in this season not yet watched.
        let nextEpisode: number | null = null;
        if (watchedCount < total) {
          for (let n = 1; n <= total; n++) {
            if (!watchedSet.has(n)) {
              nextEpisode = n;
              break;
            }
          }
        }
        return {
          seasonNumber: s.season_number,
          name: s.name,
          episodeCount: total,
          watched: watchedCount,
          allWatched: total > 0 && watchedCount === total,
          nextEpisode,
        };
      });

    // Up Next = the lowest seasonNumber with any unwatched episode.
    for (const s of seasons) {
      if (s.nextEpisode != null && s.watched > 0) {
        upNext = { seasonNumber: s.seasonNumber, episodeNumber: s.nextEpisode };
        break;
      }
    }
  }

  const backdrop = tmdbImage(detail.backdrop_path, "w780");
  const poster = tmdbImage(detail.poster_path, "w500");
  const genres = detail.genres?.map((g) => g.name) ?? [];

  // IMDb / RT via OMDb when we can resolve an imdb_id.
  let imdbId: string | null = parseImdbIdFromMetadata(local.metadata);
  if (!imdbId) {
    try {
      const ext = await tmdb.externalIds("tv", id);
      imdbId = typeof ext?.imdb_id === "string" && ext.imdb_id.startsWith("tt") ? ext.imdb_id : null;
    } catch {
      imdbId = null;
    }
  }
  const omdbRatings = imdbId ? await getOmdbRatingsByImdbId(imdbId) : null;

  // Pull cast & crew from local Credit cache; lazily ingest on miss.
  // We use `waitUntil` (when available) so the ingest survives the
  // response stream; otherwise it falls back to a fire-and-forget.
  const credits = await loadMediaItemCredits(local.id);
  if (credits.length === 0) {
    const ingestPromise = persistTvCredits(local.id, id).catch(() => {
      /* swallow — best-effort ingest */
    });
    // `unstable_after` keeps the promise alive past the response in
    // Next 14 server components. Falls through silently on older runtimes.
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
      <div className="relative -mx-4 sm:mx-0 sm:rounded-lg">
        {backdrop && (
          <div className="absolute inset-0 overflow-hidden sm:rounded-lg">
            <Image src={backdrop} alt="" fill sizes="100vw" className="object-cover opacity-40" />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
          </div>
        )}
        <div className="relative grid gap-6 p-4 sm:p-6 md:grid-cols-[200px_1fr] md:gap-8 md:p-10">
          <div className="poster-aspect relative mx-auto w-40 overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/10 poster-shadow sm:mx-0 sm:w-48 md:w-full">
            {poster && <Image src={poster} alt={detail.name ?? ""} fill sizes="(max-width: 768px) 192px, 200px" className="object-cover" />}
            <PosterRatingOverlay
              tmdbScore={detail.vote_average ?? null}
              imdbRating={omdbRatings?.imdbRating ?? null}
              rottenTomatoes={omdbRatings?.rottenTomatoes ?? null}
              doubanHref={
                detail.name
                  ? `https://movie.douban.com/subject_search?search_text=${encodeURIComponent(detail.name)}&cat=1002`
                  : null
              }
              doubanTitle={detail.name ?? ""}
              size="md"
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("tv")} · {formatYear(detail.first_air_date)}
              {detail.number_of_seasons && ` · ${detail.number_of_seasons} ${detail.number_of_seasons === 1 ? t("season") : t("seasons")}`}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">{detail.name}</h1>
            {detail.tagline && (
              <p className="mt-2 italic text-muted-foreground">{`"${detail.tagline}"`}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Tv className="h-4 w-4" />
                {detail.number_of_episodes ?? "—"} {t("episodes")}
              </span>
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
                  mediaType="tv"
                  inWatchlist={inWatchlist}
                  watched={watched}
                  rating={rating}
                  review={review}
                  releaseDate={detail.first_air_date || null}
                />
              </div>
            ) : (
              <p className="mt-6 text-sm text-muted-foreground">
                <Link href="/sign-in" className="text-primary underline">{t("signIn")}</Link> to track this show.
              </p>
            )}
          </div>
        </div>
      </div>

      {detail.overview && (
        <section>
          <h2 className="font-serif text-xl">{t("overview")}</h2>
          <p className="mt-2 max-w-3xl leading-relaxed text-muted-foreground">{detail.overview}</p>
        </section>
      )}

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
        mediaType="tv"
        country={watchCountry}
        title={detail.name ?? detail.original_name ?? ""}
        jellyfin={jellyfinCredentials}
      />

      {session?.user?.id && (
        <NoteEditor tmdbId={id} mediaType="tv" initialNote={note} />
      )}

      {/* Up Next callout */}
      {upNext && (
        <Link
          href={`/shows/${id}/season/${upNext.seasonNumber}?highlight=${upNext.episodeNumber}`}
          className="flex items-center gap-3 rounded-lg border border-primary/40 bg-primary/10 p-4 transition-colors hover:bg-primary/15"
        >
          <Play className="h-5 w-5 fill-primary text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-widest text-primary">{ts("upNext")}</p>
            <p className="mt-0.5 font-serif text-lg">
              {ts("continueWatching", {
                episode: `S${upNext.seasonNumber}E${upNext.episodeNumber}`,
              })}
            </p>
          </div>
          <ChevronRight className="h-5 w-5 text-primary" />
        </Link>
      )}

      {/* Seasons list */}
      {seasons.length > 0 && (
        <section>
          <h2 className="font-serif text-xl">{ts("seasons")}</h2>
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
            {seasons.map((s) => (
              <li key={s.seasonNumber}>
                <Link
                  href={`/shows/${id}/season/${s.seasonNumber}${s.nextEpisode != null ? `?highlight=${s.nextEpisode}` : ""}`}
                  className="flex items-center gap-4 p-3 transition-colors hover:bg-muted/40"
                >
                  <div className="flex h-10 w-10 flex-none items-center justify-center rounded-md bg-muted font-serif text-lg">
                    {s.seasonNumber}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-medium">
                      {s.name || ts("seasonN", { n: s.seasonNumber })}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {s.episodeCount > 0
                        ? ts("episodeCount", { watched: s.watched, total: s.episodeCount })
                        : "—"}
                    </p>
                  </div>
                  {s.episodeCount > 0 && (
                    <span
                      className={
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium " +
                        (s.allWatched
                          ? "bg-leaf/20 text-leaf"
                          : s.watched > 0
                          ? "bg-primary/20 text-primary"
                          : "bg-muted text-muted-foreground")
                      }
                    >
                      {s.allWatched ? ts("allWatched") : `${s.watched}/${s.episodeCount}`}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 flex-none text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      </article>
  );
}

function parseImdbIdFromMetadata(metadata: string | null): string | null {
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