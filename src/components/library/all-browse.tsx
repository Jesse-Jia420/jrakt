/**
 * "All" tab on /library. Renders one trending section per media type so the
 * hub shows actual content (not the type-navigation overview) by default.
 */
import { getTranslations } from "next-intl/server";
import { PosterCard, type PosterCardData } from "@/components/poster/poster-card";
import {
  AnimePosterCard,
  type AniCard,
} from "@/components/anime/anime-poster-grid";
import { BookPosterCard, type BookCard } from "@/components/books/book-poster-grid";
import { GamePosterCard } from "@/components/games/game-poster-card";
import type { GameCard } from "@/components/games/game-poster-grid";
import { TrendingRow } from "@/components/library/trending-row";
import { tmdb } from "@/lib/tmdb";
import { trending as anilistTrending, type AniListMedia } from "@/lib/sources/anilist";
import { trending as olTrending, type OpenLibraryDoc } from "@/lib/sources/openlibrary";
import { trending as igdbTrending, type IGDBGame } from "@/lib/sources/igdb";
import { schedulePrewarm, type PrewarmItem } from "@/lib/prewarm";

export const revalidate = 3600;

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

function toMovieItem(m: any): PosterCardData {
  return {
    tmdbId: m.id,
    mediaType: "movie",
    title: m.title ?? m.name ?? "",
    posterPath: m.poster_path ?? null,
    releaseDate: m.release_date ?? m.first_air_date ?? null,
    rating: typeof m.vote_average === "number" ? m.vote_average : null,
  };
}

function toTvItem(m: any): PosterCardData {
  return {
    tmdbId: m.id,
    mediaType: "tv",
    title: m.name ?? m.title ?? "",
    posterPath: m.poster_path ?? null,
    releaseDate: m.first_air_date ?? m.release_date ?? null,
    rating: typeof m.vote_average === "number" ? m.vote_average : null,
  };
}

function toAniCard(m: AniListMedia): AniCard {
  return {
    anilistId: m.id,
    title: m.title?.english ?? m.title?.romaji ?? m.title?.native ?? "",
    posterPath: m.coverImage?.large ?? m.coverImage?.medium ?? null,
    releaseDate: m.startDate?.year ? String(m.startDate.year) : null,
    rating: m.averageScore != null ? m.averageScore / 10 : null,
  };
}

function toBookCard(d: OpenLibraryDoc): BookCard {
  return {
    sourceId: d.key,
    title: d.title,
    authors: d.author_name ?? [],
    year: d.first_publish_year ?? null,
    coverUrl: d.cover_i
      ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`
      : null,
  };
}

function toGameCard(g: IGDBGame): GameCard {
  const url = g.cover?.url
    ? `https:${g.cover.url.replace("t_thumb", "t_cover_big")}`
    : null;
  return {
    igdbId: g.id,
    title: g.name,
    coverUrl: url,
    releaseDate: g.first_release_date
      ? new Date(g.first_release_date * 1000).toISOString()
      : null,
    rating: typeof g.total_rating === "number" ? g.total_rating : null,
  };
}

export default async function LibraryAllView() {
  const tCommon = await getTranslations("common");
  const tLib = await getTranslations("library");
  const emptyHint = tLib("trendingEmpty");
  const kindMovie = tCommon("kind.movie");
  const kindTv = tCommon("kind.tv");
  const kindAnime = tCommon("kind.anime");
  const kindManga = tCommon("kind.manga");
  const kindBook = tCommon("kind.book");
  const kindGame = tCommon("kind.game");

  const [movies, tv, anime, manga, books, games] = await Promise.all([
    safe<PosterCardData[]>(
      tmdb
        .trendingMovies("day")
        .then((d: { results?: any[] }) =>
          (d.results ?? []).slice(0, 10).map(toMovieItem)
        ),
      []
    ),
    safe<PosterCardData[]>(
      tmdb
        .trendingTv("day")
        .then((d: { results?: any[] }) =>
          (d.results ?? []).slice(0, 10).map(toTvItem)
        ),
      []
    ),
    safe<AniCard[]>(
      anilistTrending("ANIME", 1).then((r) => r.slice(0, 10).map(toAniCard)),
      []
    ),
    safe<AniCard[]>(
      anilistTrending("MANGA", 1).then((r) => r.slice(0, 10).map(toAniCard)),
      []
    ),
    safe<BookCard[]>(
      olTrending(10).then((r) => r.slice(0, 10).map(toBookCard)),
      []
    ),
    safe<GameCard[]>(
      igdbTrending(10).then((r) => r.slice(0, 10).map(toGameCard)),
      []
    ),
  ]);

  // Fire-and-forget prewarm: visiting the All tab caches each surfaced
  // item (MediaItem + Credits + Persons for TMDB rows) so subsequent
  // detail-page visits are instant. Limited to 60 items total, 4
  // concurrent upstream calls.
  const prewarmItems: PrewarmItem[] = [
    ...movies.map((m) => ({ source: "tmdb" as const, sourceId: String(m.tmdbId), kind: "movie" as const })),
    ...tv.map((m) => ({ source: "tmdb" as const, sourceId: String(m.tmdbId), kind: "tv" as const })),
    ...anime.map((a) => ({ source: "anilist" as const, sourceId: String(a.anilistId), kind: "anime" as const })),
    ...manga.map((a) => ({ source: "anilist" as const, sourceId: String(a.anilistId), kind: "manga" as const })),
    ...books.map((b) => ({ source: "openlibrary" as const, sourceId: b.sourceId, kind: "book" as const })),
    ...games.map((g) => ({ source: "igdb" as const, sourceId: String(g.igdbId), kind: "game" as const })),
  ].filter((it) => it.sourceId);
  schedulePrewarm(prewarmItems, { concurrency: 4 });

  return (
    <div className="space-y-8">
      <TrendingRow
        title={kindMovie}
        items={movies}
        renderItem={(it) => <PosterCard item={it} />}
        emptyHint={emptyHint}
      />
      <TrendingRow
        title={kindTv}
        items={tv}
        renderItem={(it) => <PosterCard item={it} />}
        emptyHint={emptyHint}
      />
      <TrendingRow
        title={kindAnime}
        items={anime}
        renderItem={(it) => <AnimePosterCard item={it} />}
        emptyHint={emptyHint}
      />
      <TrendingRow
        title={kindManga}
        items={manga}
        renderItem={(it) => <AnimePosterCard item={it} />}
        emptyHint={emptyHint}
      />
      <TrendingRow
        title={kindBook}
        items={books}
        renderItem={(it) => <BookPosterCard item={it} />}
        emptyHint={emptyHint}
      />
      <TrendingRow
        title={kindGame}
        items={games}
        renderItem={(it) => <GamePosterCard item={it} />}
        emptyHint={emptyHint}
      />
    </div>
  );
}