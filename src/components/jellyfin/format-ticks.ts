/**
 * Format a Jellyfin duration tick count (100-ns units, like .NET
 * `TimeSpan.Ticks`) as `HH:MM:SS` or `MM:SS` when under an hour.
 *
 * Note: Jellyfin returns duration-shaped ticks (RunTimeTicks,
 * PositionTicks, PlaybackPositionTicks) as a raw 100-ns count of elapsed
 * time — NOT as a .NET DateTime.Ticks value. Do NOT subtract the .NET
 * epoch here; the underlying `ticksToMs` helper in the Jellyfin client
 * library documents the same caveat.
 *
 * This helper is intentionally colocated with the status pill rather than
 * placed under `src/lib/jellyfin/`, because it's purely a UI formatting
 * concern (it only ever feeds the `JellyfinStatusPill` string renderer).
 * The Jellyfin client library owns the typed, library-grade tick math
 * (`ticksToMs`, `ticksToHms`); the pill owns its own presentation rules
 * ("always pad seconds", "single-digit hours with no padding").
 */

const TICKS_PER_SECOND = 10_000_000;

export function ticksToHMS(ticks: number | null | undefined): string {
  if (ticks == null || !Number.isFinite(ticks) || ticks < 0) return "0:00";
  const totalSeconds = Math.floor(ticks / TICKS_PER_SECOND);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${pad(m)}:${pad(s)}`;
  }
  return `${m}:${pad(s)}`;
}

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}
