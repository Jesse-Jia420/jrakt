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
  /**
   * Detail pages use the full labeled strip (TMDB / IMDb / RT / 豆瓣).
   * Compact keeps icon+score only for tighter layouts.
   */
  compact?: boolean;
  className?: string;
}

function SourceLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </span>
  );
}

export function RatingPills({
  tmdbRating,
  tmdbVotes = null,
  imdbId,
  imdbRating,
  imdbVotes = null,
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
  const badgeSize = compact ? "sm" : "md";

  return (
    <div
      className={cn(
        className ?? "mt-4 flex flex-wrap items-center gap-x-3 gap-y-2",
        !compact && "sm:gap-x-4"
      )}
    >
      {hasTmdb ? (
        <span className="inline-flex items-center gap-1.5">
          {!compact ? <SourceLabel>TMDB</SourceLabel> : null}
          <TmdbBadge score={tmdbRating} size={badgeSize} />
          {!compact && tmdbVotes !== null && tmdbVotes > 0 ? (
            <span className="text-[11px] text-muted-foreground">
              ({tmdbVotes.toLocaleString()})
            </span>
          ) : null}
        </span>
      ) : null}

      {hasImdb ? (
        imdbId ? (
          <Link
            href={`https://www.imdb.com/title/${imdbId}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5"
          >
            {!compact ? <SourceLabel>IMDb</SourceLabel> : null}
            <ImdbBadge value={imdbRating} size={badgeSize} />
            {!compact && imdbVotes ? (
              <span className="text-[11px] text-muted-foreground">({imdbVotes})</span>
            ) : null}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            {!compact ? <SourceLabel>IMDb</SourceLabel> : null}
            <ImdbBadge value={imdbRating} size={badgeSize} />
          </span>
        )
      ) : null}

      {hasRt && rtSearchHref ? (
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          title="Open Rotten Tomatoes search for this title"
          className="inline-flex items-center gap-1.5"
        >
          {!compact ? <SourceLabel>RT</SourceLabel> : null}
          <RottenTomatoesBadge value={rottenTomatoes} size={badgeSize} />
        </Link>
      ) : hasRt ? (
        <span className="inline-flex items-center gap-1.5">
          {!compact ? <SourceLabel>RT</SourceLabel> : null}
          <RottenTomatoesBadge value={rottenTomatoes} size={badgeSize} />
        </span>
      ) : rtSearchHref ? (
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5"
        >
          {!compact ? <SourceLabel>RT</SourceLabel> : null}
          <RottenTomatoesBadge
            value="搜索"
            size={badgeSize}
            title="Search on Rotten Tomatoes"
          />
        </Link>
      ) : null}

      {doubanHref ? (
        <span className="inline-flex items-center gap-1.5">
          {!compact ? <SourceLabel>豆瓣</SourceLabel> : null}
          <DoubanBadge
            title={title}
            href={doubanHref}
            size={badgeSize}
            searchHint
            label={compact ? undefined : "搜索"}
          />
        </span>
      ) : null}
    </div>
  );
}

export { PosterRatingOverlay };
