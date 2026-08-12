import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatYear(releaseDate?: string | null): string {
  if (!releaseDate) return "—";
  const year = releaseDate.slice(0, 4);
  return year || "—";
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