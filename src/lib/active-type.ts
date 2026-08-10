import { cookies } from "next/headers";
import type { MediaKind } from "@/lib/media";

/**
 * Cookie name holding the user's last-selected media type (across pages).
 * Set client-side by `TypeTabs` whenever the user picks a different tab,
 * so navigating between hub pages (discover / library / favorites /
 * history / lists / completion) preserves the active type.
 *
 * The cookie is "all" by default; allowed values are "all" or one of
 * `MediaKind`. Anything unrecognised is treated as "all" so the URL
 * stays the source of truth for invalid inputs.
 */
export const ACTIVE_TYPE_COOKIE = "jrakt:type";

const VALID_TYPES: ReadonlyArray<MediaKind | "all"> = [
  "all",
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

function isValid(value: string | undefined | null): value is MediaKind | "all" {
  return !!value && (VALID_TYPES as ReadonlyArray<string>).includes(value);
}

/**
 * Server-side resolver for the active media type.
 *
 * Priority order:
 *   1. URL `?type=` search param (link clicks / explicit nav).
 *   2. `jrakt:type` cookie (carries the user's last selection across pages).
 *   3. "all" (no preference).
 *
 * Pages that already accept a `?type=` param keep their existing
 * `parseType(value)` function but should default `value` to the
 * result of this helper when the URL has no `?type=`.
 */
export function resolveActiveType(
  searchParamValue: string | undefined
): MediaKind | "all" {
  if (isValid(searchParamValue)) return searchParamValue;
  const cookieValue = cookies().get(ACTIVE_TYPE_COOKIE)?.value;
  if (isValid(cookieValue)) return cookieValue;
  return "all";
}