import Link from "next/link";
import type { ReactNode } from "react";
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
 * Equal-sized brand chips in one responsive row — never wider than the
 * page. No vote counts. Douban / RT fall back to searchable links when missing.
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

/** Shared shell so every source chip is the same height/width share. */
const UNIFORM =
  "w-full min-w-0 max-w-full shrink justify-center overflow-hidden";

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

  const slots: Array<{ key: string; node: ReactNode }> = [];

  if (hasTmdb) {
    slots.push({
      key: "tmdb",
      node: <TmdbBadge score={tmdbRating} size={badgeSize} className={UNIFORM} />,
    });
  }

  if (hasImdb) {
    const badge = (
      <ImdbBadge value={imdbRating} size={badgeSize} className={UNIFORM} />
    );
    slots.push({
      key: "imdb",
      node: imdbId ? (
        <Link
          href={`https://www.imdb.com/title/${imdbId}/`}
          target="_blank"
          rel="noopener noreferrer"
          className="block min-w-0 w-full"
        >
          {badge}
        </Link>
      ) : (
        badge
      ),
    });
  }

  if (hasRt || rtSearchHref) {
    const badge = hasRt ? (
      <RottenTomatoesBadge value={rottenTomatoes} size={badgeSize} className={UNIFORM} />
    ) : (
      <RottenTomatoesBadge
        value="搜索"
        size={badgeSize}
        title="Search on Rotten Tomatoes"
        className={UNIFORM}
      />
    );
    slots.push({
      key: "rt",
      node: rtSearchHref ? (
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          className="block min-w-0 w-full"
          title="Open Rotten Tomatoes search for this title"
        >
          {badge}
        </Link>
      ) : (
        badge
      ),
    });
  }

  if (doubanHref) {
    slots.push({
      key: "douban",
      node: (
        <DoubanBadge
          title={title}
          href={doubanHref}
          size={badgeSize}
          searchHint
          className={UNIFORM}
        />
      ),
    });
  }

  if (slots.length === 0) return null;

  if (compact) {
    return (
      <div className={cn(className ?? "mt-4 flex flex-wrap items-center gap-1.5")}>
        {slots.map((s) => (
          <span key={s.key}>{s.node}</span>
        ))}
      </div>
    );
  }

  return (
    <div
      className={cn(
        className ?? "mt-4 flex w-full max-w-full min-w-0 gap-1.5 sm:gap-2",
      )}
    >
      {slots.map((s) => (
        <div key={s.key} className="min-w-0 flex-1 basis-0">
          {s.node}
        </div>
      ))}
    </div>
  );
}

export { PosterRatingOverlay };
