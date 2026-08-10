import type { MediaKind } from "@/lib/media";

/**
 * Client-side companion to `resolveActiveType`. Mirrors the same
 * validation rules so client code (e.g. `<SearchPageClient />`) and
 * server code agree on what counts as a valid type.
 *
 * Lives in its own module so it can be safely imported by client
 * components without pulling in `next/headers` (which is server-only).
 */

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
 * Write the active type cookie. Called from `TypeTabs` when the user
 * picks a tab so the next page render (which lives behind a full
 * navigation) can pick up the choice via `resolveActiveType`.
 *
 * SameSite=lax + 1y max-age so the type survives across sessions.
 */
export function persistActiveTypeClient(
  type: MediaKind | "all"
): void {
  if (typeof document === "undefined") return;
  if (!isValid(type)) return;
  document.cookie = `jrakt:type=${type}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * Read the active type cookie from `document.cookie`. Used by client
 * components (e.g. `<SearchPageClient />`) that don't have access to
 * `next/headers`. Falls back to "all" when the cookie is unset or
 * malformed.
 */
export function readActiveTypeClient(): MediaKind | "all" {
  if (typeof document === "undefined") return "all";
  const match = document.cookie.match(/(?:^|;\s*)jrakt:type=([^;]+)/);
  const cookieValue = match ? decodeURIComponent(match[1]) : "";
  if (isValid(cookieValue)) return cookieValue;
  return "all";
}