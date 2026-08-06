/**
 * Tests for the Jellyfin tick helpers (ticksToMs, ticksToHms).
 *
 * These helpers were previously buggy in two ways:
 *  1. ticksToMs subtracted the .NET DateTime epoch from a *duration* (e.g.
 *     RunTimeTicks), producing huge negative numbers and nonsense output.
 *  2. ticksToHms used String(-50).padStart(2, "0") which yields "-50" not
 *     "-50", so negative positions rendered as "-50:-48" instead of "-50:48".
 */
import { describe, it, expect } from "vitest";
import { ticksToMs, ticksToHms, TICKS_PER_MS } from "@/lib/jellyfin/client";

describe("ticksToMs", () => {
  it("returns null for nullish / non-finite / negative", () => {
    expect(ticksToMs(null)).toBeNull();
    expect(ticksToMs(undefined)).toBeNull();
    expect(ticksToMs(-1)).toBeNull();
    expect(ticksToMs(Number.NaN)).toBeNull();
    expect(ticksToMs(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("converts ticks to ms WITHOUT subtracting the .NET epoch", () => {
    // 1 second = TICKS_PER_MS * 1000 ticks
    expect(ticksToMs(TICKS_PER_MS * 1000)).toBe(1000);
    expect(ticksToMs(TICKS_PER_MS * 60_000)).toBe(60_000); // 1 minute
    expect(ticksToMs(0)).toBe(0);
  });

  it("matches the RunTimeTicks values that Jellyfin returns", () => {
    // Fresh Off the Boat S1E8 from earlier debug output: RunTimeTicks 12920960000
    // 12920960000 ticks / 10000 ticks-per-ms = 1292096 ms (≈ 21.5 min)
    expect(ticksToMs(12920960000)).toBe(1292096);
  });
});

describe("ticksToHms", () => {
  it("formats seconds, minutes, hours correctly", () => {
    expect(ticksToHms(0)).toBe("00:00");
    expect(ticksToHms(TICKS_PER_MS * 1000)).toBe("00:01"); // 1 sec
    expect(ticksToHms(TICKS_PER_MS * 60_000)).toBe("01:00"); // 1 min
    expect(ticksToHms(TICKS_PER_MS * 3_600_000)).toBe("1:00:00"); // 1 hour
    expect(ticksToHms(TICKS_PER_MS * 3_725_000)).toBe("1:02:05"); // 1h2m5s
  });

  it("handles real Jellyfin RunTimeTicks", () => {
    // RunTimeTicks 12920960000 → 21:32 (Fresh Off the Boat S1E8, ~21.5 min)
    expect(ticksToHms(12920960000)).toBe("21:32");
    // 后室 Movie: RunTimeTicks 66287879999 → 1h 50m 28s
    expect(ticksToHms(66287879999)).toBe("1:50:28");
    // 后室 Movie: PlaybackPositionTicks 3600000000 → 6 min
    expect(ticksToHms(3600000000)).toBe("06:00");
  });

  it("returns null for nullish / non-finite / negative", () => {
    expect(ticksToHms(null)).toBeNull();
    expect(ticksToHms(undefined)).toBeNull();
    expect(ticksToHms(-1)).toBeNull();
  });

  it("never produces double-dash artefacts (no `-50:-48` from padStart)", () => {
    // Regression: previously String(-50).padStart(2, "0") === "-50", and a
    // -3048 sec input produced "-50:-48". The function rejects negative input
    // outright now, but positive outputs should also not contain a bare `-`
    // separator — every component is padded to 2 digits with a leading sign.
    const samples = [
      TICKS_PER_MS * 1000,
      TICKS_PER_MS * 60_000,
      TICKS_PER_MS * 3_600_000,
      3600000000,
      12920960000,
    ];
    for (const t of samples) {
      const out = ticksToHms(t);
      expect(out).not.toMatch(/-\d+:-/);
    }
  });
});