import Image from "next/image";
import Link from "next/link";
import {
  Film,
  Tv,
  Sparkle,
  BookOpen,
  BookText,
  Gamepad2,
  Star,
  type LucideIcon,
} from "lucide-react";
import { enUS, zhCN } from "date-fns/locale";
import type { FeedItem, MediaKind } from "@/lib/feed";
import { formatRelativeLocalDay, tmdbImage } from "@/lib/utils";
import {
  ImdbBadge,
  PersonalRatingBadge,
  RottenTomatoesBadge,
  TmdbBadge,
} from "@/components/ratings/source-badge";

const TYPE_ICON: Record<MediaKind, LucideIcon> = {
  movie: Film,
  tv: Tv,
  anime: Sparkle,
  manga: BookOpen,
  book: BookText,
  game: Gamepad2,
};

const DATE_FNS_LOCALES = { en: enUS, zh: zhCN } as const;

function detailHref(item: FeedItem): string {
  if (item.mediaType === "movie") return `/movies/${item.tmdbId ?? item.sourceId}`;
  if (item.mediaType === "tv") return `/shows/${item.tmdbId ?? item.sourceId}`;
  if (item.mediaType === "anime") return `/anime/${item.sourceId}`;
  if (item.mediaType === "manga") return `/manga/${item.sourceId}`;
  if (item.mediaType === "book") return `/books/${encodeURIComponent(item.sourceId)}`;
  if (item.mediaType === "game") return `/games/${item.sourceId}`;
  return "/";
}

function describe(item: FeedItem, tKind: (k: string) => string): string {
  switch (item.kind) {
    case "movie_watched":
      return tKind("movie_watched");
    case "tv_episode":
      return tKind("tv_episode")
        .replace("{s}", String(item.season ?? 0))
        .replace("{e}", String(item.episode ?? 0));
    case "anime_episode":
      return tKind("anime_episode").replace("{e}", String(item.episode ?? 0));
    case "manga_chapter":
      return tKind("manga_chapter").replace("{c}", String(item.chapter ?? 0));
    case "book_progress": {
      const status = item.bookStatus ?? "reading";
      const page = item.currentPage ?? 0;
      return tKind(`book_progress_${status}`).replace("{p}", String(page));
    }
    case "game_progress": {
      const status = item.gameStatus ?? "playing";
      const hours = item.hoursPlayed ?? 0;
      return tKind(`game_progress_${status}`).replace("{h}", String(hours));
    }
    case "rating":
      return tKind("rating").replace("{score}", String(item.rating ?? 0));
  }
}

export function FeedRow({
  item,
  locale,
  tKind,
  tType,
  actions,
  ratings,
}: {
  item: FeedItem;
  locale: keyof typeof DATE_FNS_LOCALES;
  tKind: (k: string) => string;
  tType: (k: string) => string;
  actions?: React.ReactNode;
  /**
   * Network scores sit under the title (left-aligned with the name).
   * Personal score shares that one-line strip but flush-right so its
   * right edge lines up with the delete button.
   */
  ratings?: {
    tmdbRating?: number | null;
    imdbRating?: string | null;
    rottenTomatoes?: string | null;
    personalScore?: number | null;
  };
}) {
  const Icon = TYPE_ICON[item.mediaType];
  const posterUrl =
    item.mediaType === "movie" || item.mediaType === "tv"
      ? tmdbImage(item.posterPath, "w185")
      : item.posterPath;
  const showNetwork =
    !!ratings &&
    (item.mediaType === "movie" || item.mediaType === "tv") &&
    ((ratings.tmdbRating ?? 0) > 0 ||
      (ratings.imdbRating != null && ratings.imdbRating !== "N/A") ||
      (ratings.rottenTomatoes != null && ratings.rottenTomatoes !== "N/A"));
  const personalScore =
    ratings?.personalScore != null && ratings.personalScore > 0
      ? ratings.personalScore
      : null;
  const showRatingsRow = showNetwork || personalScore != null;
  const href = detailHref(item);

  return (
    <li className="flex items-stretch gap-4 rounded-lg border border-border bg-card p-3">
      <Link
        href={href}
        className="relative h-20 w-14 flex-none overflow-hidden rounded bg-ink-800"
      >
        {posterUrl && (
          <Image
            src={posterUrl}
            alt={item.title}
            fill
            sizes="56px"
            className="object-cover"
            unoptimized={item.source !== "tmdb"}
          />
        )}
      </Link>

      {/* Title column + timestamp + delete share one vertical stack so the
          ratings strip is as wide as (title…delete) — personal score's
          right edge then matches the delete button. */}
      <div className="flex min-h-20 min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-start gap-4">
          <Link href={href} className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Icon className="h-3.5 w-3.5 flex-none text-muted-foreground" />
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                {tType(item.mediaType)}
              </span>
            </div>
            <h3 className="truncate font-medium">{item.title}</h3>
            <p className="text-xs text-muted-foreground">{describe(item, tKind)}</p>
          </Link>
          <div className="flex flex-none flex-col items-end gap-1 text-xs text-muted-foreground">
            {item.kind === "rating" && (
              <span className="inline-flex items-center gap-0.5 rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] text-primary">
                <Star className="h-3 w-3 fill-current" />
                {item.rating}/10
              </span>
            )}
            <span>
              {formatRelativeLocalDay(item.at, {
                locale,
                dateFnsLocale: DATE_FNS_LOCALES[locale] ?? enUS,
              })}
            </span>
          </div>
          {actions && <div className="flex-none">{actions}</div>}
        </div>

        {showRatingsRow ? (
          <div className="mt-auto flex w-full min-w-0 flex-nowrap items-center justify-between gap-2 pt-1">
            <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
              {showNetwork && ratings ? (
                <>
                  <TmdbBadge score={ratings.tmdbRating} size="sm" />
                  <ImdbBadge value={ratings.imdbRating} size="sm" />
                  <RottenTomatoesBadge value={ratings.rottenTomatoes} size="sm" />
                </>
              ) : null}
            </div>
            {personalScore != null ? (
              <PersonalRatingBadge score={personalScore} size="sm" className="shrink-0" />
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function FeedRowSkeleton() {
  return (
    <li className="flex animate-pulse items-center gap-4 rounded-lg border border-border bg-card/60 p-3">
      <div className="h-20 w-14 flex-none rounded bg-muted" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-1/4 rounded bg-muted" />
        <div className="h-4 w-1/2 rounded bg-muted" />
      </div>
    </li>
  );
}
