import Link from "next/link";

/**
 * Three-source rating row that appears on movie detail pages.
 *
 * Pills rendered (in order):
 *   - TMDB         — always present (already on the page; we accept it
 *                    as a prop so the parent can keep its current Star
 *                    icon + 1-decimal formatting)
 *   - IMDb         — present when OMDB_API_KEY is configured AND the
 *                    movie has an imdb_id AND OMDb returned a rating
 *   - Rotten Tomatoes — present when OMDb returned a Tomatometer; on
 *                    the free OMDb tier this is usually empty, so we
 *                    always render the "search on RT" link as a
 *                    secondary affordance
 *
 * Each pill is a `<Link>` to the source's public detail page when the
 * rating is available, otherwise a static span. All links open in a
 * new tab so the user doesn't lose their place in jrakt.
 *
 * Douban is intentionally NOT here — the OMDb + RT path is the
 * primary surface, and Douban's anti-scraping posture makes a
 * real-time fetch unreliable for self-hosted users behind residential
 * proxies. The user can paste a Douban id into `MediaItem.metadata`
 * later if they want it surfaced.
 */

export interface RatingPillsProps {
  /** TMDB 0-10 community score. */
  tmdbRating: number | null;
  /** TMDB vote count. */
  tmdbVotes: number | null;
  /** IMDb id ("tt...") — drives both the OMDb fetch and the IMDb link. */
  imdbId: string | null;
  /** IMDb rating "7.8" (string from OMDb) — null hides the IMDb pill. */
  imdbRating: string | null;
  /** IMDb vote count "123,456" (string from OMDb). */
  imdbVotes: string | null;
  /** Rotten Tomatoes score "85%" (string from OMDb) — null hides the
   * score pill (we still render the "search" link). */
  rottenTomatoes: string | null;
  /** Movie title — drives the RT search-by-title fallback link. */
  title: string;
}

export function RatingPills({
  tmdbRating,
  tmdbVotes,
  imdbId,
  imdbRating,
  imdbVotes,
  rottenTomatoes,
  title,
}: RatingPillsProps) {
  // Always render the row — even if it's just TMDB. The user knows
  // they're on a movie detail page and expects to see community score.
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {tmdbRating !== null && tmdbRating > 0 && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-card/70 px-3 py-1 text-xs ring-1 ring-inset ring-border">
          <span className="font-semibold text-[10px] uppercase tracking-widest text-muted-foreground">
            TMDB
          </span>
          <span className="font-mono font-medium">{tmdbRating.toFixed(1)}</span>
          {tmdbVotes !== null && tmdbVotes > 0 && (
            <span className="text-[10px] text-muted-foreground">
              ({tmdbVotes.toLocaleString()})
            </span>
          )}
        </span>
      )}

      {imdbRating && imdbId ? (
        <Link
          href={`https://www.imdb.com/title/${imdbId}/`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs ring-1 ring-inset ring-amber-500/30 transition hover:bg-amber-500/25"
        >
          <span className="font-semibold text-[10px] uppercase tracking-widest text-amber-700 dark:text-amber-400">
            IMDb
          </span>
          <span className="font-mono font-medium text-amber-900 dark:text-amber-300">
            {imdbRating}
          </span>
          {imdbVotes && (
            <span className="text-[10px] text-amber-700/70 dark:text-amber-400/70">
              ({imdbVotes})
            </span>
          )}
        </Link>
      ) : null}

      {rottenTomatoes ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs ring-1 ring-inset ring-red-500/30">
          <span className="font-semibold text-[10px] uppercase tracking-widest text-red-700 dark:text-red-400">
            RT
          </span>
          <span className="font-mono font-medium text-red-900 dark:text-red-300">
            {rottenTomatoes}
          </span>
        </span>
      ) : null}

      {/* RT search-by-title fallback — OMDb free tier doesn't return RT
          numbers, so we link to the RT search results page instead. */}
      {title && !rottenTomatoes && (
        <Link
          href={`https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-card/40 px-3 py-1 text-[10px] ring-1 ring-inset ring-border transition hover:bg-card/70"
        >
          <span className="font-semibold uppercase tracking-widest text-muted-foreground">
            RT
          </span>
          <span className="text-muted-foreground">search →</span>
        </Link>
      )}

      {/* Douban — always link out via search; we don't fetch a rating. */}
      {title && (
        <Link
          href={`https://movie.douban.com/subject_search?search_text=${encodeURIComponent(title)}&cat=1002`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-card/40 px-3 py-1 text-[10px] ring-1 ring-inset ring-border transition hover:bg-card/70"
        >
          <span className="font-semibold uppercase tracking-widest text-muted-foreground">
            豆瓣
          </span>
          <span className="text-muted-foreground">search →</span>
        </Link>
      )}
    </div>
  );
}