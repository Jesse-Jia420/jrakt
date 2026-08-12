import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  differenceInCalendarDays,
  formatDistanceToNow,
  type Locale as DateFnsLocale,
} from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatYear(releaseDate?: string | null): string {
  if (!releaseDate) return "—";
  const year = releaseDate.slice(0, 4);
  return year || "—";
}

/**
 * Calendar day key (YYYY-MM-DD) in the *runtime local* timezone.
 *
 * Do NOT use `date.toISOString().slice(0, 10)` for user-facing watch
 * dates — custom "watched on Aug 9" is stored as local midnight, which
 * is the previous UTC calendar day in Asia/Shanghai (and similar zones),
 * so the ISO slice silently shifts the day backward.
 */
export function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Calendar month key (YYYY-MM) in the runtime local timezone. */
export function localMonthKey(date: Date): string {
  return localDateKey(date).slice(0, 7);
}

/**
 * Parse a YYYY-MM-DD key as local midnight. `new Date("YYYY-MM-DD")` is
 * UTC midnight and will again shift the displayed day in positive-offset
 * timezones.
 */
export function parseLocalDateKey(key: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * Relative label for a watch/activity timestamp, aligned to *local calendar
 * days* (same basis as `localDateKey`).
 *
 * `date-fns` `formatDistanceToNow` rounds by elapsed hours, so two watches on
 * the same local day (e.g. local midnight vs 22:32) can render as
 * "3 days ago" and "4 days ago". History / feed rows should agree with the
 * calendar day the user picked.
 *
 * Same calendar day still uses hour/minute distance ("3 hours ago").
 */
export function formatRelativeLocalDay(
  date: Date,
  opts: {
    locale?: string;
    now?: Date;
    /** Optional date-fns locale for same-day hour/minute phrasing. */
    dateFnsLocale?: DateFnsLocale;
  } = {}
): string {
  const now = opts.now ?? new Date();
  const days = differenceInCalendarDays(now, date);
  if (days <= 0) {
    return formatDistanceToNow(date, {
      addSuffix: true,
      locale: opts.dateFnsLocale,
    });
  }
  const lang = opts.locale ?? "en";
  if (lang === "zh") {
    return days === 1 ? "1 天前" : `${days} 天前`;
  }
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export type TmdbImageSize =
  | "w45" // profile tiny
  | "w92" // profile micro
  | "w154" // profile small
  | "w185" // poster + profile
  | "w300"
  | "w342"
  | "w500"
  | "h632" // profile big
  | "w780"
  | "original";

export function tmdbImage(
  path: string | null | undefined,
  size: TmdbImageSize = "w500"
): string | null {
  if (!path) return null;
  // OpenLibrary / AniList / IGDB (and already-resolved absolute URLs) must
  // pass through unchanged — prepending the TMDB CDN base produces broken
  // srcs like `https://image.tmdb.org/t/p/w342https://covers.openlibrary.org/...`.
  if (/^https?:\/\//i.test(path) || path.startsWith("/api/image/")) {
    return path;
  }
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

/**
 * Local-first image URL resolver.
 *
 *   1. If the item has a `localPosterPath` / `localBackdropPath` written
 *      by the image-store cache, return `/api/image/...` so the route
 *      streams the locally cached WebP.
 *   2. Otherwise fall back to the TMDB remote URL — useful on first
 *      visit before the background downloader has fired.
 *
 * Accepts a partial MediaItem — callers that only have `localPosterPath`
 * + `posterPath` don't need to load the full row.
 */
export function mediaImage(
  item: {
    localPosterPath?: string | null;
    localBackdropPath?: string | null;
    posterPath?: string | null;
    backdropPath?: string | null;
  } | null | undefined,
  variant: "poster" | "backdrop" = "poster",
  size: TmdbImageSize = "w500"
): string | null {
  if (!item) return null;
  const local =
    variant === "backdrop" ? item.localBackdropPath : item.localPosterPath;
  if (local) {
    // The relative path is what we stored; route is always /api/image/...
    return `/api/image/${local}`;
  }
  const remote = variant === "backdrop" ? item.backdropPath : item.posterPath;
  return tmdbImage(remote, size);
}

/**
 * Local-first image URL resolver for Person avatars. Mirrors
 * `mediaImage()` — prefers `localProfilePath` over the upstream
 * `profilePath` when a relative cache path is present.
 *
 * Callers that already know the local WebP is missing should pass
 * `localProfilePath: null` so this falls through to the TMDB CDN URL
 * instead of a permanent /api/image 404.
 */
export function personImage(
  person: {
    localProfilePath?: string | null;
    profilePath?: string | null;
  } | null | undefined,
  size: TmdbImageSize = "w185"
): string | null {
  if (!person) return null;
  if (person.localProfilePath) return `/api/image/${person.localProfilePath}`;
  return tmdbImage(person.profilePath, size);
}