import Link from "next/link";
import {
  DoubanBadge,
  ImdbBadge,
  RottenTomatoesBadge,
  TmdbBadge,
} from "@/components/ratings/source-badge";

/**
 * Three-source rating row that appears on movie detail pages.
 *
 * Pills rendered (in order):
 *   - TMDB             — always present when vote_average > 0
 *   - IMDb             — present when OMDB_API_KEY is configured AND
 *                        the movie has an imdb_id AND OMDb returned a
 *                        rating. Click → IMDb title page.
 *   - Rotten Tomatoes  — present in two shapes:
 *      (a) OMDb returned RT → red pill with the value (e.g. "81%"),
 *          click → RT search-by-title (no slug available from OMDb free)
 *      (b) OMDb returned null → muted "RT search →" pill, same target
 *   - 豆瓣              — always a search-by-title link; we don't fetch
 *                        a rating (Douban's anti-scraping posture
 *                        makes a real-time fetch unreliable).
 *
 * All links open in a new tab so the user doesn't lose their place.
 *
 * Visual treatment per T3: each source uses its own colored badge so
 * the user can tell at a glance whether they're looking at TMDB,
 * IMDb, or RT — and no badge shape collides with the personal Star
 * pill used on the Home Top-100 row.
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
  /** Rotten Tomatoes score "85%" (string from OMDb) — null falls back
   * to the muted "RT search →" link. */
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
  const rtSearchHref = title
    ? `https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}`
    : null;
  const doubanHref = title
    ? `https://movie.douban.com/subject_search?search_text=${encodeURIComponent(title)}&cat=1002`
    : null;

  // Always render the row — even if it's just TMDB. The user knows
  // they're on a movie detail page and expects to see community score.
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {tmdbRating !== null && tmdbRating > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <TmdbBadge score={tmdbRating} size="md" />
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
          className="inline-flex items-center gap-1.5"
        >
          <ImdbBadge value={imdbRating} size="md" />
          {imdbVotes && (
            <span className="text-[10px] text-muted-foreground">({imdbVotes})</span>
          )}
        </Link>
      ) : null}

      {rottenTomatoes ? (
        // OMDb's free tier does not surface RT's slug, only the score, so
        // we can't deep-link to the specific RT title — link out to the
        // title's RT search results instead. The user gets the score
        // inline without a click, and one click away from the canonical
        // page.
        <Link
          href={rtSearchHref ?? "#"}
          target="_blank"
          rel="noopener noreferrer"
          title="Open Rotten Tomatoes search for this title"
          className="inline-flex items-center gap-1.5"
        >
          <RottenTomatoesBadge value={rottenTomatoes} size="md" />
        </Link>
      ) : rtSearchHref ? (
        // RT search-by-title fallback — OMDb didn't return RT for this
        // title (free tier is spotty on long-tail / non-English entries).
        <Link
          href={rtSearchHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-card/40 px-3 py-1 text-[10px] ring-1 ring-inset ring-border transition hover:bg-card/70"
        >
          <span className="font-semibold uppercase tracking-widest text-muted-foreground">
            RT
          </span>
          <span className="text-muted-foreground">search →</span>
        </Link>
      ) : null}

      {/* Douban — always link out via search; we don't fetch a rating. */}
      {doubanHref && <DoubanBadge title={title} href={doubanHref} size="md" />}
    </div>
  );
}