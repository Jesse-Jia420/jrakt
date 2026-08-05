/**
 * Status enum shared between WatchHistory, EpisodeProgress, and ShowStatus.
 * Stored as a string for SQLite/PostgreSQL portability.
 */
export const STATUSES = [
  "planning",
  "watching",
  "completed",
  "paused",
  "dropped",
  "rewatching",
] as const;

export type Status = (typeof STATUSES)[number];

export const DEFAULT_STATUS: Status = "completed";

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}