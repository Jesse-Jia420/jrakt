import Link from "next/link";
import {
  DoubanBadge,
  ImdbBadge,
  PosterRatingOverlay,
  RottenTomatoesBadge,
  TmdbBadge,
} from "@/components/ratings/source-badge";

/**
 * Community rating row for movie / show detail pages.
 * Shown under runtime/genres and above watch/want actions.
 * Douban / Rotten Tomatoes fall back to a searchable link when no score.
 */

export interface RatingPillsProps {
  tmdbRating: number | null;
  tmdbVotes?: number | null;
  imdbId: string | null;
  imdbRating: string | null;
  imdbVotes?: string | null;
  rottenTomatoes: string | null;
  title: string;
  /** When true, omit vote counts for a tighter one-line strip. */
  compact?: boolean;
  className?: string;
}

export function RatingPills({
  tmdbRating,
  tmdbVotes = null,
  imdbId,
  imdbRating,
  imdbVotes = null,
  rottenTomatoes,
  title,
  compact = true,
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

  return (
    <div className={className ?? "mt-4 flex flex-wrap items-center gap-2"}>
      {hasTmdb ? (
        <span className="inline-flex items-center gap-1.5">
          <TmdbBadge score={tmdbRating} size="md" />
          {!compact && tmdbVotes !== null && tmdbVotes > 0 && (
            <span className="text-[10px] text-muted-foreground">
              ({tmdbVotes.toLocaleString()})
            </span>
          )}
        </span>
      ) : null}

      {hasImdb && imdbId ? (
        <Link
          href={`https://www.imdb.com/title/${imdbId}/`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5"
        >
          <ImdbBadge value={imdbRating} size="md" />
          {!compact && imdbVotes ? (
            <span className="text-[10px] text-muted-foreground">({imdbVotes})</span>
          ) : null}
        </Link>
      ) : hasImdb ? (
        <ImdbBadge value={imdbRating} size="md" />
      ) : null}

      {hasRt && rtSearchHref ? (
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          title="Open Rotten Tomatoes search for this title"
          className="inline-flex items-center gap-1.5"
        >
          <RottenTomatoesBadge value={rottenTomatoes} size="md" />
        </Link>
      ) : hasRt ? (
        <RottenTomatoesBadge value={rottenTomatoes} size="md" />
      ) : rtSearchHref ? (
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5"
        >
          <RottenTomatoesBadge value="→" size="md" title="Search on Rotten Tomatoes" />
        </Link>
      ) : null}

      {doubanHref ? (
        <DoubanBadge
          title={title}
          href={doubanHref}
          size="md"
          searchHint
        />
      ) : null}
    </div>
  );
}

export { PosterRatingOverlay };
