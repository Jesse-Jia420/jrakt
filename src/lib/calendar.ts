import { prisma } from "@/lib/db";
import { tmdb, type TmdbMovie } from "@/lib/tmdb";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";

export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function addUtcDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseAirDate(raw: string | null | undefined): Date | null {
  if (!raw || raw.length < 10) return null;
  const d = new Date(`${raw.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface CalendarShowEpisode {
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  stillPath: string | null;
}

export interface CalendarShowEntry {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  episodes: CalendarShowEpisode[];
}

export interface CalendarMovieEntry {
  tmdbId: number;
  title: string;
  posterPath: string | null;
  releaseType: "theatrical" | "streaming" | "release";
}

export interface CalendarDayShows {
  date: string;
  shows: CalendarShowEntry[];
}

export interface CalendarDayMovies {
  date: string;
  movies: CalendarMovieEntry[];
}

/** Upsert helper that ignores sqlite unique races. */
async function upsertAiring(data: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  date: Date;
  kind: string;
  title?: string | null;
  posterPath?: string | null;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string | null;
  stillPath?: string | null;
}) {
  const seasonNumber = data.seasonNumber ?? 0;
  const episodeNumber = data.episodeNumber ?? 0;
  try {
    await prisma.airing.upsert({
      where: {
        tmdbId_mediaType_date_kind_seasonNumber_episodeNumber: {
          tmdbId: data.tmdbId,
          mediaType: data.mediaType,
          date: data.date,
          kind: data.kind,
          seasonNumber,
          episodeNumber,
        },
      },
      create: {
        tmdbId: data.tmdbId,
        mediaType: data.mediaType,
        date: data.date,
        kind: data.kind,
        title: data.title ?? null,
        posterPath: data.posterPath ?? null,
        seasonNumber,
        episodeNumber,
        episodeTitle: data.episodeTitle ?? null,
        stillPath: data.stillPath ?? null,
      },
      update: {
        title: data.title ?? null,
        posterPath: data.posterPath ?? null,
        episodeTitle: data.episodeTitle ?? null,
        stillPath: data.stillPath ?? null,
      },
    });
  } catch {
    /* ignore unique races */
  }
}

/**
 * Refresh the Airing cache from TMDB on_the_air / upcoming / now_playing.
 * Caps page fetches so cron stays under a reasonable runtime.
 */
export async function refreshAiringCache(opts?: { tvPages?: number; moviePages?: number }) {
  const tvPages = opts?.tvPages ?? 5; // ~100 shows
  const moviePages = opts?.moviePages ?? 3;
  const from = startOfUtcDay(new Date());
  const to = addUtcDays(from, 60);
  let upserted = 0;

  // --- TV on the air ---------------------------------------------------------
  const tvItems: TmdbMovie[] = [];
  for (let page = 1; page <= tvPages; page++) {
    try {
      const res = await tmdb.onTheAirTv(page);
      tvItems.push(...res.results);
      if (page >= res.total_pages) break;
    } catch {
      break;
    }
  }

  for (const item of tvItems.slice(0, 80)) {
    try {
      // Local-first: ensure the MediaItem row exists via the dispatcher.
      // On miss the dispatcher fetches the full TV detail (which is also
      // what `tmdb.tvDetail` returns below); the list payload fields here
      // already populate the basic columns, so a hit-fresh row is enough
      // for the Airing upserts even though we still need tvDetail for
      // season/episode dates.
      await getOrFetchMediaItem("tmdb", String(item.id), "tv");
      const detail = await tmdb.tvDetail(item.id);
      const seasons =
        (
          detail as unknown as {
            seasons?: { season_number: number; episode_count: number; air_date: string | null }[];
          }
        ).seasons ?? [];
      // Prefer current + next season relative to "today".
      const relevant = seasons
        .filter((s) => s.season_number > 0)
        .slice(-3); // last 3 seasons usually cover airing windows

      for (const s of relevant) {
        let season;
        try {
          season = await tmdb.tvSeason(item.id, s.season_number);
        } catch {
          continue;
        }
        for (const ep of season.episodes ?? []) {
          const date = parseAirDate(ep.air_date);
          if (!date || date < from || date > to) continue;
          await upsertAiring({
            tmdbId: item.id,
            mediaType: "tv",
            date,
            kind: "episode",
            title: item.name ?? item.title ?? "Untitled",
            posterPath: item.poster_path,
            seasonNumber: ep.season_number,
            episodeNumber: ep.episode_number,
            episodeTitle: ep.name,
            stillPath: ep.still_path,
          });
          upserted += 1;
        }
      }
    } catch {
      continue;
    }
  }

  // --- Movies upcoming + now playing -----------------------------------------
  const movies: { item: TmdbMovie; kind: "release" }[] = [];
  for (let page = 1; page <= moviePages; page++) {
    try {
      const up = await tmdb.upcomingMovies(page);
      for (const m of up.results) movies.push({ item: m, kind: "release" });
      if (page >= up.total_pages) break;
    } catch {
      break;
    }
  }
  for (let page = 1; page <= moviePages; page++) {
    try {
      const np = await tmdb.nowPlayingMovies(page);
      for (const m of np.results) movies.push({ item: m, kind: "release" });
      if (page >= np.total_pages) break;
    } catch {
      break;
    }
  }

  const seenMovie = new Set<number>();
  for (const { item, kind } of movies) {
    if (seenMovie.has(item.id)) continue;
    seenMovie.add(item.id);
    const date = parseAirDate(item.release_date);
    if (!date || date < from || date > to) continue;
    try {
      await getOrFetchMediaItem("tmdb", String(item.id), "movie");
      await upsertAiring({
        tmdbId: item.id,
        mediaType: "movie",
        date,
        kind,
        title: item.title ?? item.name ?? "Untitled",
        posterPath: item.poster_path,
      });
      upserted += 1;
    } catch {
      continue;
    }
  }

  // Prune stale rows older than 7 days before today.
  const pruneBefore = addUtcDays(from, -7);
  await prisma.airing.deleteMany({ where: { date: { lt: pruneBefore } } });

  return { upserted, from: isoDate(from), to: isoDate(to) };
}

function groupShowsByDate(
  rows: {
    date: Date;
    tmdbId: number;
    title: string | null;
    posterPath: string | null;
    seasonNumber: number;
    episodeNumber: number;
    episodeTitle: string | null;
    stillPath: string | null;
  }[]
): CalendarDayShows[] {
  const byDate = new Map<string, Map<number, CalendarShowEntry>>();
  for (const row of rows) {
    if (row.seasonNumber <= 0 || row.episodeNumber <= 0) continue;
    const date = isoDate(row.date);
    let shows = byDate.get(date);
    if (!shows) {
      shows = new Map();
      byDate.set(date, shows);
    }
    let show = shows.get(row.tmdbId);
    if (!show) {
      show = {
        tmdbId: row.tmdbId,
        title: row.title ?? "Untitled",
        posterPath: row.posterPath,
        episodes: [],
      };
      shows.set(row.tmdbId, show);
    }
    show.episodes.push({
      seasonNumber: row.seasonNumber,
      episodeNumber: row.episodeNumber,
      title: row.episodeTitle ?? `S${row.seasonNumber}E${row.episodeNumber}`,
      stillPath: row.stillPath,
    });
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, shows]) => ({
      date,
      shows: [...shows.values()].sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

function groupMoviesByDate(
  rows: {
    date: Date;
    tmdbId: number;
    title: string | null;
    posterPath: string | null;
    kind: string;
  }[]
): CalendarDayMovies[] {
  const byDate = new Map<string, CalendarMovieEntry[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    const date = isoDate(row.date);
    const key = `${date}:${row.tmdbId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = byDate.get(date) ?? [];
    list.push({
      tmdbId: row.tmdbId,
      title: row.title ?? "Untitled",
      posterPath: row.posterPath,
      releaseType: row.kind === "theatrical" ? "theatrical" : row.kind === "streaming" ? "streaming" : "release",
    });
    byDate.set(date, list);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, movies]) => ({
      date,
      movies: movies.sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

export async function getMyShowsCalendar(userId: string, days = 14) {
  const from = startOfUtcDay(new Date());
  const to = addUtcDays(from, days);

  // Shows the user is tracking: episode progress OR entries in their tv
  // default list. The v2 schema folds "watchlist" into ListEntry under the
  // per-kind default CustomList — query the relevant rows directly.
  const [progress, watchlist] = await Promise.all([
    prisma.episodeProgress.findMany({
      where: { userId },
      select: { mediaItem: { select: { tmdbId: true } } },
      distinct: ["mediaItemId"],
    }),
    prisma.listEntry.findMany({
      where: {
        customList: { userId, isDefault: true },
        mediaItem: { mediaType: "tv" },
      },
      select: { mediaItem: { select: { tmdbId: true } } },
    }),
  ]);
  const tmdbIds = [
    ...new Set([
      ...progress.map((p) => p.mediaItem.tmdbId),
      ...watchlist.map((w) => w.mediaItem.tmdbId),
    ]),
  ];

  if (tmdbIds.length === 0) {
    return { from: isoDate(from), to: isoDate(to), days: [] as CalendarDayShows[] };
  }

  const rows = await prisma.airing.findMany({
    where: {
      mediaType: "tv",
      tmdbId: { in: tmdbIds },
      date: { gte: from, lte: to },
      kind: "episode",
    },
    orderBy: [{ date: "asc" }, { tmdbId: "asc" }],
  });

  // If cache is empty for the user's shows, hydrate a few on demand.
  if (rows.length === 0 && tmdbIds.length > 0) {
    for (const tmdbId of tmdbIds.slice(0, 12)) {
      try {
        // Local-first: ensure the MediaItem row exists via the dispatcher.
        // On miss the dispatcher fetches the full TV detail; on hit-fresh we
        // skip the upstream call but still need tvDetail below for the
        // season list (which isn't stored in MediaItem).
        await getOrFetchMediaItem("tmdb", String(tmdbId), "tv");
        const detail = await tmdb.tvDetail(tmdbId);
        const seasons =
          (
            detail as unknown as {
              seasons?: { season_number: number }[];
            }
          ).seasons ?? [];
        for (const s of seasons.filter((x) => x.season_number > 0).slice(-2)) {
          const season = await tmdb.tvSeason(tmdbId, s.season_number);
          for (const ep of season.episodes ?? []) {
            const date = parseAirDate(ep.air_date);
            if (!date || date < from || date > to) continue;
            await upsertAiring({
              tmdbId,
              mediaType: "tv",
              date,
              kind: "episode",
              title: detail.name ?? detail.title ?? "Untitled",
              posterPath: detail.poster_path,
              seasonNumber: ep.season_number,
              episodeNumber: ep.episode_number,
              episodeTitle: ep.name,
              stillPath: ep.still_path,
            });
          }
        }
      } catch {
        continue;
      }
    }
    const refreshed = await prisma.airing.findMany({
      where: {
        mediaType: "tv",
        tmdbId: { in: tmdbIds },
        date: { gte: from, lte: to },
        kind: "episode",
      },
      orderBy: [{ date: "asc" }, { tmdbId: "asc" }],
    });
    return { from: isoDate(from), to: isoDate(to), days: groupShowsByDate(refreshed) };
  }

  return { from: isoDate(from), to: isoDate(to), days: groupShowsByDate(rows) };
}

export async function getAllShowsCalendar(days = 14) {
  const from = startOfUtcDay(new Date());
  const to = addUtcDays(from, days);
  let rows = await prisma.airing.findMany({
    where: {
      mediaType: "tv",
      date: { gte: from, lte: to },
      kind: "episode",
    },
    orderBy: [{ date: "asc" }, { tmdbId: "asc" }],
    take: 500,
  });

  if (rows.length === 0) {
    // Live fallback: pull a page of on_the_air and use first_air_date as a coarse signal.
    try {
      await refreshAiringCache({ tvPages: 2, moviePages: 1 });
      rows = await prisma.airing.findMany({
        where: {
          mediaType: "tv",
          date: { gte: from, lte: to },
          kind: "episode",
        },
        orderBy: [{ date: "asc" }, { tmdbId: "asc" }],
        take: 500,
      });
    } catch {
      /* leave empty */
    }
  }

  return { from: isoDate(from), to: isoDate(to), days: groupShowsByDate(rows) };
}

export async function getMoviesCalendar(days = 30) {
  const from = startOfUtcDay(new Date());
  const to = addUtcDays(from, days);
  let rows = await prisma.airing.findMany({
    where: {
      mediaType: "movie",
      date: { gte: from, lte: to },
    },
    orderBy: [{ date: "asc" }, { tmdbId: "asc" }],
    take: 500,
  });

  if (rows.length === 0) {
    try {
      await refreshAiringCache({ tvPages: 1, moviePages: 2 });
      rows = await prisma.airing.findMany({
        where: {
          mediaType: "movie",
          date: { gte: from, lte: to },
        },
        orderBy: [{ date: "asc" }, { tmdbId: "asc" }],
        take: 500,
      });
    } catch {
      /* leave empty */
    }
  }

  return { from: isoDate(from), to: isoDate(to), days: groupMoviesByDate(rows) };
}
