import { describe, it, expect } from "vitest";
import {
  localDateKey,
  localMonthKey,
  parseLocalDateKey,
  formatRelativeLocalDay,
} from "@/lib/utils";

describe("localDateKey", () => {
  it("keeps a local-midnight watch date on the same calendar day", () => {
    // Mirrors how WatchedDatePopover stores "watched on 2026-08-09":
    // `new Date(y, m-1, d)` → local midnight, which is the previous UTC day
    // in Asia/Shanghai. ISO slice would wrongly report Aug 8.
    const watched = new Date(2026, 7, 9); // Aug 9 local
    expect(localDateKey(watched)).toBe("2026-08-09");
    expect(watched.toISOString().slice(0, 10)).toBe("2026-08-08");
    expect(localMonthKey(watched)).toBe("2026-08");
  });

  it("round-trips through parseLocalDateKey without UTC drift", () => {
    const d = parseLocalDateKey("2026-08-09");
    expect(localDateKey(d)).toBe("2026-08-09");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(7);
    expect(d.getDate()).toBe(9);
  });
});

describe("formatRelativeLocalDay", () => {
  // Fixed "now" = 2026-08-12 local afternoon. Local Date(y,m,d,h) follows VM TZ.
  const now = new Date(2026, 7, 12, 17, 46);

  it("uses calendar days so same-day watches agree", () => {
    // Local midnight Aug 9 (stored for "watched on Aug 9") vs late evening.
    const midnight = new Date(2026, 7, 9, 0, 0, 0);
    const evening = new Date(2026, 7, 9, 22, 32, 0);
    expect(formatRelativeLocalDay(midnight, { now, locale: "zh" })).toBe(
      "3 天前"
    );
    expect(formatRelativeLocalDay(evening, { now, locale: "zh" })).toBe(
      "3 天前"
    );
    expect(formatRelativeLocalDay(midnight, { now, locale: "en" })).toBe(
      "3 days ago"
    );
  });

  it("says 1 day ago for yesterday", () => {
    const yesterday = new Date(2026, 7, 11, 8, 0, 0);
    expect(formatRelativeLocalDay(yesterday, { now, locale: "zh" })).toBe(
      "1 天前"
    );
    expect(formatRelativeLocalDay(yesterday, { now, locale: "en" })).toBe(
      "1 day ago"
    );
  });

  it("falls back to hour distance on the same calendar day", () => {
    const earlier = new Date(2026, 7, 12, 10, 0, 0);
    const label = formatRelativeLocalDay(earlier, { now, locale: "en" });
    expect(label).toMatch(/hour/i);
  });
});
