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

/**
 * In-progress statuses belong under "正在观看" / continue watching — never
 * under "观看记录" (history / recently watched / stats totals).
 */
export const IN_PROGRESS_STATUSES = ["watching", "paused"] as const;

export type InProgressStatus = (typeof IN_PROGRESS_STATUSES)[number];

/** Prisma `where.status` clause that keeps only finished watch rows. */
export function excludeInProgressStatus() {
  return { notIn: [...IN_PROGRESS_STATUSES] as string[] };
}

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

export function isInProgressStatus(value: unknown): value is InProgressStatus {
  return (
    typeof value === "string" &&
    (IN_PROGRESS_STATUSES as readonly string[]).includes(value)
  );
}