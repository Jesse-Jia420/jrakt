import Link from "next/link";
import {
  DoubanBadge,
  ImdbBadge,
  PosterRatingOverlay,
  RottenTomatoesBadge,
  TmdbBadge,
} from "@/components/ratings/source-badge";
import { cn } from "@/lib/utils";

/**
 * Community rating row for movie / show detail pages.
 * One row of larger brand wordmarks (TMDB / IMDb / RT / 豆瓣) + scores.
 * No vote counts. Douban / RT fall back to searchable links when missing.
 */

export interface RatingPillsProps {
  tmdbRating: number | null;
  tmdbVotes?: number | null;
  imdbId: string | null;
  imdbRating: string | null;
  imdbVotes?: string | null;
  rottenTomatoes: string | null;
  title: string;
  /** Kept for callers; detail always uses the branded `lg` strip. */
  compact?: boolean;
  className?: string;
}

export function RatingPills({
  tmdbRating,
  imdbId,
  imdbRating,
  rottenTomatoes,
  title,
  compact = false,
  className,
}: RatingPillsProps) {
  const rtSearchHref = title
    ? `https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}`
    : null;
  const doubanHref = title
    ? `https://movie.douban.com/subject_search?search_text=${encodeURIComponent(title)}&cat=1002`
    : null;

  const hasTmdb = tmdbRating !== null && tmdbRating > 0;
  const hasImdb = !!imdbRating && imdbRating !== "N/A";
  const hasRt = !!rottenTomatoes && rottenTomatoes !== "N/A";
  const badgeSize = compact ? "sm" : "lg";

  const imdbBadge = <ImdbBadge value={imdbRating} size={badgeSize} />;
  const rtBadge = hasRt ? (
    <RottenTomatoesBadge value={rottenTomatoes} size={badgeSize} />
  ) : rtSearchHref ? (
    <RottenTomatoesBadge
      value="搜索"
      size={badgeSize}
      title="Search on Rotten Tomatoes"
    />
  ) : null;

  return (
    <div
      className={cn(
        className ?? "mt-4 flex flex-nowrap items-center gap-2 overflow-x-auto",
        !compact && "gap-2.5 sm:gap-3"
      )}
    >
      {hasTmdb ? <TmdbBadge score={tmdbRating} size={badgeSize} /> : null}

      {hasImdb ? (
        imdbId ? (
          <Link
            href={`https://www.imdb.com/title/${imdbId}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0"
          >
            {imdbBadge}
          </Link>
        ) : (
          imdbBadge
        )
      ) : null}

      {rtBadge && rtSearchHref ? (
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0"
          title="Open Rotten Tomatoes search for this title"
        >
          {rtBadge}
        </Link>
      ) : (
        rtBadge
      )}

      {doubanHref ? (
        <DoubanBadge
          title={title}
          href={doubanHref}
          size={badgeSize}
          searchHint
        />
      ) : null}
    </div>
  );
}

export { PosterRatingOverlay };
