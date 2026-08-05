/**
 * Netflix activity titles look like:
 *   "Breaking Bad: Season 5: Ozymandias"
 *   "Inception"
 *   "Stranger Things: Season 4: Chapter Nine"
 *
 * The middle "Season N" segment is the only reliable structure we can lean on;
 * the episode title is freeform. For movies the whole string is just the title.
 */
import { tmdb } from "@/lib/tmdb";

export interface ParsedTitle {
  kind: "movie" | "tv";
  showTitle: string;
  seasonNumber?: number;
  episodeTitle?: string;
}

const TV_REGEX = /^(.+?):\s*Season\s+(\d+):\s*(.+)$/i;
const MOVIE_REGEX = /^(.+?):\s*Season\s+\d+\s*$/i; // looks like tv but missing episode

export function parseNetflixTitle(raw: string): ParsedTitle | null {
  const title = raw.trim();
  if (!title) return null;

  const m = title.match(TV_REGEX);
  if (m) {
    return {
      kind: "tv",
      showTitle: m[1].trim(),
      seasonNumber: Number(m[2]),
      episodeTitle: m[3].trim(),
    };
  }

  // "Show: Season 1" with no episode name — treat as a partial TV watch.
  // We don't import these: we don't know which episode and adding all episodes
  // of a season based on a "I watched it" signal is wrong.
  if (MOVIE_REGEX.test(title)) return null;

  return { kind: "movie", showTitle: title };
}

export interface TmdbMapping {
  tmdbId: number;
  mediaType: "movie" | "tv";
  seasonNumber?: number;
  episodeNumber?: number;
}

const MIN_TMDB_VOTE_AVERAGE = 5.0;

export async function mapToTmdb(parsed: ParsedTitle): Promise<TmdbMapping | null> {
  try {
    const search = await tmdb.search(parsed.showTitle);
    const candidates = search.results.filter((r) => {
      if (parsed.kind === "movie") return (r.media_type ?? (r.title ? "movie" : "tv")) === "movie";
      return (r.media_type ?? (r.title ? "movie" : "tv")) === "tv";
    });
    const top = candidates[0];
    if (!top) return null;
    if ((top.vote_average ?? 0) < MIN_TMDB_VOTE_AVERAGE) return null;

    if (parsed.kind === "movie") {
      return { tmdbId: top.id, mediaType: "movie" };
    }

    // TV: look up the season to find the episode number by title.
    const result: TmdbMapping = { tmdbId: top.id, mediaType: "tv" };
    if (parsed.seasonNumber != null) {
      result.seasonNumber = parsed.seasonNumber;
      if (parsed.episodeTitle) {
        try {
          const season = await tmdb.tvSeason(top.id, parsed.seasonNumber);
          const needle = parsed.episodeTitle.toLowerCase();
          const match = season.episodes.find(
            (ep) =>
              ep.name.toLowerCase() === needle ||
              ep.name.toLowerCase().includes(needle) ||
              needle.includes(ep.name.toLowerCase())
          );
          if (match) result.episodeNumber = match.episode_number;
        } catch {
          // fall through — we still have the show + season
        }
      }
    }
    return result;
  } catch (err) {
    console.warn("[netflix] mapToTmdb failed", parsed.showTitle, err);
    return null;
  }
}
