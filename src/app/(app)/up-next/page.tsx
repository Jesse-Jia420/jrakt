import Link from "next/link";
import Image from "next/image";
import { Play } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { getTranslations } from "next-intl/server";
import { tmdbImage } from "@/lib/utils";

export const dynamic = "force-dynamic";

interface UpNextItem {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  seasonNumber: number;
  episodeNumber: number;
  totalEpisodesWatched: number;
}

export default async function UpNextPage() {
  const session = await auth();
  const t = await getTranslations("up-next");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  // Load all episode progress + the corresponding MediaItem, grouped in-memory.
  const progress = await prisma.episodeProgress.findMany({
    where: { userId: session.user.id },
    orderBy: [{ seasonNumber: "asc" }, { episodeNumber: "asc" }],
    include: { mediaItem: true },
  });

  // Group by show.
  const byShow = new Map<
    string,
    {
      mediaItem: (typeof progress)[number]["mediaItem"];
      eps: { seasonNumber: number; episodeNumber: number }[];
    }
  >();
  for (const p of progress) {
    const existing = byShow.get(p.mediaItemId);
    if (existing) {
      existing.eps.push({ seasonNumber: p.seasonNumber, episodeNumber: p.episodeNumber });
    } else {
      byShow.set(p.mediaItemId, {
        mediaItem: p.mediaItem,
        eps: [{ seasonNumber: p.seasonNumber, episodeNumber: p.episodeNumber }],
      });
    }
  }

  // For each show we still need season metadata to know the total episode
  // count per season (so we can decide which season is "next" and which
  // episode within it). Pull TMDB details for shows the user is mid-way
  // through (any season with progress < episode_count).
  const items: UpNextItem[] = [];

  for (const [, group] of byShow) {
    const mi = group.mediaItem;
    if (mi.mediaType !== "tv") continue;
    const tmdbId = mi.tmdbId;

    // Group episodes by season.
    const perSeason = new Map<number, Set<number>>();
    for (const e of group.eps) {
      let s = perSeason.get(e.seasonNumber);
      if (!s) {
        s = new Set();
        perSeason.set(e.seasonNumber, s);
      }
      s.add(e.episodeNumber);
    }

    // Fetch the show's season metadata from TMDB. We don't have it cached
    // in MediaItem, so we go to TMDB directly (cached for 1 day via the
    // existing tvDetail helper).
    let seasonMeta: { season_number: number; episode_count: number }[] = [];
    try {
      const detail = await tmdb.tvDetail(tmdbId);
      const raw = (detail as unknown as { seasons?: { season_number: number; episode_count: number }[] }).seasons ?? [];
      seasonMeta = raw.filter((s) => s.season_number > 0);
    } catch {
      // If TMDB is unavailable, skip this show gracefully.
      continue;
    }

    // Find the lowest seasonNumber with any progress AND a next episode.
    const candidateSeasons = seasonMeta
      .map((meta) => {
        const watched = perSeason.get(meta.season_number) ?? new Set<number>();
        const total = meta.episode_count;
        let nextEpisode: number | null = null;
        if (watched.size < total) {
          for (let n = 1; n <= total; n++) {
            if (!watched.has(n)) {
              nextEpisode = n;
              break;
            }
          }
        }
        return { seasonNumber: meta.season_number, nextEpisode, total, watched: watched.size };
      })
      .filter((s) => s.nextEpisode != null);

    if (candidateSeasons.length === 0) continue; // fully watched — exclude
    const first = candidateSeasons[0];

    items.push({
      tmdbId,
      title: mi.title,
      posterPath: mi.posterPath,
      backdropPath: mi.backdropPath,
      releaseDate: mi.releaseDate,
      seasonNumber: first.seasonNumber,
      episodeNumber: first.nextEpisode!,
      totalEpisodesWatched: group.eps.length,
    });
  }

  // Sort by most recently watched (use first-episode-watched date as proxy).
  items.sort((a, b) => b.totalEpisodesWatched - a.totalEpisodesWatched);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">
          {items.length === 1
            ? `1 show in progress`
            : t("subtitle", { count: items.length })}
        </p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {items.map((it) => {
            const poster = tmdbImage(it.posterPath, "w342");
            const code = `S${it.seasonNumber}E${it.episodeNumber}`;
            return (
              <Link
                key={it.tmdbId}
                href={`/shows/${it.tmdbId}/seasons/${it.seasonNumber}?highlight=${it.episodeNumber}`}
                className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
                  {poster ? (
                    <Image
                      src={poster}
                      alt={it.title}
                      fill
                      sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 20vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
                      {it.title}
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-xs font-medium text-primary-foreground shadow-md">
                      <Play className="h-3 w-3 fill-current" />
                      {code}
                    </span>
                  </div>
                </div>
                <div className="mt-2 px-0.5">
                  <h3 className="truncate text-sm font-medium" title={it.title}>
                    {it.title}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t("continue")} →{" "}
                    <span className="text-primary">
                      S{it.seasonNumber}E{it.episodeNumber}
                    </span>
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
