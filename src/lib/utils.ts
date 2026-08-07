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
  return `https://image.tmdb.org/t/p/${size}${path}`;
}